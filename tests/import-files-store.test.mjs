import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHUNK_BYTES,
  restFileStore,
  sessionKeeper,
} from "../scripts/import-files/store.mjs";

const site = { url: "https://hive.example", anonKey: "publishable-key" };

// Answers each call from a list of [status, body, headers] in order and records it.
const scripted = (answers) => {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, init });
    const [status, body, headers = {}] = answers.shift() ?? [
      500,
      "no answer left",
    ];
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(status === 204 || !text ? null : text, {
      status,
      headers,
    });
  };
  return { calls, fetchFn };
};
const fixedSession = { token: async () => "jwt-1" };

test("sessionKeeper refreshes when under five minutes are left", async () => {
  let t = 0;
  const { calls, fetchFn } = scripted([
    [200, { access_token: "jwt-2", refresh_token: "r-2", expires_in: 3600 }],
  ]);
  const s = sessionKeeper({
    ...site,
    jwt: "jwt-1",
    refreshToken: "r-1",
    expiresIn: 3600,
    now: () => t,
    fetchFn,
  });
  assert.equal(await s.token(), "jwt-1");
  t = 3600_000 - 4 * 60_000;
  assert.equal(await s.token(), "jwt-2");
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    "https://hive.example/auth/v1/token?grant_type=refresh_token",
  );
  assert.deepEqual(JSON.parse(calls[0].init.body), { refresh_token: "r-1" });
});

test("sessionKeeper without a refresh token keeps the one session", async () => {
  const s = sessionKeeper({
    ...site,
    jwt: "jwt-1",
    fetchFn: async () => assert.fail(),
  });
  assert.equal(await s.token(), "jwt-1");
});

test("listFiles pages and flattens the references", async () => {
  const page = Array.from({ length: 200 }, (_, i) => ({
    id: `f${i}`,
    storage_path: `m/w/${i}`,
    size_bytes: 1,
    file_references: [],
  }));
  const { calls, fetchFn } = scripted([
    [200, page],
    [
      200,
      [
        {
          id: "last",
          storage_path: "m/w/z",
          size_bytes: 5,
          file_references: [{ note_id: "n1" }],
        },
      ],
    ],
  ]);
  const store = restFileStore({
    ...site,
    session: fixedSession,
    memberId: "m",
    hiveId: "h",
    fetchFn,
  });
  const rows = await store.listFiles("w");
  assert.equal(rows.length, 201);
  assert.deepEqual(rows[200], {
    id: "last",
    storage_path: "m/w/z",
    size_bytes: 5,
    refs: ["n1"],
  });
  assert.match(
    calls[0].url,
    /\/rest\/v1\/files\?select=id,storage_path,size_bytes,file_references\(note_id\)&workspace_id=eq\.w&member_id=eq\.m&order=storage_path&limit=200&offset=0$/,
  );
  assert.equal(calls[0].init.headers.Authorization, "Bearer jwt-1");
});

test("upload creates a TUS upload and sends 6 MB chunks", async () => {
  const size = CHUNK_BYTES + 10;
  const { calls, fetchFn } = scripted([
    [
      201,
      "",
      { Location: "https://hive.example/storage/v1/upload/resumable/abc" },
    ],
    [204, "", { "Upload-Offset": String(CHUNK_BYTES) }],
    [204, "", { "Upload-Offset": String(size) }],
  ]);
  const store = restFileStore({
    ...site,
    session: fixedSession,
    memberId: "m",
    hiveId: "h",
    fetchFn,
    readChunk: async (_p, start, end) => new Uint8Array(end - start),
  });
  await store.upload({
    key: "m/w/a b.pdf",
    localPath: "/x",
    size,
    mime: "application/pdf",
  });
  const [create, p1, p2] = calls;
  assert.equal(create.url, "https://hive.example/storage/v1/upload/resumable");
  assert.equal(create.init.method, "POST");
  assert.equal(create.init.headers["Tus-Resumable"], "1.0.0");
  assert.equal(create.init.headers["Upload-Length"], String(size));
  assert.equal(create.init.headers["x-upsert"], "false");
  const meta = Object.fromEntries(
    create.init.headers["Upload-Metadata"].split(",").map((kv) => {
      const [k, v] = kv.split(" ");
      return [k, Buffer.from(v, "base64").toString()];
    }),
  );
  assert.deepEqual(meta, {
    bucketName: "files",
    objectName: "m/w/a b.pdf",
    contentType: "application/pdf",
    cacheControl: "3600",
  });
  assert.equal(p1.init.method, "PATCH");
  assert.equal(p1.init.headers["Upload-Offset"], "0");
  assert.equal(p1.init.body.length, CHUNK_BYTES);
  assert.equal(p2.init.headers["Upload-Offset"], String(CHUNK_BYTES));
  assert.equal(p2.init.body.length, 10);
});

