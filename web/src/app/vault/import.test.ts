import { afterEach, describe, expect, it, vi } from "vitest";
import { BATCH_BYTES, noteBytes, type ImportNote } from "../../import/plan";
import {
  MAX_FRONTMATTER_BYTES,
  MAX_TITLE_CHARS,
  cleanBatch,
  cleanWorkspaceName,
  createImportWorkspaceIn,
  importBatchIn,
  reviewBatchIn,
} from "./import";

const HIVE = "00000000-0000-4000-8000-000000000a01";
const OTHER_HIVE = "00000000-0000-4000-8000-000000000a02";
const ME = "00000000-0000-4000-8000-000000000001";
const AHMED = "00000000-0000-4000-8000-000000000002";
const UID = "00000000-0000-4000-8000-0000000000aa";
/** A "now" for the checks that take one; the tests that do not pass it use dates long past. */
const NOW = Date.UTC(2026, 10, 24, 9, 30);
const WRITTEN = "2025-03-14T12:00:00.000Z";
const MODIFIED = "2025-06-01T08:15:30.250Z";
const W1 = "00000000-0000-4000-8000-000000000b01";
const NEW_WS = "00000000-0000-4000-8000-000000000b09";

type Err = { message: string; code?: string };
type Res = { data: unknown; error: Err | null };
type Row = Record<string, unknown>;
type Call = { table: string; ops: [string, unknown[]][] };

const ok = (data: unknown): Res => ({ data, error: null });
const no = (message: string, code?: string): Res => ({
  data: null,
  error: { message, code },
});
const op = (c: Call, name: string) => c.ops.find(([m]) => m === name)?.[1];
const kind = (c: Call) =>
  op(c, "insert") ? "insert" : op(c, "update") ? "update" : "select";

/**
 * A small database in memory, speaking the part of the client the import uses. `fail` answers
 * for a call before it touches anything; an insert of several rows is all or nothing.
 */
