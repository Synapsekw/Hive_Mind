import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CHUNK_BYTES,
  readFromDisk,
  restFileStore,
  sessionKeeper,
} from "../scripts/import-files/store.mjs";

const site = { url: "https://hive.example", anonKey: "publishable-key" };

// Answers each call from a list of [status, body, headers] in order and records it.
const scripted = (answers) => {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, init });
    const answer = answers.shift() ?? [500, "no answer left"];
    if (answer instanceof Error) throw answer;
    const [status, body, headers = {}] = answer;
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
    note_id: "n0",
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
          note_id: "n9",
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
    note_id: "n9",
    refs: ["n1"],
  });
  assert.match(
    calls[0].url,
    /\/rest\/v1\/files\?select=id,storage_path,size_bytes,note_id,file_references\(note_id\)&workspace_id=eq\.w&member_id=eq\.m&order=storage_path&limit=200&offset=0$/,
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
    [200, []], // findFileByKey: no row
    [200, [{ name: "m/w/a.pdf" }]], // DELETE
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
  assert.match(
    calls[1].url,
    /\/rest\/v1\/files\?select=id,note_id&storage_path=eq\.m%2Fw%2Fa\.pdf&limit=1$/,
  );
  assert.equal(calls[2].init.method, "DELETE");
  assert.equal(calls[2].url, "https://hive.example/storage/v1/object/files");
  assert.deepEqual(JSON.parse(calls[2].init.body), { prefixes: ["m/w/a.pdf"] });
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
  assert.equal(
    calls[1].init.headers.Prefer,
    "return=minimal,resolution=ignore-duplicates",
  );
  assert.deepEqual(JSON.parse(calls[1].init.body), [
    { file_id: "f1", note_id: "n2" },
    { file_id: "f1", note_id: "n3" },
  ]);
});

const LOC = {
  Location: "https://hive.example/storage/v1/upload/resumable/abc",
};
const mk = (answers, extra = {}) => {
  const { calls, fetchFn } = scripted(answers);
  const store = restFileStore({
    ...site,
    session: fixedSession,
    memberId: "m",
    hiveId: "h",
    fetchFn,
    sleep: async () => {},
    readChunk: async (_p, s, e) => new Uint8Array(e - s),
    ...extra,
  });
  return { calls, store };
};
const up = (store, size = 4) =>
  store.upload({ key: "m/w/a.pdf", localPath: "/x", size, mime: null });

test("readFromDisk fills the buffer across short reads and rejects a shrunk file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rfd-"));
  const f = join(dir, "f.bin");
  writeFileSync(f, Buffer.from("0123456789"));
  assert.equal(Buffer.from(await readFromDisk(f, 2, 7)).toString(), "23456");
  await assert.rejects(
    readFromDisk(f, 5, 20),
    /File changed while uploading: /,
  );
});

test("upload: a 204 with a missing, non-numeric or too-large offset is a failure that ends in an error", async () => {
  for (const headers of [
    {},
    { "Upload-Offset": "abc" },
    { "Upload-Offset": "99" },
  ]) {
    const answers = [[201, "", LOC]];
    for (let i = 0; i < 20; i++) {
      answers.push([204, "", headers]);
      answers.push([200, "", headers]); // HEAD answers the same bad offset
    }
    const { store } = mk(answers);
    await assert.rejects(up(store), /failed|Upload/);
  }
});

test("upload: a bad offset from HEAD is a failure too", async () => {
  const answers = [[201, "", LOC]];
  for (let i = 0; i < 20; i++) {
    answers.push([500, "boom"]);
    answers.push([200, "", { "Upload-Offset": "-1" }]);
  }
  await assert.rejects(up(mk(answers).store), /failed/);
});

test("upload: a network rejection on the recovery HEAD counts as one failure", async () => {
  const { calls, store } = mk([
    [201, "", LOC],
    new Error("net down"),
    new Error("net down on head"),
    [204, "", { "Upload-Offset": "4" }],
  ]);
  await up(store);
  assert.equal(calls.length, 4);
});

test("upload: a network rejection on PATCH resumes and finishes", async () => {
  const { calls, store } = mk([
    [201, "", LOC],
    new Error("socket hang up"),
    [200, "", { "Upload-Offset": "0" }],
    [204, "", { "Upload-Offset": "4" }],
  ]);
  await up(store);
  assert.equal(calls[2].init.method, "HEAD");
});

test("upload: the failed-chunk error carries the status and detail", async () => {
  const answers = [[201, "", LOC]];
  for (let i = 0; i < 20; i++) {
    answers.push([503, { message: "storage down" }]);
    answers.push([200, "", { "Upload-Offset": "0" }]);
  }
  await assert.rejects(up(mk(answers).store), /503.*storage down/);
});