test("upload resumes from the server's offset after a failed chunk", async () => {
  const size = 2 * CHUNK_BYTES;
  const { calls, fetchFn } = scripted([
    [
      201,
      "",
      { Location: "https://hive.example/storage/v1/upload/resumable/abc" },
    ],
    [500, "boom"],
    [200, "", { "Upload-Offset": "0" }],
    [204, "", { "Upload-Offset": String(CHUNK_BYTES) }],
    [204, "", { "Upload-Offset": String(size) }],
  ]);
  const store = restFileStore({
    ...site,
    session: fixedSession,
    memberId: "m",
    hiveId: "h",
    fetchFn,
    readChunk: async (_p, s, e) => new Uint8Array(e - s),
  });
  await store.upload({ key: "m/w/a.pdf", localPath: "/x", size, mime: null });
  assert.equal(calls[2].init.method, "HEAD");
  assert.equal(calls.length, 5);
});

test("upload replaces an orphan object once, then gives up", async () => {
  const { calls, fetchFn } = scripted([
    [409, { message: "The resource already exists" }],
    [200, [{ name: "m/w/a.pdf" }]],
    [
      201,
      "",
      { Location: "https://hive.example/storage/v1/upload/resumable/x" },
    ],
    [204, "", { "Upload-Offset": "4" }],
  ]);
  const store = restFileStore({
    ...site,
    session: fixedSession,
    memberId: "m",
    hiveId: "h",
    fetchFn,
    readChunk: async () => new Uint8Array(4),
  });
  await store.upload({
    key: "m/w/a.pdf",
    localPath: "/x",
    size: 4,
    mime: null,
  });
  assert.equal(calls[1].init.method, "DELETE");
  assert.equal(calls[1].url, "https://hive.example/storage/v1/object/files");
  assert.deepEqual(JSON.parse(calls[1].init.body), { prefixes: ["m/w/a.pdf"] });
});

test("insertFile posts the row and returns its id; insertReferences posts one row per note", async () => {
  const { calls, fetchFn } = scripted([
    [201, [{ id: "f1" }]],
    [201, ""],
  ]);
  const store = restFileStore({
    ...site,
    session: fixedSession,
    memberId: "m",
    hiveId: "h",
    fetchFn,
  });
  const id = await store.insertFile({
    workspaceId: "w",
    key: "m/w/a.pdf",
    name: "a.pdf",
    mime: "application/pdf",
    size: 4,
    homeId: "n1",
  });
  assert.equal(id, "f1");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    hive_id: "h",
    member_id: "m",
    workspace_id: "w",
    note_id: "n1",
    storage_path: "m/w/a.pdf",
    name: "a.pdf",
    mime: "application/pdf",
    size_bytes: 4,
  });
  await store.insertReferences("f1", ["n2", "n3"]);
  assert.deepEqual(JSON.parse(calls[1].init.body), [
    { file_id: "f1", note_id: "n2" },
    { file_id: "f1", note_id: "n3" },
  ]);
});
