import { describe, expect, it, vi } from "vitest";
import {
  addTopicIn,
  createNoteIn,
  deleteNoteIn,
  deletePreviewIn,
  historyIn,
  restoreIn,
  recentlyDeletedIn,
  detachTopicIn,
  previewIn,
  releaseIn,
  reviewIn,
  saveFolderIn,
  saveNoteIn,
  toPreview,
  unlinkIn,
} from "./write";

const HIVE = "00000000-0000-4000-8000-000000000a01";
const ME = "00000000-0000-4000-8000-000000000001";
const AHMED = "00000000-0000-4000-8000-000000000002";
const OUTSIDE = "00000000-0000-4000-8000-0000000000ff";
const W1 = "00000000-0000-4000-8000-000000000b01";
const NOTE = "00000000-0000-4000-8000-000000010001";

type Err = { message: string; code?: string; details?: string };
type Res = { data: unknown; error: Err | null };
type Call = { table: string; ops: [string, unknown[]][] };

const ok = (data: unknown): Res => ({ data, error: null });

function stub(
  opts: {
    write?: Res;
    existing?: Res;
    workspace?: Res;
    rpc?: Res;
    user?: { id: string } | null;
  } = {},
) {
  const calls: Call[] = [];
  const answer = (c: Call): Res => {
    if (c.table === "own")
      return ok([{ id: ME, hive_id: HIVE, hive: { name: "Synapse" } }]);
    if (c.table === "members")
      return ok([
        { id: ME, user_id: "u-me" },
        { id: AHMED, user_id: "u-ahmed" },
      ]);
    if (c.table === "workspaces")
      return opts.workspace ?? ok([{ id: W1, member_id: ME }]);
    if (c.table === "notes" && c.ops.some(([m]) => m === "maybeSingle"))
      return opts.existing ?? ok(null);
    return opts.write ?? ok([{ id: NOTE }]);
  };
  const from = vi.fn((table: string) => {
    const call: Call = { table, ops: [] };
    calls.push(call);
    const chain: Record<string, unknown> = {};
    for (const m of [
      "select",
      "eq",
      "order",
      "limit",
      "insert",
      "maybeSingle",
      "update",
      "upsert",
      "delete",
    ])
      chain[m] = (...args: unknown[]) => {
        // The read of the person's own oldest membership is filed apart from the hive's members.
        if (table === "members" && m === "eq" && args[0] === "user_id")
          call.table = "own";
        call.ops.push([m, args]);
        return chain;
      };
    chain.then = (res: (r: Res) => unknown, rej: (e: unknown) => unknown) =>
      Promise.resolve(answer(call)).then(res, rej);
    return chain;
  });
  const rpc = vi.fn(async () => opts.rpc ?? ok(null));
  const user = opts.user === undefined ? { id: "u-me" } : opts.user;
  const auth = {
    getUser: vi.fn(async () => ({ data: { user }, error: null })),
  };
  return { db: { from, rpc, auth } as never, calls, from, rpc, auth };
}

const writes = (t: { calls: Call[] }, table: string) =>
  t.calls.filter(
    (c) =>
      c.table === table &&
      c.ops.some(([m]) => m === "update" || m === "upsert"),
  );
const args = (c: Call, name: string) => c.ops.find(([m]) => m === name)?.[1];

