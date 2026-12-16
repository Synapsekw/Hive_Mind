import { afterEach, describe, expect, it, vi } from "vitest";
import {
  endUploadIn,
  finishUploadIn,
  MAX_UPLOAD_BYTES,
  startUploadIn,
} from "./upload";

const HIVE = "00000000-0000-4000-8000-000000000a01";
const M = "00000000-0000-4000-8000-000000000001";
const W = "00000000-0000-4000-8000-000000000b01";
const W2 = "00000000-0000-4000-8000-000000000b02";
const SID = "00000000-0000-4000-8000-0000000000c1";
const N = "00000000-0000-4000-8000-000000010001";
const F = "00000000-0000-4000-8000-0000000000f1";
const FILE = "00000000-0000-4000-8000-000000030001";
const DIR = `${M}/${W}/uploads/${SID}`;

type Err = { message: string; code?: string; details?: string };
type Res = { data: unknown; error: Err | null };
type Call = { table: string; ops: [string, unknown[]][] };

const ok = (data: unknown): Res => ({ data, error: null });
const boom: Res = {
  data: null,
  error: { message: "boom", code: "XX000", details: "Secret name" },
};

const fileRow = (over: Record<string, unknown> = {}) => ({
  id: FILE,
  member_id: M,
  workspace_id: W,
  note_id: N,
  storage_path: `${DIR}/Deck-v2.pptx`,
  name: "Deck-v2.pptx",
  mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  size_bytes: 1234,
  created_at: "2026-11-25T10:00:00.000000+00:00",
  kind: "slides",
  session_id: SID,
  ...over,
});

/**
 * A stand-in client. Every `from(table)` chain is recorded; reads answer from the named options,
 * writes are RPCs. Storage records every signed-upload, list and remove call.
 */
function stub(
  opts: {
    own?: Res;
    workspaces?: Res;
    /** The read of the given home note (by id). */
    note?: Res;
    session?: Res;
    rpc?: Record<string, Res>;
    /** The file row returned after recording. */
    existing?: Res;
    folderRead?: Res;
    listed?: unknown;
    signUpload?: (path: string) => unknown;
    user?: { id: string } | null;
  } = {},
) {
  const calls: Call[] = [];
  const answer = (c: Call): Res => {
    switch (c.table) {
      case "members":
        return (
          opts.own ??
          ok([
            {
              id: M,
              hive_id: HIVE,
              display_name: "Danijel",
              role: "owner",
              hive: { name: "Synapse" },
            },
          ])
        );
      case "workspaces":
        return opts.workspaces ?? ok([{ id: W, member_id: M }]);
      case "notes":
        return opts.note ?? ok([]);
      case "sessions":
        return (
          opts.session ??
          ok([
            {
              id: SID,
              hive_id: HIVE,
              member_id: M,
              workspace_id: W,
              agent_id: null,
              ended_at: null,
            },
          ])
        );
      case "files":
        return opts.existing ?? ok([]);
      case "gallery_folder_files":
        return opts.folderRead ?? ok(null);
      default:
        return ok([]);
    }
  };
  const from = vi.fn((table: string) => {
    const call: Call = { table, ops: [] };
    calls.push(call);
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "order", "limit", "insert"])
      chain[m] = (...args: unknown[]) => {
        call.ops.push([m, args]);
        return chain;
      };
    chain.then = (res: (r: Res) => unknown, rej: (e: unknown) => unknown) =>
      Promise.resolve(answer(call)).then(res, rej);
    return chain;
  });
  const rpc = vi.fn(
    async (name: string, _args: unknown) =>
      opts.rpc?.[name] ?? ok(name === "upload_session_open" ? SID : null),
  );
  const user = opts.user === undefined ? { id: "u-me" } : opts.user;
  const auth = {
    getUser: vi.fn(async () => ({ data: { user }, error: null })),
  };
  const signedUploads: string[] = [];
  const createSignedUploadUrl = vi.fn(async (path: string) => {
    signedUploads.push(path);
    return opts.signUpload
      ? opts.signUpload(path)
      : {
          data: {
            signedUrl: `https://upload/${signedUploads.length}?token=t`,
            token: "t",
            path,
          },
          error: null,
        };
  });
  const list = vi.fn(async (_dir: string, _o: unknown) =>
    opts.listed !== undefined
      ? opts.listed
      : {
          data: [
            {
              name: "Deck-v2.pptx",
              metadata: {
                size: 1234,
                mimetype:
                  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              },
            },
          ],
          error: null,
        },
  );
  const remove = vi.fn(async (_paths: string[]) => ({ data: [], error: null }));
  const createSignedUrls = vi.fn(async (paths: string[]) => ({
    data: paths.map((path) => ({
      path,
      signedUrl: `https://thumb/${path}`,
      error: null,
    })),
    error: null,
  }));
  const buckets: string[] = [];
  const storage = {
    from: vi.fn((bucket: string) => {
      buckets.push(bucket);
      return { createSignedUploadUrl, list, remove, createSignedUrls };
    }),
  };
  const of = (table: string, m: string) =>
    calls
      .filter((c) => c.table === table)
      .flatMap((c) => c.ops.filter(([op]) => op === m).map(([, a]) => a));
  return {
    db: { from, auth, storage, rpc } as never,
    calls,
    from,
    rpc,
    list,
    remove,
    buckets,
    createSignedUploadUrl,
    signedUploadPaths: () => signedUploads,
    of,
    queries: () =>
      from.mock.calls.length +
      rpc.mock.calls.length +
      storage.from.mock.calls.length +
      auth.getUser.mock.calls.length,
  };
}