function fake(
  opts: {
    user?: { id: string } | null;
    workspaces?: Row[];
    members?: Row[];
    notes?: Row[];
    fail?: (c: Call, nth: number) => Res | undefined;
  } = {},
) {
  const tables: Record<string, Row[]> = {
    workspaces: opts.workspaces ?? [{ id: W1, hive_id: HIVE, member_id: ME }],
    members: opts.members ?? [
      { id: ME, hive_id: HIVE, user_id: UID },
      { id: AHMED, hive_id: HIVE, user_id: "someone-else" },
    ],
    notes: opts.notes ?? [],
  };
  const calls: Call[] = [];
  let ids = 0;
  const newId = () =>
    `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;

  const run = (c: Call): Res => {
    const said = opts.fail?.(
      c,
      calls.filter((x) => x.table === c.table).length,
    );
    if (said) return said;
    const table = tables[c.table]!;
    const matches = (r: Row) =>
      c.ops.every(([m, a]) => {
        if (m === "eq") return r[a[0] as string] === a[1];
        return true;
      });
    const inserted = op(c, "insert")?.[0];
    if (inserted !== undefined) {
      const list = (Array.isArray(inserted) ? inserted : [inserted]) as Row[];
      for (const r of list) {
        const key = c.table === "workspaces" ? "name" : "path";
        const scope = c.table === "workspaces" ? "member_id" : "workspace_id";
        if (table.some((x) => x[key] === r[key] && x[scope] === r[scope]))
          return no("duplicate key value violates unique constraint", "23505");
      }
      const made = list.map((r) => ({
        ...(c.table === "notes" ? { folder_id: null, version: 1 } : {}),
        ...r,
        id: c.table === "workspaces" ? NEW_WS : newId(),
      }));
      table.push(...made);
      return ok(op(c, "select") ? made : null);
    }
    const patch = op(c, "update")?.[0] as Row | undefined;
    if (patch) {
      const hit = table.filter(matches);
      for (const r of hit)
        Object.assign(r, patch, { version: (r.version as number) + 1 });
      return ok(op(c, "select") ? hit.map((r) => ({ id: r.id })) : null);
    }
    const limit = op(c, "limit")?.[0] as number | undefined;
    const hit = table.filter(matches);
    return ok(limit === undefined ? hit : hit.slice(0, limit));
  };

  const from = vi.fn((table: string) => {
    const call: Call = { table, ops: [] };
    calls.push(call);
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "filter", "limit", "insert", "update"])
      chain[m] = (...args: unknown[]) => {
        call.ops.push([m, args]);
        return chain;
      };
    chain.then = (res: (r: Res) => unknown, rej: (e: unknown) => unknown) =>
      Promise.resolve()
        .then(() => run(call))
        .then(res, rej);
    return chain;
  });
  const user = opts.user === undefined ? { id: UID } : opts.user;
  const auth = {
    getUser: vi.fn(async () => ({ data: { user }, error: null })),
  };
  return { db: { from, auth } as never, calls, tables, from, auth };
}

const note = (path: string, extra: Partial<ImportNote> = {}): ImportNote => ({
  path,
  title: path.replace(/^.*\//, "").replace(/\.md$/i, ""),
  body: `text of ${path}\n`,
  frontmatter: {},
  ...extra,
});
const outcomes = (r: Awaited<ReturnType<typeof importBatchIn>>) =>
  r.ok ? r.outcomes.map((o) => [o.path, o.outcome]) : r;
const shape = (t: { calls: Call[] }) =>
  t.calls.map((c) => `${c.table}.${kind(c)}`);

afterEach(() => vi.restoreAllMocks());
const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

describe("cleanWorkspaceName", () => {
  it("trims what the database trims and takes 1 to 60 characters", () => {
    expect(cleanWorkspaceName("  My vault \t\n\r\f\u000B")).toBe("My vault");
    expect(cleanWorkspaceName("x".repeat(60))).toBe("x".repeat(60));
    // Counted in characters, as the database counts them.
    expect(cleanWorkspaceName("😀".repeat(60))).toBe("😀".repeat(60));
    expect(cleanWorkspaceName("vault  v")).toBe("vault  v");
  });

  it("refuses the rest", () => {
    for (const v of [
      "",
      "   ",
      " \t\n\r\f\u000B",
      "x".repeat(61),
      "😀".repeat(61),
      "a\u0000b",
      "x".repeat(5000),
      null,
      undefined,
      42,
      ["Vault"],
      { name: "Vault" },
    ])
      expect(cleanWorkspaceName(v), String(v)).toBeNull();
  });
});

describe("createImportWorkspaceIn", () => {
  it("inserts the workspace under the person's own member in that hive", async () => {
    const t = fake();
    expect(await createImportWorkspaceIn(t.db, HIVE, "  My vault ")).toEqual({
      ok: true,
      id: NEW_WS,
    });
    expect(shape(t)).toEqual(["members.select", "workspaces.insert"]);
    expect(t.calls[0]!.ops).toEqual([
      ["select", ["id"]],
      ["eq", ["hive_id", HIVE]],
      ["eq", ["user_id", UID]],
      ["limit", [1]],
    ]);
    expect(t.calls[1]!.ops).toEqual([
      ["insert", [{ hive_id: HIVE, member_id: ME, name: "My vault" }]],
      ["select", ["id"]],
    ]);
    expect(t.auth.getUser).toHaveBeenCalledTimes(1);
  });

  it("checks the hive id and the name before any query", async () => {
    const t = fake();
    for (const hive of ["", "1 or 1=1", null, undefined, 7, [HIVE], {}])
      expect(await createImportWorkspaceIn(t.db, hive, "Vault")).toEqual({
        ok: false,
        reason: "failed",
      });
    for (const name of ["", "  ", "x".repeat(61), null, 7, ["Vault"]])
      expect(await createImportWorkspaceIn(t.db, HIVE, name)).toEqual({
        ok: false,
        reason: "name",
      });
    expect(t.from).not.toHaveBeenCalled();
    expect(t.auth.getUser).not.toHaveBeenCalled();
  });

  it("needs a session", async () => {
    const t = fake({ user: null });
    expect(await createImportWorkspaceIn(t.db, HIVE, "Vault")).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(t.from).not.toHaveBeenCalled();
  });

  it("makes nothing in a hive the person is not a member of", async () => {
    const t = fake();
    expect(await createImportWorkspaceIn(t.db, OTHER_HIVE, "Vault")).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(shape(t)).toEqual(["members.select"]);
  });

  it("never takes somebody else's member, whatever the read answers", async () => {
    // The read is filtered by the session's own user id.
    const t = fake({ members: [{ id: AHMED, hive_id: HIVE, user_id: "x" }] });
    expect(await createImportWorkspaceIn(t.db, HIVE, "Vault")).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(t.tables.workspaces).toHaveLength(1);
  });

  it("answers taken, limit and name from what the database refuses, and never its words", async () => {
    const log = quiet();
    const refusals: [Res, string][] = [
      [no("duplicate key value violates unique constraint", "23505"), "taken"],
      [no("you already have 20 workspaces", "P0001"), "limit"],
      [no("a workspace needs a name", "P0001"), "name"],
      [no("that workspace name is too long", "P0001"), "name"],
      [no("this hive is being deleted", "P0001"), "failed"],
      [no("new row violates row-level security policy", "42501"), "failed"],
      [no("anything else"), "failed"],
    ];
    for (const [res, reason] of refusals) {
      const t = fake({
        fail: (c) => (c.table === "workspaces" ? res : undefined),
      });
      const made = await createImportWorkspaceIn(t.db, HIVE, "Vault");
      expect(made).toEqual({ ok: false, reason });
      expect(JSON.stringify(made)).not.toContain(res.error!.message);
    }
    expect(log).toHaveBeenCalledTimes(refusals.length);
  });

  it("says taken for a name the person already uses", async () => {
    quiet();
    const t = fake({
      workspaces: [{ id: W1, hive_id: HIVE, member_id: ME, name: "Vault" }],
    });
    expect(await createImportWorkspaceIn(t.db, HIVE, " Vault ")).toEqual({
      ok: false,
      reason: "taken",
    });
  });

  it("fails when the member read fails or the answer is not an id", async () => {
    quiet();
    const broken = fake({
      fail: (c) => (c.table === "members" ? no("boom", "XX000") : undefined),
    });
    expect(await createImportWorkspaceIn(broken.db, HIVE, "Vault")).toEqual({
      ok: false,
      reason: "failed",
    });
    expect(shape(broken)).toEqual(["members.select"]);
    const odd = fake({
      fail: (c) =>
        c.table === "workspaces" ? ok([{ id: "nope" }]) : undefined,
    });
    expect(await createImportWorkspaceIn(odd.db, HIVE, "Vault")).toEqual({
      ok: false,
      reason: "failed",
    });
  });
});

describe("cleanBatch", () => {
  it("rebuilds each note from the four known keys", () => {
    const [c] = cleanBatch([
      {
        ...note("a/b.md", {
          frontmatter: { tags: ["x"], n: 1, deep: { k: null } },
        }),
        visibility: "group",
        shared_with: [AHMED],
        member_id: AHMED,
        hive_id: OTHER_HIVE,
        id: W1,
      },
    ])!;
    expect(c).toEqual({
      note: {
        path: "a/b.md",
        title: "b",
        body: "text of a/b.md\n",
        frontmatter: { tags: ["x"], n: 1, deep: { k: null } },
      },
      dir: "a",
      storable: true,
    });
  });

  it("refuses a batch that is not a list of 1 to 25 notes", () => {
    for (const v of [
      null,
      undefined,
      "notes",
      7,
      {},
      [],
      { length: 1, 0: note("a.md") },
    ])
      expect(cleanBatch(v), String(v)).toBeNull();
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => note(`n/${i}.md`));
    expect(cleanBatch(many(25))).toHaveLength(25);
    expect(cleanBatch(many(26))).toBeNull();
  });

  it("refuses a path that is not clean or is not markdown", () => {
    for (const path of [
      "",
      "a.txt",
      "/a.md",
      "a//b.md",
      "a/b.md/",
      "./a.md",
      "../a.md",
      "a/../b.md",
      "a\\b.md",
      ".obsidian/a.md",
      "a/.b.md",
      "a\u0000.md",
      "x".repeat(498) + ".md",
      7,
      null,
      ["a.md"],
    ])
      expect(
        cleanBatch([note("ok.md"), { ...note("x.md"), path }]),
        String(path),
      ).toBeNull();
    expect(cleanBatch([note("LOUD.MD"), note('a "b", (c).md')])).toHaveLength(
      2,
    );
  });

  it("refuses a path given twice", () => {
    expect(cleanBatch([note("a.md"), note("b.md"), note("a.md")])).toBeNull();
    // Another case is another path, as it is for the database.
    expect(cleanBatch([note("a.md"), note("A.md")])).toHaveLength(2);
  });

  it("refuses a title, a text or fields of the wrong shape", () => {
    const bad: Record<string, unknown>[] = [
      { title: "" },
      { title: 7 },
      { title: null },
      { title: ["a"] },
      { title: undefined },
      { body: null },
      { body: 7 },
      { body: ["text"] },
      { body: undefined },
      { frontmatter: null },
      { frontmatter: undefined },
      { frontmatter: [] },
      { frontmatter: ["a"] },
      { frontmatter: "title: x" },
      { frontmatter: 7 },
      { frontmatter: new Map([["a", 1]]) },
      { frontmatter: new Date(0) },
      { frontmatter: { when: new Date(0) } },
      { frontmatter: { n: Number.NaN } },
      { frontmatter: { n: Number.POSITIVE_INFINITY } },
      { frontmatter: { n: 10n } },
      { frontmatter: { n: undefined } },
      { frontmatter: { f: () => 1 } },
      { frontmatter: { s: Symbol("s") } },
      { frontmatter: { list: [new Set([1])] } },
      { frontmatter: new (class Fields {})() },
    ];
    for (const extra of bad)
      expect(
        cleanBatch([{ ...note("a.md"), ...extra }]),
        Object.keys(extra)[0] + ": " + String(Object.values(extra)[0]),
      ).toBeNull();
    for (const item of [null, "a.md", 7, [note("a.md")], new Map()])
      expect(cleanBatch([item])).toBeNull();
    // An empty text and empty fields are a note.
    expect(cleanBatch([note("a.md", { body: "" })])).toHaveLength(1);
  });

  it("refuses fields nested deeper than anything a note holds, without falling over", () => {
    let deep: Record<string, unknown> = {};
    for (let i = 0; i < 40; i++) deep = { deep };
    expect(cleanBatch([note("a.md", { frontmatter: deep })])).toBeNull();
    let far: unknown[] = [];
    for (let i = 0; i < 50_000; i++) far = [far];
    expect(cleanBatch([note("a.md", { frontmatter: { far } })])).toBeNull();
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(cleanBatch([note("a.md", { frontmatter: loop })])).toBeNull();
  });

  it("refuses a note over 1 MB and a batch over 3 MB", () => {
    expect(
      cleanBatch([note("a.md", { body: "x".repeat(1_000_000) })]),
    ).toHaveLength(1);
    expect(
      cleanBatch([note("a.md", { body: "x".repeat(1_000_001) })]),
    ).toBeNull();
    // Bytes, not characters.
    expect(
      cleanBatch([note("a.md", { body: "é".repeat(500_001) })]),
    ).toBeNull();
    const big = "x".repeat(990_000);
    const three = [1, 2, 3].map((i) => note(`${i}.md`, { body: big }));
    expect(cleanBatch(three)).toHaveLength(3);
    expect(
      cleanBatch([...three, note("4.md", { body: "x".repeat(40_000) })]),
    ).toBeNull();
    // What counts is what travels: a text of control characters is six times its size.
    const heavy = note("h.md", { body: "\u0001".repeat(600_000) });
    expect(noteBytes(heavy)).toBeGreaterThan(BATCH_BYTES);
    expect(cleanBatch([heavy])).toBeNull();
    expect(
      cleanBatch([note("t.md", { title: "t".repeat(BATCH_BYTES) })]),
    ).toBeNull();
  });

  it("marks a title or fields too big to store, and refuses nothing for them", () => {
    const long = note("long.md", { title: "t".repeat(MAX_TITLE_CHARS + 1) });
    const edge = note("edge.md", { title: "t".repeat(MAX_TITLE_CHARS) });
    const fat = note("fat.md", {
      frontmatter: { blob: "x".repeat(MAX_FRONTMATTER_BYTES) },
    });
    const fits = note("fits.md", {
      frontmatter: { blob: "x".repeat(MAX_FRONTMATTER_BYTES - 11) },
    });
    expect(
      cleanBatch([long, edge, fat, fits])!.map((c) => [
        c.note.path,
        c.storable,
      ]),
    ).toEqual([
      ["long.md", false],
      ["edge.md", true],
      ["fat.md", false],
      ["fits.md", true],
    ]);
  });

  it("takes the two dates as ISO texts of its own making", () => {
    const [a, b, c] = cleanBatch(
      [
        note("a.md", {
          written_at: "2025-03-14T12:00:00.000Z",
          modified_at: "2025-06-01T08:15:30.250Z",
        }),
        note("b.md", { written_at: "2025-03-14" }),
        note("c.md", { modified_at: "2025-06-01T10:15:30+02:00" }),
      ],
      NOW,
    )!;
    expect(a!.note).toEqual({
      ...note("a.md"),
      written_at: "2025-03-14T12:00:00.000Z",
      modified_at: "2025-06-01T08:15:30.250Z",
    });
    expect(b!.note).toEqual({
      ...note("b.md"),
      written_at: "2025-03-14T12:00:00.000Z",
    });
    expect(Object.keys(b!.note)).not.toContain("modified_at");
    expect(c!.note).toEqual({
      ...note("c.md"),
      modified_at: "2025-06-01T08:15:30.000Z",
    });
    // A note without dates has neither key.
    expect(
      Object.keys(cleanBatch([note("d.md")], NOW)![0]!.note).sort(),
    ).toEqual(["body", "frontmatter", "path", "title"]);
    expect(
      Object.keys(
        cleanBatch(
          [{ ...note("d.md"), written_at: undefined, modified_at: undefined }],
          NOW,
        )![0]!.note,
      ).sort(),
    ).toEqual(["body", "frontmatter", "path", "title"]);
  });

  it("refuses a batch whose date is not a text", () => {
    for (const key of ["written_at", "modified_at"])
      for (const v of [
        1_741_953_600_000,
        null,
        true,
        ["2025-03-14"],
        { at: "2025-03-14" },
        new Date(0),
      ])
        expect(
          cleanBatch([note("ok.md"), { ...note("a.md"), [key]: v }], NOW),
          `${key}: ${String(v)}`,
        ).toBeNull();
  });

  it("drops a date it cannot use and keeps the note", () => {
    for (const v of [
      "soon",
      "",
      "2025-02-30",
      "1989-12-31",
      new Date(NOW + 1).toISOString(),
      "2031-01-01",
      "2025-03-14T12:00:00.000Z' or '1'='1",
      "2025-03-14".padEnd(41, " "),
      "x".repeat(100_000),
    ]) {
      const [c] = cleanBatch(
        [note("a.md", { written_at: v, modified_at: v })],
        NOW,
      )!;
      expect(c, v.slice(0, 50)).toEqual({
        note: note("a.md"),
        dir: null,
        storable: true,
      });
      expect(Object.keys(c!.note).sort()).toEqual([
        "body",
        "frontmatter",
        "path",
        "title",
      ]);
    }
    // One of the two can be dropped by itself.
    expect(
      cleanBatch(
        [note("a.md", { written_at: "2025-03-14", modified_at: "2031-01-01" })],
        NOW,
      )![0]!.note,
    ).toEqual({ ...note("a.md"), written_at: "2025-03-14T12:00:00.000Z" });
  });

  it("never keeps a last change before the written date", () => {
    expect(
      cleanBatch(
        [note("a.md", { written_at: "2025-03-14", modified_at: "2020-01-01" })],
        NOW,
      )![0]!.note,
    ).toEqual({
      ...note("a.md"),
      written_at: "2025-03-14T12:00:00.000Z",
      modified_at: "2025-03-14T12:00:00.000Z",
    });
  });
});

describe("importBatchIn", () => {
  it("refuses a malformed batch without a query or a look at the session", async () => {
    const t = fake();
    const refused: [unknown, unknown][] = [
      ["", [note("a.md")]],
      ["1 or 1=1", [note("a.md")]],
      [null, [note("a.md")]],
      [[W1], [note("a.md")]],
      [W1, null],
      [W1, []],
      [W1, "notes"],
      [W1, Array.from({ length: 26 }, (_, i) => note(`${i}.md`))],
      [W1, [note("a.md"), note("a.md")]],
      [W1, [note("../a.md")]],
      [W1, [note(".git/a.md")]],
      [W1, [note("a.txt")]],
      [W1, [note("a.md", { body: "x".repeat(1_000_001) })]],
      [
        W1,
        [1, 2, 3, 4].map((i) => note(`${i}.md`, { body: "x".repeat(990_000) })),
      ],
      [W1, [{ ...note("a.md"), title: 7 }]],
      [W1, [{ ...note("a.md"), frontmatter: ["a"] }]],
      [W1, [{ ...note("a.md"), frontmatter: null }]],
      [W1, [{ ...note("a.md"), frontmatter: { when: new Date(0) } }]],
    ];
    for (const [ws, notes] of refused)
      expect(await importBatchIn(t.db, ws, notes)).toEqual({ ok: false });
    expect(t.from).not.toHaveBeenCalled();
    expect(t.auth.getUser).not.toHaveBeenCalled();
  });

  it("needs a session", async () => {
    const t = fake({ user: null });
    expect(await importBatchIn(t.db, W1, [note("a.md")])).toEqual({
      ok: false,
    });
    expect(t.from).not.toHaveBeenCalled();
  });

  it("refuses a workspace the person cannot read, and writes nothing", async () => {
    const t = fake({ workspaces: [] });
    expect(await importBatchIn(t.db, W1, [note("a.md")])).toEqual({
      ok: false,
    });
    expect(shape(t)).toEqual(["workspaces.select"]);
  });

  it("refuses a workspace whose member is not the person's own, and writes nothing", async () => {
    const log = quiet();
    // Should the workspace read ever answer somebody else's row, the member read does not.
    const t = fake({
      workspaces: [{ id: W1, hive_id: HIVE, member_id: AHMED }],
    });
    expect(await importBatchIn(t.db, W1, [note("a.md")])).toEqual({
      ok: false,
    });
    expect(shape(t)).toEqual(["workspaces.select", "members.select"]);
    // A member of the person's in another hive than the workspace's row names.
    const astride = fake({
      workspaces: [{ id: W1, hive_id: OTHER_HIVE, member_id: ME }],
    });
    expect(await importBatchIn(astride.db, W1, [note("a.md")])).toEqual({
      ok: false,
    });
    expect(shape(astride)).toEqual(["workspaces.select", "members.select"]);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("previews without creating anything and keeps the approved mode and stamp only", async () => {
    const t = fake();
    const stamp = "b".repeat(32);
    const access = {
      scope: "group",
      held: false,
      readers: [],
      rule: "Team",
      stamp,
    };
    const rows = [
      { path: "Team/a.md", status: "new", access, copy: null, stamp },
    ];
    const rpc = vi.fn(async () => ok(rows));
    const db = { ...(t.db as object), rpc } as never;
    const n = note("Team/a.md", { modified_at: MODIFIED, written_at: WRITTEN });
    expect(await reviewBatchIn(db, W1, [n], HIVE)).toEqual(rows);
    expect(rpc).toHaveBeenCalledWith("vault_import", {
      p_workspace: W1,
      p_commit: false,
      p_rows: [n],
    });
    expect(await reviewBatchIn(db, W1, [n], OTHER_HIVE)).toBeNull();
    expect(
      await importBatchIn(db, W1, [{ ...n, choice: "inherit" }], HIVE),
    ).toEqual({ ok: false });
    expect(rpc).toHaveBeenCalledTimes(1);
    await importBatchIn(
      db,
      W1,
      [{ ...n, choice: "inherit", stamp, visibility: "group", id: AHMED }],
      HIVE,
    );
    expect(rpc).toHaveBeenLastCalledWith("vault_import", {
      p_workspace: W1,
      p_commit: true,
      p_rows: [{ ...n, choice: "inherit", stamp }],
    });
  });
  it("reports file-specific failures, ignores unordered rogue rows, and logs no content", async () => {
    const t = fake();
    const notes = [
      note("large.md", { title: "x".repeat(MAX_TITLE_CHARS + 1) }),
      note("keep.md"),
      note("missing.md"),
    ];
    const rpc = vi.fn(async () =>
      ok([
        { path: "other.md", outcome: "created" },
        { path: "keep.md", outcome: "created" },
      ]),
    );
    const result = await importBatchIn(
      { ...(t.db as object), rpc } as never,
      W1,
      notes,
    );
    expect(outcomes(result)).toEqual([
      ["large.md", "failed"],
      ["keep.md", "created"],
      ["missing.md", "failed"],
    ]);
    const log = quiet();
    expect(
      (
        await importBatchIn(
          { ...(t.db as object), rpc: async () => no("keep.md") } as never,
          W1,
          notes,
        )
      ).ok,
    ).toBe(false);
    expect(JSON.stringify(log.mock.calls)).not.toContain("keep.md");
  });
});
it("never updates existing content behind a bland import request", async () => {
  const t = fake({
    notes: [
      {
        id: NEW_WS,
        workspace_id: W1,
        path: "a.md",
        title: "Original",
        body: "First",
        frontmatter: {},
      },
    ],
  });
  const rpc = vi.fn(async () => ok([{ path: "a.md", outcome: "skipped" }]));
  const result = await importBatchIn(
    { ...(t.db as object), rpc } as never,
    W1,
    [note("a.md", { body: "new" })],
  );
  expect(result).toEqual({
    ok: true,
    outcomes: [{ path: "a.md", outcome: "skipped" }],
  });
  expect(rpc).toHaveBeenCalledWith(
    "vault_import",
    expect.objectContaining({
      p_workspace: W1,
      p_commit: true,
      p_rows: [expect.objectContaining({ choice: "private" })],
    }),
  );
});