describe("saveNoteIn", () => {
  it("writes only the decision, by id, and asks for the id back", async () => {
    const t = stub();
    expect(
      await saveNoteIn(t.db, NOTE, {
        visibility: "members",
        shared_with: [AHMED],
        body: "overwrite",
      } as never),
    ).toEqual({ ok: true });
    const [w] = writes(t, "notes");
    expect(args(w!, "update")).toEqual([
      { visibility: "members", shared_with: [AHMED] },
    ]);
    expect(args(w!, "eq")).toEqual(["id", NOTE]);
    expect(args(w!, "select")).toEqual(["id"]);
  });

  it("checks named members against the hive of the person's own oldest membership", async () => {
    const t = stub();
    await saveNoteIn(t.db, NOTE, {
      visibility: "members",
      shared_with: [AHMED],
    });
    expect(t.calls.map((c) => c.table)).toEqual(["own", "members", "notes"]);
    expect(t.from.mock.calls[0]).toEqual(["members"]);
    expect(t.calls[0]!.ops).toEqual([
      [
        "select",
        [
          "id, hive_id, display_name, role, hive:hives!hive_id(name, delete_after)",
        ],
      ],
      ["eq", ["user_id", "u-me"]],
      ["order", ["created_at", { ascending: true }]],
      ["order", ["id", { ascending: true }]],
      ["limit", [50]],
    ]);
    expect(args(t.calls[1]!, "eq")).toEqual(["hive_id", HIVE]);
    // The id is the one the auth server answered with, asked for once.
    expect(t.auth.getUser).toHaveBeenCalledTimes(1);
  });

  it("sends no own setting as null with an empty list", async () => {
    const t = stub();
    await saveNoteIn(t.db, NOTE, { visibility: null, shared_with: [AHMED] });
    expect(args(writes(t, "notes")[0]!, "update")).toEqual([
      { visibility: null, shared_with: [] },
    ]);
  });

  it("refuses a bad id or choice without writing", async () => {
    const t = stub();
    expect(
      await saveNoteIn(t.db, "1 or 1=1", {
        visibility: "group",
        shared_with: [],
      }),
    ).toEqual({ ok: false });
    expect(
      await saveNoteIn(t.db, NOTE, {
        visibility: "public",
        shared_with: [],
      } as never),
    ).toEqual({ ok: false });
    expect(writes(t, "notes")).toHaveLength(0);
  });

  it("refuses members outside the hive, and the caller themselves", async () => {
    const t = stub();
    expect(
      await saveNoteIn(t.db, NOTE, {
        visibility: "members",
        shared_with: [OUTSIDE],
      }),
    ).toEqual({ ok: false });
    expect(
      await saveNoteIn(t.db, NOTE, {
        visibility: "members",
        shared_with: [ME],
      }),
    ).toEqual({ ok: false });
    expect(writes(t, "notes")).toHaveLength(0);
  });

  it("is not ok without a session", async () => {
    const t = stub({ user: null });
    expect(
      await saveNoteIn(t.db, NOTE, { visibility: "group", shared_with: [] }),
    ).toEqual({ ok: false });
    expect(writes(t, "notes")).toHaveLength(0);
  });

  it("is not ok when no row changed", async () => {
    const t = stub({ write: ok([]) });
    expect(
      await saveNoteIn(t.db, NOTE, { visibility: "group", shared_with: [] }),
    ).toEqual({ ok: false });
  });

  it("is not ok when the database refuses, logging only code and message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = stub({
      write: {
        data: null,
        error: {
          message: "agents cannot change sharing",
          code: "P0001",
          details: "Secret",
        },
      },
    });
    expect(
      await saveNoteIn(t.db, NOTE, { visibility: "group", shared_with: [] }),
    ).toEqual({ ok: false });
    expect(spy).toHaveBeenCalledWith(
      "saveNote failed",
      "P0001",
      "agents cannot change sharing",
    );
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Secret");
    spy.mockRestore();
  });
});