const request = (over: Record<string, unknown> = {}) => ({
  files: [{ name: "Deck v2.pptx", size: 10 }],
  noteId: null,
  folderId: null,
  ...over,
});

afterEach(() => vi.restoreAllMocks());

describe("checked browser uploads", () => {
  const slot = F;
  const reserved = { gallery_begin: ok({ batch: SID, ids: [slot] }) };
  const stored = {
    data: [{ name: slot, metadata: { size: 10, mimetype: "application/pdf" } }],
    error: null,
  };
  const version = "00000000-0000-4000-8000-000000030010";
  const file = fileRow({
    index_version: version,
    name: "ملف.pdf",
    storage_path: DIR + "/" + slot,
    note_id: null,
    kind: "pdf",
    size_bytes: 10,
  });
  it("rejects malformed, mismatched or unreviewed requests before signing", async () => {
    for (const h of [
      stub({ user: null }),
      stub({ own: ok([]) }),
      stub({ workspaces: ok([]) }),
      stub({ rpc: { gallery_begin: boom } }),
    ])
      expect(await startUploadIn(h.db, request())).toBeNull();
    const t = stub({ rpc: reserved });
    expect(await startUploadIn(t.db, request(), W2)).toBeNull();
    expect(await startUploadIn(t.db, request({ noteId: N }))).toBeNull();
    for (const name of [
      "a/b",
      "a\\b",
      "foo\n.txt",
      "   ",
      "\u202efile.pdf",
      "x".repeat(256),
    ])
      expect(
        await startUploadIn(t.db, request({ files: [{ name, size: 10 }] })),
      ).toBeNull();
    expect(t.rpc).not.toHaveBeenCalled();
    expect(t.createSignedUploadUrl).not.toHaveBeenCalled();
  });
  it("forwards the reviewed home to the database before signing in the selected note workspace", async () => {
    const stamp = "f".repeat(32);
    const t = stub({ rpc: reserved, note: ok([{ id: N, workspace_id: W2 }]) });
    const started = await startUploadIn(t.db, request({ noteId: N, stamp }));
    expect(started?.noteId).toBe(N);
    expect(t.rpc).toHaveBeenCalledWith(
      "gallery_begin",
      expect.objectContaining({ p_workspace: W2, p_note: N, p_stamp: stamp }),
    );
    expect(t.signedUploadPaths()[0]).toBe(
      [M, W2, "uploads", SID, slot].join("/"),
    );
  });
  it("retains failed signing slots and only re-signs an absent, reserved object", async () => {
    const t = stub({
      rpc: reserved,
      signUpload: () => ({ data: null, error: boom.error }),
    });
    const begun = await startUploadIn(t.db, request());
    expect(begun?.slots).toEqual([
      { id: slot, name: "Deck v2.pptx", url: null },
    ]);
    const missing = stub({ listed: { data: [], error: null } });
    expect(
      await finishUploadIn(missing.db, SID, slot, "a.pdf", null),
    ).toMatchObject({ state: "missing" });
    expect(missing.signedUploadPaths()).toEqual([DIR + "/" + slot]);
    expect(missing.rpc).toHaveBeenCalledWith(
      "gallery_record",
      expect.objectContaining({ p_slot: slot, p_size: null }),
    );
  });
  it("transient verification or recording failures retain bytes and the reservation", async () => {
    for (const t of [
      stub({ listed: boom }),
      stub({ listed: stored, rpc: { gallery_record: boom } }),
    ]) {
      expect(await finishUploadIn(t.db, SID, slot, "a.pdf", null)).toEqual({
        state: "retry",
      });
      expect(t.remove).not.toHaveBeenCalled();
      expect(t.createSignedUploadUrl).not.toHaveBeenCalled();
    }
  });
  it("refuses invalid arguments and cross-hive sessions before touching storage", async () => {
    const t = stub({
      session: ok([{ member_id: M, hive_id: W2, workspace_id: W }]),
    });
    expect(await finishUploadIn(t.db, SID, "../x", "a.pdf", null)).toEqual({
      state: "invalid",
    });
    expect(t.queries()).toBe(0);
    expect(await finishUploadIn(t.db, SID, slot, "a.pdf", null)).toEqual({
      state: "retry",
    });
    expect(t.list).not.toHaveBeenCalled();
    expect(t.rpc).not.toHaveBeenCalled();
  });
  it("rejects mislabeled or oversized files and blocks changed access", async () => {
    for (const meta of [
      { size: -1, mimetype: "application/pdf" },
      { size: MAX_UPLOAD_BYTES + 1, mimetype: "application/pdf" },
      { size: 1, mimetype: "text/html" },
    ]) {
      const t = stub({
        listed: { data: [{ name: slot, metadata: meta }], error: null },
      });
      expect(await finishUploadIn(t.db, SID, slot, "a.pdf", null)).toEqual({
        state: "invalid",
      });
      expect(t.rpc).not.toHaveBeenCalled();
    }
    expect(
      await finishUploadIn(
        stub({
          listed: stored,
          rpc: {
            gallery_record: {
              data: null,
              error: { code: "P0002", message: "changed" },
            },
          },
        }).db,
        SID,
        slot,
        "a.pdf",
        null,
      ),
    ).toEqual({ state: "changed" });
  });
  it("replays the same committed file after a lost response and refreshes the folder", async () => {
    const t = stub({
      existing: ok([file]),
      listed: stored,
      rpc: { gallery_record: ok(FILE) },
      folderRead: ok([{ folder_id: F }]),
    });
    for (let i = 0; i < 2; i++) {
      const res = await finishUploadIn(t.db, SID, slot, "ملف.pdf", F);
      expect(res).toMatchObject({
        state: "recorded",
        file: {
          id: FILE,
          indexVersion: version,
          textStatus: null,
          name: "ملف.pdf",
          kind: "pdf",
          note: null,
          folders: [F],
          sharing: "private",
        },
      });
      expect(JSON.stringify(res)).not.toContain("storage_path");
    }
    expect(t.rpc).toHaveBeenCalledWith("gallery_record", {
      p_hive: HIVE,
      p_batch: SID,
      p_slot: slot,
      p_size: 10,
      p_mime: "application/pdf",
      p_folder: F,
    });
    expect(t.createSignedUploadUrl).not.toHaveBeenCalled();
  });
});