test("upload backs off exponentially, capped at 10 s", async () => {
  const waits = [];
  const answers = [[201, "", LOC]];
  for (let i = 0; i < 20; i++) {
    answers.push([500, "x"]);
    answers.push([200, "", { "Upload-Offset": "0" }]);
  }
  const { store } = mk(answers, { sleep: async (ms) => waits.push(ms) });
  await assert.rejects(up(store));
  assert.deepEqual(waits, [500, 1000, 2000, 4000, 8000]);
});

test("upload: a 201 without Location throws", async () => {
  const { store } = mk([[201, ""]]);
  await assert.rejects(up(store), /Location/);
});

test("upload gives up on a second 409", async () => {
  const { calls, store } = mk([
    [409, { message: "The resource already exists" }],
    [200, []], // findFileByKey: no row
    [200, []], // DELETE
    [409, { message: "The resource already exists" }],
  ]);
  await assert.rejects(up(store), /409/);
  assert.equal(calls.length, 4);
});

test("insertFile throws when no row comes back", async () => {
  const { store } = mk([[201, []]]);
  await assert.rejects(
    store.insertFile({
      workspaceId: "w",
      key: "m/w/a.pdf",
      name: "a.pdf",
      mime: null,
      size: 1,
      homeId: "n",
    }),
    /File row not returned for m\/w\/a\.pdf/,
  );
});

test("sessionKeeper shares one in-flight refresh and rejects an answer with no token", async () => {
  let t = 0;
  const { calls, fetchFn } = scripted([
    [200, { access_token: "jwt-2", expires_in: 3600 }],
  ]);
  const s = sessionKeeper({
    ...site,
    jwt: "jwt-1",
    refreshToken: "r-1",
    expiresIn: 60,
    now: () => t,
    fetchFn,
  });
  const [a, b] = await Promise.all([s.token(), s.token()]);
  assert.deepEqual([a, b], ["jwt-2", "jwt-2"]);
  assert.equal(calls.length, 1);

  const bad = sessionKeeper({
    ...site,
    jwt: "jwt-1",
    refreshToken: "r-1",
    expiresIn: 60,
    now: () => t,
    fetchFn: scripted([[200, {}]]).fetchFn,
  });
  await assert.rejects(bad.token(), /Session refresh failed \(no token\)/);
});

test("upload: a 204 that does not advance the offset is a failure, never a loop", async () => {
  let n = 0;
  const fetchFn = async (_u, init = {}) => {
    if (++n > 40) throw new Error("looping");
    if (init.method === "POST")
      return new Response(null, { status: 201, headers: LOC });
    return new Response(null, {
      status: init.method === "PATCH" ? 204 : 200,
      headers: { "Upload-Offset": "0" },
    });
  };
  const store = restFileStore({
    ...site,
    session: fixedSession,
    memberId: "m",
    hiveId: "h",
    fetchFn,
    sleep: async () => {},
    readChunk: async (_p, s, e) => new Uint8Array(e - s),
  });
  await assert.rejects(up(store), /failed at byte 0/);
  assert.ok(n <= 20);
});

test("upload on a 409 with a files row present deletes nothing", async () => {
  const { calls, store } = mk([
    [409, { message: "The resource already exists" }],
    [200, [{ id: "f9", note_id: "n1" }]],
  ]);
  await assert.rejects(
    up(store),
    /Already stored by another run: m\/w\/a\.pdf/,
  );
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.init.method !== "DELETE"));
});

test("findFileByKey returns the row or null", async () => {
  const { store } = mk([
    [200, [{ id: "f1", note_id: "n1" }]],
    [200, []],
  ]);
  assert.deepEqual(await store.findFileByKey("m/w/a b.pdf"), {
    id: "f1",
    note_id: "n1",
  });
  assert.equal(await store.findFileByKey("m/w/none.pdf"), null);
});

test("upload refuses a Location on another origin and sends no token there", async () => {
  const { calls, store } = mk([
    [201, "", { Location: "https://evil.example/upload/abc" }],
  ]);
  await assert.rejects(up(store), /Location/);
  assert.equal(calls.length, 1);
});

test("upload sends PATCH and HEAD with a timeout signal; a timeout is a retried failure", async () => {
  const { calls, store } = mk([
    [201, "", LOC],
    new Error("The operation timed out"),
    [200, "", { "Upload-Offset": "0" }],
    [204, "", { "Upload-Offset": "4" }],
  ]);
  await up(store);
  assert.ok(calls[1].init.signal instanceof AbortSignal);
  assert.equal(calls[2].init.method, "HEAD");
  assert.ok(calls[2].init.signal instanceof AbortSignal);
});