describe("saveFolderIn", () => {
  it("upserts the folder on (workspace_id, path) with the workspace owner's member", async () => {
    const t = stub({ write: ok([{ path: "Decisions" }]) });
    expect(
      await saveFolderIn(t.db, W1, "Decisions", {
        visibility: "group",
        shared_with: [],
      }),
    ).toEqual({ ok: true });
    const ws = t.calls.find((c) => c.table === "workspaces")!;
    expect(args(ws, "eq")).toEqual(["id", W1]);
    const [w] = writes(t, "folders");
    expect(args(w!, "upsert")).toEqual([
      {
        workspace_id: W1,
        member_id: ME,
        path: "Decisions",
        visibility: "group",
        shared_with: [],
      },
      { onConflict: "workspace_id,path" },
    ]);
    expect(args(w!, "select")).toEqual(["path"]);
  });

  it("refuses a bad workspace, path or choice without reading or writing", async () => {
    const t = stub();
    const c = { visibility: "group" as const, shared_with: [] };
    expect(await saveFolderIn(t.db, "x", "Decisions", c)).toEqual({
      ok: false,
    });
    expect(await saveFolderIn(t.db, W1, "../x", c)).toEqual({ ok: false });
    expect(await saveFolderIn(t.db, W1, "/x", c)).toEqual({ ok: false });
    expect(t.calls.some((x) => x.table === "workspaces")).toBe(false);
    expect(writes(t, "folders")).toHaveLength(0);
  });

  it("is not ok when the workspace is not the caller's", async () => {
    const t = stub({ workspace: ok([]) });
    expect(
      await saveFolderIn(t.db, W1, "Decisions", {
        visibility: "group",
        shared_with: [],
      }),
    ).toEqual({ ok: false });
    expect(writes(t, "folders")).toHaveLength(0);
  });

  it("is not ok when no row comes back", async () => {
    const t = stub({ write: ok([]) });
    expect(
      await saveFolderIn(t.db, W1, "Decisions", {
        visibility: null,
        shared_with: [],
      }),
    ).toEqual({ ok: false });
  });
});

describe("exact review", () => {
  const token = "a".repeat(64);
  const candidate = {
    id: NOTE,
    hive: HIVE,
    path: "Draft/a.md",
    source: "Folder · Draft",
    visibility: "group",
    readers: [{ name: "Ahmed" }],
    files: [{ name: "Budget.pdf", size: 23 }],
    previous: null,
    proposed: { version: 4, title: "T", body: "B", frontmatter: "{}" },
    token,
  };
  it("checks the selected hive, the requested note and the complete audience", async () => {
    const t = stub({ rpc: ok(candidate) });
    expect(await reviewIn(t.db, NOTE)).toEqual(candidate);
    expect(t.rpc).toHaveBeenCalledWith("note_review", { p_note: NOTE });
    for (const bad of [
      { hive: W1 },
      { id: W1 },
      { readers: null },
      { files: [{ size: 123 }] },
      { token: "invalid" },
      { proposed: null },
    ])
      expect(
        await reviewIn(stub({ rpc: ok({ ...candidate, ...bad }) }).db, NOTE),
      ).toBeNull();
  });
  it("sends the exact fingerprint and current hive and requires the published revision", async () => {
    const t = stub({ rpc: ok(4) });
    expect(await releaseIn(t.db, NOTE, token)).toEqual({ ok: true });
    expect(t.rpc).toHaveBeenCalledWith("release_review", {
      p_note: NOTE,
      p_token: token,
      p_hive: HIVE,
    });
    expect(writes(t, "notes")).toHaveLength(0);
    for (const bad of [null, {}, 0, []])
      expect(await releaseIn(stub({ rpc: ok(bad) }).db, NOTE, token)).toEqual({
        ok: false,
      });
  });
  it("rejects a missing token or malformed id before writing", async () => {
    const t = stub();
    expect(await releaseIn(t.db, NOTE, "")).toEqual({ ok: false });
    expect(await releaseIn(t.db, "x", token)).toEqual({ ok: false });
    expect(t.rpc).not.toHaveBeenCalled();
    expect(await releaseIn(stub({ user: null }).db, NOTE, token)).toEqual({
      ok: false,
    });
  });
});