describe("endUploadIn", () => {
  it("endUpload calls upload_session_end with the batch and its home note", async () => {
    const t = stub();
    expect(await endUploadIn(t.db, SID, N)).toEqual({ ok: true });
    expect(t.rpc).toHaveBeenCalledWith("upload_session_end", {
      p_session: SID,
      p_note: N,
    });
  });

  it("answers { ok: false } for a refusal, logging only code and message, and for bad ids", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = stub({ rpc: { upload_session_end: boom } });
    expect(await endUploadIn(t.db, SID, N)).toEqual({ ok: false });
    expect(JSON.stringify(log.mock.calls)).not.toContain("Secret name");
    expect(JSON.stringify(log.mock.calls)).toContain("XX000");
    const fresh = stub();
    expect(await endUploadIn(fresh.db, "nope", N)).toEqual({ ok: false });
    expect(await endUploadIn(fresh.db, SID, "not-id")).toEqual({ ok: false });
    expect(fresh.queries()).toBe(0);
  });
});

it("keeps Unicode names and signs a unique id for each slot even when names coincide", async () => {
  const names = [
    "文档.pdf",
    "ملف.pdf",
    "Résumé.pdf",
    "Ré.pdf",
    "😀.pdf",
    "文档.pdf",
    "a".repeat(140) + "A.pdf",
    "a".repeat(140) + "B.pdf",
  ];
  const ids = names.map(
    (_, i) => "00000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"),
  );
  const t = stub({ rpc: { gallery_begin: ok({ batch: SID, ids }) } });
  const begun = await startUploadIn(
    t.db,
    request({ files: names.map((name) => ({ name, size: 10 })) }),
  );
  expect(begun?.noteId).toBeNull();
  expect(begun?.slots.map((s) => s.name)).toEqual(names);
  expect(t.signedUploadPaths()).toEqual(ids.map((id) => DIR + "/" + id));
  expect(t.rpc).toHaveBeenCalledWith(
    "gallery_begin",
    expect.objectContaining({
      p_hive: HIVE,
      p_note: null,
      p_files: names.map((name) => ({
        name,
        size: 10,
        mime: "application/pdf",
      })),
    }),
  );
  expect(t.of("notes", "select")).toHaveLength(0);
});