describe("deleteNoteIn", () => {
  const token = "a".repeat(64);
  const OTHER = "00000000-0000-4000-8000-000000010002";

  it("confirms the exact deletion plan within the selected hive and passes the owner’s retention choice", async () => {
    const t = stub({ rpc: ok(NOTE) });
    expect(await deleteNoteIn(t.db, NOTE.toUpperCase(), token, false)).toEqual({
      ok: true,
    });
    expect(t.rpc).toHaveBeenCalledWith("delete_reviewed_note", {
      p_hive: HIVE,
      p_note: NOTE,
      p_token: token,
      p_keep: false,
    });
    expect(t.calls.every((c) => c.table === "own")).toBe(true);
    expect(await deleteNoteIn(t.db, NOTE, null, true)).toEqual({ ok: false });
    expect(await deleteNoteIn(t.db, NOTE, token, null)).toEqual({ ok: false });
    expect(t.rpc).toHaveBeenCalledTimes(1);
  });
  it("rejects an incomplete preview and only returns the permitted file and peer fields", async () => {
    const data = {
      id: NOTE,
      title: "A",
      path: "a.md",
      token,
      versions: 2,
      references: 1,
      files: [{ name: "Plan.pdf", size: 8 }],
      links: [{ name: "Ahmed", status: "accepted" }],
    };
    expect(
      await deletePreviewIn(
        stub({ rpc: ok({ ...data, secret: "hidden" }) }).db,
        NOTE,
      ),
    ).toEqual(data);
    expect(
      await deletePreviewIn(
        stub({ rpc: ok({ ...data, links: null }) }).db,
        NOTE,
      ),
    ).toBeNull();
  });
  it("reads the recovery page and history under the current identity, refuses malformed answers and requires a fresh restore id", async () => {
    const item = {
      id: NOTE,
      title: "Notes",
      latest: 3,
      expires: "2026-12-12T00:00:00.001Z",
    };
    const v = {
      title: "Title",
      body: "changed",
      version: 3,
      frontmatter: "{}",
    };
    const record = {
      previous: null,
      proposed: { ...v, held: true },
      newer: null,
    };
    expect(
      await recentlyDeletedIn(stub({ rpc: ok([item]) }).db, W1, null),
    ).toEqual([item]);
    expect(
      await recentlyDeletedIn(stub({ rpc: ok([{}]) }).db, W1, null),
    ).toBeNull();
    expect(
      await historyIn(stub({ rpc: ok(record) }).db, NOTE, true, 3),
    ).toEqual(record);
    expect(
      await historyIn(stub({ rpc: ok(record) }).db, NOTE, true, 1),
    ).toBeNull();
    const t = stub({ rpc: ok(OTHER) });
    expect(await restoreIn(t.db, NOTE, true, 3)).toEqual(OTHER);
    expect(t.rpc).toHaveBeenCalledWith("restore_private_copy", {
      p_hive: HIVE,
      p_source: NOTE,
      p_archived: true,
      p_version: 3,
    });
    expect(await restoreIn(t.db, NOTE, true, 0)).toBeNull();
    expect(
      await restoreIn(stub({ rpc: ok(NOTE) }).db, NOTE, true, 3),
    ).toBeNull();
  });
  it("refuses anything that is not a uuid without a query or a session check", async () => {
    const bad: unknown[] = [
      "nope",
      "1 or 1=1",
      "",
      `${NOTE} `,
      undefined,
      null,
      42,
      [NOTE],
      { id: NOTE },
    ];
    for (const id of bad) {
      const t = stub();
      expect(await deleteNoteIn(t.db, id, token, true)).toEqual({ ok: false });
      expect(t.from).not.toHaveBeenCalled();
      expect(t.rpc).not.toHaveBeenCalled();
      expect(t.auth.getUser).not.toHaveBeenCalled();
    }
  });

  it("is not ok without a session, and sends no query", async () => {
    const t = stub({ user: null });
    expect(await deleteNoteIn(t.db, NOTE, token, true)).toEqual({ ok: false });
    expect(t.from).not.toHaveBeenCalled();
  });

  it("is not ok when no row was deleted: not the person's, or already gone", async () => {
    expect(
      await deleteNoteIn(stub({ rpc: ok([]) }).db, NOTE, token, true),
    ).toEqual({
      ok: false,
    });
  });

  it("is not ok unless the answer is exactly the one row asked for", async () => {
    const answers: unknown[] = [
      null,
      undefined,
      { id: NOTE },
      "deleted",
      [{ id: NOTE }, { id: OTHER }],
      [{ id: NOTE }, { id: NOTE }],
      [{ id: OTHER }],
      [{}],
      [null],
      [NOTE],
    ];
    for (const data of answers)
      expect(
        await deleteNoteIn(stub({ rpc: ok(data) }).db, NOTE, token, true),
      ).toEqual({
        ok: false,
      });
  });

  it("is not ok when the database refuses, logging only code and message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = stub({
      rpc: {
        // A row beside an error is still a failure.
        data: [{ id: NOTE }],
        error: {
          message: "agents cannot delete notes",
          code: "P0001",
          details: "Secret",
        },
      },
    });
    expect(await deleteNoteIn(t.db, NOTE, token, true)).toEqual({ ok: false });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      "deleteNote failed",
      "P0001",
      "agents cannot delete notes",
    );
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Secret");
    spy.mockRestore();
  });
});

describe("unlinkIn", () => {
  const LINK = "00000000-0000-4000-8000-000000000c01";

  it("asks the database to unlink, as the person, and sends nothing else", async () => {
    const t = stub();
    expect(await unlinkIn(t.db, LINK)).toEqual({ ok: true });
    expect(t.auth.getUser).toHaveBeenCalledTimes(1);
    expect(t.rpc).toHaveBeenCalledTimes(1);
    expect(t.rpc).toHaveBeenCalledWith("unlink", { p_link: LINK });
    expect(t.from).not.toHaveBeenCalled();
  });

  it("asks in lower case for an id given in upper case", async () => {
    const t = stub();
    expect(
      await unlinkIn(t.db, "ABCDEF00-0000-4000-8000-00000001ABCD"),
    ).toEqual({ ok: true });
    expect(t.rpc).toHaveBeenCalledWith("unlink", {
      p_link: "abcdef00-0000-4000-8000-00000001abcd",
    });
  });

  it("refuses anything that is not a uuid without a query or a session check", async () => {
    const bad: unknown[] = [
      "nope",
      "1 or 1=1",
      "",
      `${LINK} `,
      undefined,
      null,
      42,
      [LINK],
      { id: LINK },
    ];
    for (const id of bad) {
      const t = stub();
      expect(await unlinkIn(t.db, id)).toEqual({ ok: false });
      expect(t.from).not.toHaveBeenCalled();
      expect(t.rpc).not.toHaveBeenCalled();
      expect(t.auth.getUser).not.toHaveBeenCalled();
    }
  });

  it("is not ok without a session, and sends no query", async () => {
    const t = stub({ user: null });
    expect(await unlinkIn(t.db, LINK)).toEqual({ ok: false });
    expect(t.rpc).not.toHaveBeenCalled();
    expect(t.from).not.toHaveBeenCalled();
  });

  it("is not ok when the database refuses; says only that, and logs only code and message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = stub({
      rpc: {
        data: null,
        error: { message: "link not found", code: "P0001", details: "Secret" },
      },
    });
    const out = await unlinkIn(t.db, LINK);
    expect(out).toEqual({ ok: false });
    expect(JSON.stringify(out)).not.toContain("link not found");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      "unlink failed",
      "P0001",
      "link not found",
    );
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Secret");
    spy.mockRestore();
  });
});

describe("previewIn", () => {
  const counts = { follows: 17, own_setting: 2, under_nested_rule: 3, held: 1 };

  it("asks the database for the counts", async () => {
    const t = stub({ rpc: ok(counts) });
    expect(await previewIn(t.db, W1, "Decisions")).toEqual(counts);
    expect(t.rpc).toHaveBeenCalledWith("folder_share_preview", {
      p_workspace: W1,
      p_path: "Decisions",
    });
  });

  it("is null for bad input, no session, an error or a malformed answer", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await previewIn(stub().db, "x", "Decisions")).toBeNull();
    expect(await previewIn(stub().db, W1, "a//b")).toBeNull();
    expect(
      await previewIn(stub({ user: null, rpc: ok(counts) }).db, W1, "D"),
    ).toBeNull();
    expect(
      await previewIn(
        stub({ rpc: { data: null, error: { message: "not your workspace" } } })
          .db,
        W1,
        "D",
      ),
    ).toBeNull();
    expect(
      await previewIn(stub({ rpc: ok({ follows: 1 }) }).db, W1, "D"),
    ).toBeNull();
    spy.mockRestore();
  });
});

describe("toPreview", () => {
  it("keeps four non-negative whole numbers and drops anything else", () => {
    expect(
      toPreview({
        follows: 1,
        own_setting: 0,
        under_nested_rule: 0,
        held: 0,
        x: 9,
      }),
    ).toEqual({ follows: 1, own_setting: 0, under_nested_rule: 0, held: 0 });
    expect(
      toPreview({ follows: -1, own_setting: 0, under_nested_rule: 0, held: 0 }),
    ).toBeNull();
    expect(
      toPreview({
        follows: "1",
        own_setting: 0,
        under_nested_rule: 0,
        held: 0,
      }),
    ).toBeNull();
    expect(toPreview(null)).toBeNull();
  });
});

/** A stand-in whose queries answer from a list, in the order they are sent. */
function topicStub(
  answers: Res[],
  user: { id: string } | null = { id: "u-me" },
) {
  const calls: Call[] = [];
  const from = vi.fn((table: string) => {
    const call: Call = { table, ops: [] };
    const at = calls.push(call) - 1;
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "update", "insert"])
      chain[m] = (...a: unknown[]) => {
        call.ops.push([m, a]);
        return chain;
      };
    chain.then = (res: (r: Res) => unknown, rej: (e: unknown) => unknown) =>
      Promise.resolve(answers[at] ?? ok([])).then(res, rej);
    return chain;
  });
  const rpc = vi.fn(async () => ok(null));
  const auth = {
    getUser: vi.fn(async () => ({ data: { user }, error: null })),
  };
  return { db: { from, rpc, auth } as never, calls, from, rpc, auth };
}

const TOPIC = "00000000-0000-4000-8000-0000000d0001";
const hostile: unknown[] = [
  "nope",
  "1 or 1=1",
  `${NOTE}&detached_at=is.null`,
  `${NOTE},entity_id.neq.x`,
  "",
  42,
  null,
  undefined,
  [NOTE],
];

describe("detachTopicIn", () => {
  it("sets detached_at on the attached pair, as the person, and asks for the note back", async () => {
    const t = topicStub([ok([{ note_id: NOTE }])]);
    expect(await detachTopicIn(t.db, NOTE, TOPIC)).toEqual({ ok: true });
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]!.table).toBe("note_entities");
    const ops = t.calls[0]!.ops;
    expect(ops).toHaveLength(5);
    const [name, [patch]] = ops[0]!;
    expect(name).toBe("update");
    const set = patch as { detached_at: string };
    expect(Object.keys(set)).toEqual(["detached_at"]);
    expect(new Date(set.detached_at).toISOString()).toBe(set.detached_at);
    expect(ops.slice(1)).toEqual([
      ["eq", ["note_id", NOTE]],
      ["eq", ["entity_id", TOPIC]],
      ["is", ["detached_at", null]],
      ["select", ["note_id"]],
    ]);
    expect(t.rpc).not.toHaveBeenCalled();
  });

  it("refuses a hostile argument before any query or session check", async () => {
    for (const bad of hostile) {
      for (const [n, e] of [
        [bad, TOPIC],
        [NOTE, bad],
      ]) {
        const t = topicStub([]);
        expect(await detachTopicIn(t.db, n, e)).toEqual({ ok: false });
        expect(t.from).not.toHaveBeenCalled();
        expect(t.auth.getUser).not.toHaveBeenCalled();
      }
    }
  });

  it("is not ok without a session, and sends no query", async () => {
    const t = topicStub([], null);
    expect(await detachTopicIn(t.db, NOTE, TOPIC)).toEqual({ ok: false });
    expect(t.from).not.toHaveBeenCalled();
  });

  it("is not ok when no row came back, or more than one", async () => {
    for (const data of [[], null, [{ note_id: NOTE }, { note_id: NOTE }]])
      expect(
        await detachTopicIn(topicStub([ok(data)]).db, NOTE, TOPIC),
      ).toEqual({ ok: false });
  });

  it("is not ok when the database refuses, logging only code and message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = topicStub([
      {
        data: [{ note_id: NOTE }],
        error: { message: "refused", code: "42501", details: "Secret" },
      },
    ]);
    expect(await detachTopicIn(t.db, NOTE, TOPIC)).toEqual({ ok: false });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("detachTopic failed", "42501", "refused");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Secret");
    spy.mockRestore();
  });
});

describe("addTopicIn", () => {
  const pair = (n: number, detached: string | null = null) => ({
    entity_id: `00000000-0000-4000-8000-0000000d${String(n).padStart(4, "0")}`,
    detached_at: detached,
  });
  const attached = (n: number) =>
    Array.from({ length: n }, (_, i) => pair(100 + i));

  it("is ok at once when the pair is already attached", async () => {
    const t = topicStub([ok([...attached(2), { ...pair(1) }])]);
    expect(await addTopicIn(t.db, NOTE, TOPIC)).toEqual({ ok: true });
    expect(t.calls).toHaveLength(1);
    expect(t.calls[0]).toEqual({
      table: "note_entities",
      ops: [
        ["select", ["entity_id, detached_at"]],
        ["eq", ["note_id", NOTE]],
      ],
    });
  });

  it("answers full when the note holds five attached topics, and writes nothing", async () => {
    const t = topicStub([ok(attached(5))]);
    expect(await addTopicIn(t.db, NOTE, TOPIC)).toEqual({
      ok: false,
      reason: "full",
    });
    expect(t.calls).toHaveLength(1);
  });

  it("does not count a detached pair as one of the five", async () => {
    const t = topicStub([
      ok([...attached(4), pair(9, "2026-11-20T00:00:00Z")]),
      ok([]),
    ]);
    expect(await addTopicIn(t.db, NOTE, TOPIC)).toEqual({ ok: true });
  });

  it("clears detached_at on a detached pair, and asks for the note back", async () => {
    const t = topicStub([
      ok([...attached(1), { entity_id: TOPIC, detached_at: "2026-11-20" }]),
      ok([{ note_id: NOTE }]),
    ]);
    expect(await addTopicIn(t.db, NOTE, TOPIC)).toEqual({ ok: true });
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]).toEqual({
      table: "note_entities",
      ops: [
        ["update", [{ detached_at: null }]],
        ["eq", ["note_id", NOTE]],
        ["eq", ["entity_id", TOPIC]],
        ["select", ["note_id"]],
      ],
    });
  });

  it("is not ok when clearing matched no row", async () => {
    const t = topicStub([
      ok([{ entity_id: TOPIC, detached_at: "2026-11-20" }]),
      ok([]),
    ]);
    expect(await addTopicIn(t.db, NOTE, TOPIC)).toEqual({
      ok: false,
      reason: "failed",
    });
  });

  it("inserts a new pair with confidence 1", async () => {
    const t = topicStub([ok(attached(2)), ok(null)]);
    expect(await addTopicIn(t.db, NOTE, TOPIC)).toEqual({ ok: true });
    expect(t.calls[1]).toEqual({
      table: "note_entities",
      ops: [["insert", [{ note_id: NOTE, entity_id: TOPIC, confidence: 1 }]]],
    });
  });

  it("answers a duplicate on insert (a race) as ok", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = topicStub([
      ok([]),
      { data: null, error: { message: "duplicate", code: "23505" } },
    ]);
    expect(await addTopicIn(t.db, NOTE, TOPIC)).toEqual({ ok: true });
    spy.mockRestore();
  });

  it("answers failed when the insert is refused, logging only code and message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = topicStub([
      ok([]),
      {
        data: null,
        error: { message: "refused", code: "42501", details: "Secret" },
      },
    ]);
    expect(await addTopicIn(t.db, NOTE, TOPIC)).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith("addTopic failed", "42501", "refused");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("Secret");
    spy.mockRestore();
  });

  it("answers failed when the pairs cannot be read", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = topicStub([
      { data: null, error: { message: "boom", code: "XX000" } },
    ]);
    expect(await addTopicIn(t.db, NOTE, TOPIC)).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(t.calls).toHaveLength(1);
    spy.mockRestore();
  });

  it("refuses a hostile argument before any query or session check", async () => {
    for (const bad of hostile) {
      for (const [n, e] of [
        [bad, TOPIC],
        [NOTE, bad],
      ]) {
        const t = topicStub([]);
        expect(await addTopicIn(t.db, n, e)).toEqual({
          ok: false,
          reason: "failed",
        });
        expect(t.from).not.toHaveBeenCalled();
        expect(t.auth.getUser).not.toHaveBeenCalled();
      }
    }
  });

  it("is not ok without a session, and sends no query", async () => {
    const t = topicStub([], null);
    expect(await addTopicIn(t.db, NOTE, TOPIC)).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(t.from).not.toHaveBeenCalled();
  });
});

describe("createNoteIn", () => {
  it("inserts a private note in the active member’s workspace, independent of the title", async () => {
    const t = stub();
    expect(
      await createNoteIn(t.db, HIVE, W1, NOTE, "  Site/visit  ", "A\nB"),
    ).toEqual({ ok: true });
    const calls = t.calls.filter((c) => c.table === "notes");
    expect(calls).toHaveLength(1);
    expect(args(calls[0]!, "insert")).toEqual([
      {
        id: NOTE,
        member_id: ME,
        workspace_id: W1,
        hive_id: HIVE,
        title: "Site/visit",
        body: "A\nB",
        path: "Notes/" + NOTE + ".md",
        visibility: "private",
      },
    ]);
  });
  it("refuses malformed input before a query", async () => {
    const t = stub();
    for (const [workspace, id, title, body] of [
      [W1, NOTE, "", "Text"],
      [W1, NOTE, "Title", "  "],
      [W1, NOTE, "Title", "a".repeat(200001)],
      [W1, NOTE, "x".repeat(121), "Text"],
      [W1, NOTE, "A\nB", "Text"],
      [W1, NOTE, {}, "Text"],
      [W1, NOTE, "Title", false],
      ["oops", NOTE, "Title", "Text"],
      [W1, "no id", "Title", "Text"],
    ])
      expect(
        await createNoteIn(t.db, HIVE, workspace, id, title, body),
      ).toEqual({ ok: false });
    expect(t.calls).toEqual([]);
    expect(t.auth.getUser).not.toHaveBeenCalled();
  });
  it("refuses a signed-out session or a change of hive", async () => {
    for (const [t, id] of [
      [stub({ user: null }), HIVE],
      [stub(), OUTSIDE],
    ] as const) {
      expect(await createNoteIn(t.db, id, W1, NOTE, "Title", "Text")).toEqual({
        ok: false,
      });
      expect(t.calls.filter((c) => c.table === "notes")).toEqual([]);
    }
  });
  it("a retry only accepts the exact saved private note, never replacing a row", async () => {
    const row = { title: "Title", body: "Text", visibility: "private" };
    for (const existing of [
      row,
      { ...row, visibility: "group" },
      { ...row, title: "Other" },
      { ...row, body: "Old" },
      null,
    ]) {
      const t = stub({
        write: { error: { code: "23505", message: "Duplicate" }, data: null },
        existing: ok(existing),
      });
      expect(await createNoteIn(t.db, HIVE, W1, NOTE, "Title", "Text")).toEqual(
        { ok: existing === row },
      );
      expect(
        t.calls
          .at(-1)
          ?.ops.filter(([op]) => op === "eq")
          .map(([, a]) => a),
      ).toEqual(
        expect.arrayContaining([
          ["id", NOTE],
          ["workspace_id", W1],
          ["member_id", ME],
        ]),
      );
      expect(writes(t, "notes")).toEqual([]);
    }
  });
});
