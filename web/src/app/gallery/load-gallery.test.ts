import { afterEach, describe, expect, it, vi } from "vitest";
import { PDF_THUMB_MAX, THUMB_MAX } from "../../gallery/kind";
import {
  FILE_COLUMNS,
  loadGallery,
  loadPage,
  loadIndexPage,
  NO_FILTER,
} from "./load-gallery";

const HIVE = "00000000-0000-4000-8000-000000000a01";
const ME = "00000000-0000-4000-8000-000000000001";
const AHMED = "00000000-0000-4000-8000-000000000002";
const U_ME = "11111111-1111-4111-8111-111111111101";
const GONE = "00000000-0000-4000-8000-0000000000ee";
const W1 = "00000000-0000-4000-8000-000000000b01";
const N1 = "00000000-0000-4000-8000-000000010001";
const N2 = "00000000-0000-4000-8000-000000010002";
const N3 = "00000000-0000-4000-8000-000000010003";
const S1 = "00000000-0000-4000-8000-0000000000c1";
const S2 = "00000000-0000-4000-8000-0000000000c2";
const F1 = "00000000-0000-4000-8000-0000000000f1";
const F2 = "00000000-0000-4000-8000-0000000000f2";

type Err = { message: string; code?: string; details?: string };
type Res = { data: unknown; error: Err | null };
type Call = { table: string; ops: [string, unknown[]][] };
type Signed = {
  path: string | null;
  signedUrl: string | null;
  error: string | null;
};

const ok = (data: unknown): Res => ({ data, error: null });
const fid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function file(n: number, over: Record<string, unknown> = {}) {
  const created = `2026-11-20T10:00:00.${String(999999 - n).padStart(6, "0")}+00:00`;
  return {
    id: fid(n),
    member_id: ME,
    workspace_id: W1,
    note_id: null,
    storage_path: `${ME}/${W1}/outputs/doc/acme/file-${n}.pdf`,
    name: `file-${n}.pdf`,
    mime: "application/pdf",
    size_bytes: 1000 + n,
    created_at: created,
    dated_at: created,
    kind: "pdf",
    session_id: null,
    source_path: null,
    preview_path: null,
    ...over,
  };
}

/** A deck: never a thumbnail, never opened inline. */
const deck = (n: number, over: Record<string, unknown> = {}) =>
  file(n, {
    name: `deck-${n}.pptx`,
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    kind: "slides",
    storage_path: `${ME}/${W1}/outputs/deck/acme/deck-${n}.pptx`,
    ...over,
  });

function session(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    title: "Proposal work",
    agent_name: "Claude",
    started_at: "2026-11-20T09:00:00+00:00",
    ended_at: "2026-11-20T09:30:00+00:00",
    note_id: null,
    member_id: ME,
    ...over,
  };
}

const image = (n: number, over: Record<string, unknown> = {}) =>
  file(n, {
    name: `photo-${n}.png`,
    mime: "image/png",
    kind: "image",
    storage_path: `${ME}/${W1}/outputs/img/acme/photo-${n}.png`,
    ...over,
  });

/** The session cookie's access token: its payload names the user. */
const tokenOf = (sub: string) =>
  `h.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.s`;

/**
 * A stand-in client: every `from(table)` chain is recorded and resolves to what `answer`
 * returns for it; `storage.from(bucket).createSignedUrls` is recorded and answers `sign`.
 */
function stub(
  answer: (c: Call) => Res | undefined,
  opts: {
    user?: { id: string } | null;
    sign?: (paths: string[]) => unknown;
    rpc?: (name: string) => Res;
  } = {},
) {
  const calls: Call[] = [];
  // Each request is filed under how many requests had been answered when it was made: requests
  // made together (one wave) share the number.
  let answered = 0;
  const made: { name: string; at: number }[] = [];
  const from = vi.fn((table: string) => {
    const call: Call = { table, ops: [] };
    calls.push(call);
    const entry = { name: table, at: answered };
    made.push(entry);
    const chain: Record<string, unknown> = {};
    for (const m of [
      "select",
      "eq",
      "neq",
      "order",
      "limit",
      "in",
      "or",
      "gt",
      "is",
      "gte",
      "lt",
      "like",
    ])
      chain[m] = (...args: unknown[]) => {
        // The read of the person's own oldest membership is filed apart from the hive's members.
        if (table === "members" && m === "eq" && args[0] === "user_id")
          entry.name = call.table = "own";
        call.ops.push([m, args]);
        return chain;
      };
    chain.then = (res: (r: Res) => unknown, rej: (e: unknown) => unknown) =>
      Promise.resolve(answer(call) ?? ok([]))
        .then((r) => {
          answered += 1;
          return r;
        })
        .then(res, rej);
    return chain;
  });
  const user = opts.user === undefined ? { id: U_ME } : opts.user;
  const auth = {
    getUser: vi.fn(async (): Promise<never> => {
      throw new Error("a loader must not call the auth server");
    }),
    getSession: vi.fn(async () => ({
      data: { session: user ? { access_token: tokenOf(user.id) } : null },
      error: null,
    })),
  };
  const buckets: string[] = [];
  const createSignedUrls = vi.fn(async (paths: string[], _ttl: number) => {
    made.push({ name: "storage", at: answered });
    return opts.sign
      ? opts.sign(paths)
      : {
          data: paths.map((path): Signed => ({
            path,
            signedUrl: `https://signed/${path}`,
            error: null,
          })),
          error: null,
        };
  });
  const storage = {
    from: vi.fn((bucket: string) => {
      buckets.push(bucket);
      return { createSignedUrls };
    }),
  };
  const rpcCalls: { name: string; params: unknown }[] = [];
  const rpc = vi.fn((name: string, params: unknown) => {
    rpcCalls.push({ name, params });
    made.push({ name: `rpc:${name}`, at: answered });
    return Promise.resolve(opts.rpc ? opts.rpc(name) : ok([])).then((r) => {
      answered += 1;
      return r;
    });
  });
  return {
    db: { from, auth, storage, rpc } as never,
    calls,
    rpc,
    rpcCalls,
    from,
    getUser: auth.getUser,
    createSignedUrls,
    buckets,
    /** The requests made, wave by wave, each wave's names sorted. */
    waves: () => {
      const at = [...new Set(made.map((m) => m.at))].sort((a, b) => a - b);
      return at.map((n) =>
        made
          .filter((m) => m.at === n)
          .map((m) => m.name)
          .sort(),
      );
    },
  };
}

const op = (c: Call, name: string) => c.ops.filter(([m]) => m === name);
const args = (c: Call, name: string) => op(c, name)[0]?.[1];
const table = (t: { calls: Call[] }, name: string) =>
  t.calls.filter((c) => c.table === name);

/** A hive with me and Ahmed; `files` and `notes` answer the two index reads. */
function world(
  opts: {
    files?: unknown[];
    notes?: unknown[];
    /** The read of the person's own oldest membership. */
    own?: unknown[];
    members?: unknown[];
    sessions?: unknown[];
    refs?: unknown[];
    folders?: unknown[];
    memberships?: unknown[];
    /** Notes answered only to a second notes read (the sessions' notes). */
    laterNotes?: unknown[];
    fail?: string;
  } = {},
) {
  return (c: Call): Res | undefined => {
    if (opts.fail === c.table)
      return {
        data: null,
        error: { message: "boom", code: "XX000", details: "Secret name" },
      };
    if (c.table === "own")
      return ok(
        opts.own ?? [{ id: ME, hive_id: HIVE, hive: { name: "Synapse" } }],
      );
    if (c.table === "members")
      return ok(
        opts.members ?? [
          { id: ME, display_name: "Danijel", user_id: U_ME },
          { id: AHMED, display_name: "Ahmed", user_id: "u-ahmed" },
        ],
      );
    if (c.table === "files") return ok(opts.files ?? []);
    if (c.table === "notes") return ok(opts.notes ?? []);
    if (c.table === "sessions") return ok(opts.sessions ?? []);
    if (c.table === "file_references") return ok(opts.refs ?? []);
    if (c.table === "gallery_folders") return ok(opts.folders ?? []);
    if (c.table === "gallery_folder_files") return ok(opts.memberships ?? []);
    return undefined;
  };
}

async function loaded(t: { db: never }) {
  const out = await loadGallery(t.db);
  if (out.state !== "ok") throw new Error(`state ${out.state}`);
  return out.data;
}

afterEach(() => vi.restoreAllMocks());

describe("loadGallery: states", () => {
  it("answers no-hive when the caller is in none", async () => {
    const t = stub(world({ own: [] }));
    expect(await loadGallery(t.db)).toEqual({ state: "no-hive" });
    expect(table(t, "files")).toHaveLength(0);
  });

  it.each([
    "own",
    "members",
    "files",
    "notes",
    "gallery_folders",
    "gallery_folder_files",
  ])(
    "answers error when the %s query fails, logging only code and message",
    async (failing) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const t = stub(
        world({
          fail: failing,
          files: [file(1, { note_id: N1 })],
        }),
      );
      expect(await loadGallery(t.db)).toEqual({ state: "error" });
      expect(JSON.stringify(log.mock.calls)).not.toContain("Secret name");
      expect(JSON.stringify(log.mock.calls)).toContain("XX000");
    },
  );

  it("answers error with no signed-in user", async () => {
    const t = stub(world({ files: [file(1)] }), { user: null });
    expect(await loadGallery(t.db)).toEqual({ state: "error" });
  });

  it("answers error when the user has no member row in the hive", async () => {
    const t = stub(world({ files: [file(1)] }), { user: { id: "u-nobody" } });
    expect(await loadGallery(t.db)).toEqual({ state: "error" });
  });

  it("answers an empty first page for a hive with no files", async () => {
    const t = stub(world());
    expect(await loadGallery(t.db)).toEqual({
      state: "ok",
      data: {
        hiveId: HIVE,
        files: [],
        sessions: [],
        folders: [],
        members: [
          { id: ME, name: "Danijel" },
          { id: AHMED, name: "Ahmed" },
        ],
        memberships: [],
        vaultFolders: [],
        vaultCapped: false,
        next: null,
      },
    });
    expect(table(t, "notes")).toHaveLength(0);
    expect(t.createSignedUrls).not.toHaveBeenCalled();
  });
});

describe("loadGallery: the files query", () => {
  it("selects the index columns, filters the hive, orders newest first and asks for 201", async () => {
    const t = stub(world({ files: [file(1)] }));
    await loaded(t);
    const [q] = table(t, "files");
    expect(table(t, "files")).toHaveLength(1);
    expect(args(q!, "select")).toEqual([
      "id,member_id,workspace_id,note_id,storage_path,name,mime,size_bytes,created_at,kind,session_id,vault_path,source_path,dated_at,preview_path,index_version,gallery_text(status)",
    ]);
    expect(op(q!, "eq").map(([, a]) => a)).toEqual([["hive_id", HIVE]]);
    expect(op(q!, "order").map(([, a]) => a)).toEqual([
      ["dated_at", { ascending: false }],
      ["id", { ascending: false }],
    ]);
    expect(args(q!, "limit")).toEqual([201]);
    expect(op(q!, "or")).toHaveLength(0);
  });

  it("reads the hive of the person's own oldest membership, once", async () => {
    const t = stub(world({ files: [file(1)] }));
    await loaded(t);
    expect(table(t, "own")).toHaveLength(1);
    expect(t.calls[0]!.table).toBe("own");
    expect(t.from.mock.calls[0]).toEqual(["members"]);
    expect(t.calls[0]!.ops).toEqual([
      [
        "select",
        [
          "id, hive_id, display_name, role, hive:hives!hive_id(name, delete_after)",
        ],
      ],
      ["eq", ["user_id", U_ME]],
      ["order", ["created_at", { ascending: true }]],
      ["order", ["id", { ascending: true }]],
      ["limit", [50]],
    ]);
    expect(args(table(t, "files")[0]!, "eq")).toEqual(["hive_id", HIVE]);
    // No call to the auth server: the user id is the one the session's token names.
    expect(t.getUser).not.toHaveBeenCalled();
  });

  it("reads the members of the hive with their names and users", async () => {
    const t = stub(world({ files: [file(1)] }));
    await loaded(t);
    const [q] = table(t, "members");
    expect(args(q!, "select")).toEqual(["id, display_name, user_id"]);
    expect(args(q!, "eq")).toEqual(["hive_id", HIVE]);
  });

  it("cuts 201 rows to 200 and points next at the 200th", async () => {
    const all = Array.from({ length: 201 }, (_, i) => file(i + 1));
    const t = stub(world({ files: all }));
    const data = await loaded(t);
    expect(data.files).toHaveLength(200);
    expect(data.files[199]!.id).toBe(fid(200));
    expect(data.next).toEqual({
      at: all[199]!.dated_at,
      id: fid(200),
    });
  });

  it("has no next when exactly 200 rows come back", async () => {
    const all = Array.from({ length: 200 }, (_, i) => file(i + 1));
    const data = await loaded(stub(world({ files: all })));
    expect(data.files).toHaveLength(200);
    expect(data.next).toBeNull();
  });
});

describe("loadGallery: a file", () => {
  it("carries the name, kind, size, date, owner and whether it is mine", async () => {
    const data = await loaded(
      stub(
        world({
          files: [
            file(1),
            file(2, { member_id: AHMED }),
            file(3, { member_id: GONE }),
            file(4, {
              size_bytes: null,
              name: "x.png",
              mime: "text/html",
              kind: "other",
            }),
            file(5, { kind: "something-new" }),
          ],
        }),
      ),
    );
    expect(data.files[0]).toEqual({
      id: fid(1),
      name: "file-1.pdf",
      kind: "pdf",
      size: 1001,
      created_at: file(1).created_at,
      owner: "Danijel",
      owner_id: ME,
      mine: true,
      note: null,
      sharing: "private",
      textStatus: null,
      indexVersion: fid(1),
      // A PDF up to 5 MB is its own thumbnail.
      thumb: `https://signed/${file(1).storage_path}`,
      session_id: null,
      fromVault: false,
      refs: [],
      folders: [],
      date: file(1).dated_at,
      vaultDir: null,
      preview: null,
    });
    expect(data.files[1]).toMatchObject({ owner: "Ahmed", mine: false });
    expect(data.files[2]).toMatchObject({ owner: "", mine: false });
    expect(data.files[3]).toMatchObject({ size: 0, kind: "other" });
    // The stored kind is read, not worked out again; one the gallery does not know is "other".
    expect(data.files[4]).toMatchObject({ kind: "other" });
  });

  it("marks a file a vault sync keeps, and never passes the vault path on", async () => {
    const data = await loaded(
      stub(
        world({
          files: [
            file(1, { vault_path: "decks/secret-plan/deck.html" }),
            file(2, { vault_path: null }),
            file(3),
            file(4, { member_id: AHMED, vault_path: "theirs/deck.html" }),
          ],
        }),
      ),
    );
    // A colleague's synced file is not marked.
    expect(data.files.map((f) => f.fromVault)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    const json = JSON.stringify(data);
    expect(json).not.toContain("vault_path");
    expect(json).not.toContain("secret-plan");
  });

  it("never returns a storage path, a workspace or a member id", async () => {
    const data = await loaded(
      stub(
        world({
          files: [
            image(1, { note_id: N1 }),
            deck(2, { member_id: AHMED, note_id: N2 }),
          ],
          notes: [
            { id: N1, title: "Mine", member_id: ME, effective: "group" },
            { id: N2, title: "His", member_id: AHMED, effective: "members" },
          ],
        }),
      ),
    );
    const json = JSON.stringify(data);
    for (const key of ["storage_path", "workspace_id", "member_id", "note_id"])
      expect(json).not.toContain(key);
    // Only a signed link names the object it opens.
    const besidesLinks = JSON.stringify(
      data.files.map((f) => ({ ...f, thumb: null, sampleUrl: null })),
    );
    expect(besidesLinks).not.toContain(W1);
    expect(besidesLinks).not.toContain("outputs/");
    expect(besidesLinks).not.toContain("outputs/deck");
    for (const f of data.files)
      expect(Object.keys(f).sort()).toEqual(
        [
          "created_at",
          "date",
          "fromVault",
          "folders",
          "id",
          "kind",
          "mine",
          "name",
          "note",
          "owner",
          "owner_id",
          "preview",
          "refs",
          "session_id",
          "sharing",
          "size",
          "thumb",
          "textStatus",
          ...(f.mine ? ["indexVersion"] : ["sampleUrl"]),
          "vaultDir",
        ].sort(),
      );
  });
});

describe("loadGallery: notes and sharing", () => {
  it("asks only for the distinct attached notes, with the database's visibility", async () => {
    const t = stub(
      world({
        files: [
          file(1, { note_id: N1 }),
          file(2, { note_id: N1 }),
          file(3),
          file(4, { note_id: N2 }),
        ],
      }),
    );
    await loaded(t);
    const [q] = table(t, "notes");
    expect(table(t, "notes")).toHaveLength(1);
    expect(args(q!, "select")).toEqual([
      "id,title,member_id,access:gallery_access",
    ]);
    expect(args(q!, "in")).toEqual(["id", [N1, N2]]);
  });

  it("asks for many notes in requests of at most 50 ids, so no request line grows too long", async () => {
    const nid = (n: number) =>
      `00000000-0000-4000-8000-0000000${String(10000 + n)}`;
    const files = Array.from({ length: 120 }, (_, i) =>
      file(i + 1, { note_id: nid(i + 1) }),
    );
    const t = stub(world({ files }));
    await loaded(t);
    const asked = table(t, "notes").map(
      (q) => (args(q, "in") as [string, string[]])[1],
    );
    expect(asked.map((ids) => ids.length)).toEqual([50, 50, 20]);
    expect(new Set(asked.flat()).size).toBe(120);
  });

  it("skips the notes query when no file is attached to one", async () => {
    const t = stub(world({ files: [file(1), file(2)] }));
    await loaded(t);
    expect(table(t, "notes")).toHaveLength(0);
  });

  it("requires an owner audience and respects links even under a private rule", async () => {
    const base = {
      scope: "private",
      readers: [],
      held: false,
      rule: null,
      stamp: "c".repeat(32),
    };
    const linked = {
      ...base,
      readers: [{ id: AHMED, name: "Ahmed", linked: true }],
    };
    const data = await loaded(
      stub(
        world({
          files: [
            file(1),
            file(2, { note_id: N1 }),
            file(3, { note_id: N2 }),
            file(4, { note_id: N3 }),
            file(5, { note_id: GONE }),
            file(6, { member_id: AHMED, note_id: N2 }),
          ],
          notes: [
            { id: N1, title: "Quiet", access: base },
            { id: N2, title: "Team", access: linked },
            { id: N3, title: "No audience" },
          ],
        }),
      ),
    );
    expect(data.files.map((f) => f.sharing)).toEqual([
      "private",
      "private",
      "through-note",
      "unknown",
      "unknown",
      "shared-with-me",
    ]);
    expect(data.files[2]!.note?.access).toEqual(linked);
    expect(data.files[5]!.note?.access).toBeUndefined();
  });
});

describe("loadGallery: thumbnails", () => {
  it("signs, in one call, the paths of images up to the cap for 600 seconds in the files bucket", async () => {
    const big = image(3, { size_bytes: THUMB_MAX + 1 });
    const edge = image(4, { size_bytes: THUMB_MAX });
    const t = stub(
      world({
        files: [
          image(1),
          deck(2),
          big,
          edge,
          image(5, { mime: "text/html", kind: "other" }),
          image(6, { size_bytes: null }),
        ],
      }),
    );
    const data = await loaded(t);
    expect(t.createSignedUrls).toHaveBeenCalledTimes(1);
    expect(t.createSignedUrls).toHaveBeenCalledWith(
      [
        image(1).storage_path,
        deck(2).storage_path,
        big.storage_path,
        edge.storage_path,
      ],
      600,
    );
    expect(t.buckets).toEqual(["files"]);
    expect(data.files.map((f) => f.thumb)).toEqual([
      `https://signed/${image(1).storage_path}`,
      null,
      null,
      `https://signed/${edge.storage_path}`,
      null,
      null,
    ]);
  });

  it("makes no storage call when originals exceed the preview limits", async () => {
    const t = stub(
      world({
        files: [
          deck(1, { size_bytes: 9 * 1024 * 1024 }),
          file(2, { size_bytes: 13 * 1024 * 1024 }),
        ],
      }),
    );
    await loaded(t);
    expect(t.createSignedUrls).not.toHaveBeenCalled();
  });

  it("matches links to files by path, not by position, and drops an entry with an error", async () => {
    const t = stub(world({ files: [image(1), image(2), image(3)] }), {
      sign: (paths) => ({
        data: [
          { path: paths[2], signedUrl: "https://signed/three", error: null },
          { path: paths[1], signedUrl: "https://signed/two", error: "denied" },
          { path: paths[0], signedUrl: "https://signed/one", error: null },
          { path: null, signedUrl: "https://signed/none", error: null },
        ],
        error: null,
      }),
    });
    const data = await loaded(t);
    expect(data.files.map((f) => f.thumb)).toEqual([
      "https://signed/one",
      null,
      "https://signed/three",
    ]);
  });

  it("still loads, without thumbnails, when signing fails or throws", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = stub(world({ files: [image(1)] }), {
      sign: () => ({
        data: null,
        error: { message: "storage down", statusCode: "500" },
      }),
    });
    expect((await loaded(failed)).files[0]!.thumb).toBeNull();
    const threw = stub(world({ files: [image(1)] }), {
      sign: () => {
        throw new Error("network");
      },
    });
    expect((await loaded(threw)).files[0]!.thumb).toBeNull();
    expect(JSON.stringify(log.mock.calls)).not.toContain("outputs/img");
  });
});

describe("loadPage", () => {
  const cursor = { at: "2026-11-20T10:00:00.000100+00:00", id: fid(9) };

  it("adds the keyset filter after the cursor and returns the page", async () => {
    const t = stub(world({ files: [image(10), file(11, { note_id: N2 })] }));
    const page = await loadPage(t.db, NO_FILTER, cursor);
    const [q] = table(t, "files");
    expect(args(q!, "or")).toEqual([
      `dated_at.lt.${cursor.at},and(dated_at.eq.${cursor.at},id.lt.${cursor.id})`,
    ]);
    expect(op(q!, "eq").map(([, a]) => a)).toEqual([["hive_id", HIVE]]);
    expect(args(q!, "limit")).toEqual([201]);
    expect(page!.files.map((f) => f.id)).toEqual([fid(10), fid(11)]);
    expect(page!.files[0]!.thumb).toBe(
      `https://signed/${image(10).storage_path}`,
    );
    expect(page!.next).toBeNull();
    expect(table(t, "notes")).toHaveLength(1);
  });

  it("points next at the 200th file when more remain", async () => {
    const all = Array.from({ length: 201 }, (_, i) => file(i + 10));
    const page = await loadPage(
      stub(world({ files: all })).db,
      NO_FILTER,
      cursor,
    );
    expect(page!.files).toHaveLength(200);
    expect(page!.next).toEqual({
      at: all[199]!.dated_at,
      id: all[199]!.id,
    });
  });

  it("answers null on any failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const fail of [
      "own",
      "members",
      "files",
      "notes",
      "gallery_folder_files",
    ])
      expect(
        await loadPage(
          stub(world({ fail, files: [file(1, { note_id: N1 })] })).db,
          NO_FILTER,
          cursor,
        ),
      ).toBeNull();
    expect(
      await loadPage(stub(world({ own: [] })).db, NO_FILTER, cursor),
    ).toBeNull();
    expect(
      await loadPage(stub(world(), { user: null }).db, NO_FILTER, cursor),
    ).toBeNull();
  });
});

describe("loadGallery: sessions, references and folders", () => {
  it("reads files, folders and memberships in the second wave and never sends storage_path", async () => {
    const t = stub(
      world({
        files: [file(1, { session_id: S1 })],
        sessions: [session(S1, { note_id: N2 })],
        folders: [{ id: F1, name: "Acme", parent_id: null }],
        memberships: [{ folder_id: F1, file_id: fid(1) }],
      }),
    );
    const data = await loaded(t);
    expect(JSON.stringify(data)).not.toContain("storage_path");
    expect(JSON.stringify(data)).not.toContain("client_key");
    expect(data.files[0]!.folders).toEqual([F1]);
    expect(data.files[0]!.session_id).toBe(S1);
    expect(data.sessions.map((s) => s.id)).toEqual([S1]);
    expect(data.folders).toEqual([{ id: F1, name: "Acme", parent_id: null }]);
    expect(data.memberships).toEqual([{ folder_id: F1, file_id: fid(1) }]);
    expect(t.waves()).toEqual([
      ["own"],
      [
        "files",
        "gallery_folder_files",
        "gallery_folders",
        "members",
        "rpc:gallery_facets",
        "rpc:gallery_vault_folders",
      ],
      ["file_references", "sessions", "storage"],
      ["notes"],
    ]);
  });

  it("hands over memberships of files beyond the first page too", async () => {
    const t = stub(
      world({
        files: [file(1)],
        folders: [{ id: F1, name: "Acme", parent_id: null }],
        memberships: [
          { folder_id: F1, file_id: fid(1) },
          { folder_id: F1, file_id: fid(9) },
        ],
      }),
    );
    const data = await loaded(t);
    expect(data.files.map((f) => f.id)).toEqual([fid(1)]);
    expect(data.memberships).toEqual([
      { folder_id: F1, file_id: fid(1) },
      { folder_id: F1, file_id: fid(9) },
    ]);
  });

  it("reads only the caller's own folders in this hive, and memberships at most 5000", async () => {
    const t = stub(world({ files: [file(1)] }));
    await loaded(t);
    const [f] = table(t, "gallery_folders");
    expect(args(f!, "select")).toEqual(["id,name,parent_id"]);
    expect(args(f!, "eq")).toEqual(["member_id", ME]);
    expect(args(f!, "limit")).toBeDefined();
    const [m] = table(t, "gallery_folder_files");
    expect(args(m!, "select")).toEqual(["folder_id,file_id"]);
    expect(args(m!, "limit")).toEqual([5000]);
  });

  it("reads the shown files' home notes, references and sessions in one wave, never the session key", async () => {
    const t = stub(
      world({
        files: [file(1, { note_id: N1, session_id: S1 }), file(2)],
        sessions: [session(S1, { note_id: N1 })],
        notes: [
          {
            id: N1,
            title: "Acme",
            member_id: ME,
            access: {
              scope: "group",
              stamp: "e".repeat(32),
              held: false,
              readers: [],
              rule: null,
            },
          },
        ],
      }),
    );
    const data = await loaded(t);
    const [r] = table(t, "file_references");
    expect(args(r!, "select")).toEqual(["file_id, notes(id,title)"]);
    expect(args(r!, "in")).toEqual(["file_id", [fid(1), fid(2)]]);
    const [s] = table(t, "sessions");
    expect(args(s!, "select")).toEqual([
      "id,title,agent_name,started_at,ended_at,note_id,member_id",
    ]);
    expect(args(s!, "in")).toEqual(["id", [S1]]);
    // The session's note was read with the files': no fourth wave.
    expect(table(t, "notes")).toHaveLength(1);
    expect(data.sessions).toEqual([
      {
        id: S1,
        title: "Proposal work",
        agent: "Claude",
        started_at: "2026-11-20T09:00:00+00:00",
        ended_at: "2026-11-20T09:30:00+00:00",
        note: { id: N1, title: "Acme" },
        mine: true,
      },
    ]);
  });

  it("calls a session that is still open 'Open session' and knows whose it is", async () => {
    const data = await loaded(
      stub(
        world({
          files: [file(1, { session_id: S1 }), file(2, { session_id: S2 })],
          sessions: [
            session(S1, { title: null, ended_at: null }),
            session(S2, { member_id: AHMED }),
          ],
        }),
      ),
    );
    expect(data.sessions.map((s) => [s.title, s.ended_at, s.mine])).toEqual([
      ["Open session", null, true],
      ["Proposal work", "2026-11-20T09:30:00+00:00", false],
    ]);
  });

  it("asks for each session once, in requests of at most 50 ids", async () => {
    const sid = (n: number) =>
      `00000000-0000-4000-8000-0000000${String(20000 + n)}`;
    const files = Array.from({ length: 120 }, (_, i) =>
      file(i + 1, { session_id: sid(Math.floor(i / 2)) }),
    );
    const t = stub(world({ files }));
    await loaded(t);
    const asked = table(t, "sessions").map(
      (q) => (args(q, "in") as [string, string[]])[1],
    );
    expect(asked.map((ids) => ids.length)).toEqual([50, 10]);
    const refs = table(t, "file_references").map(
      (q) => (args(q, "in") as [string, string[]])[1].length,
    );
    expect(refs).toEqual([50, 50, 20]);
  });

  it("carries the references the caller may read, leaving out a note that came back empty", async () => {
    const data = await loaded(
      stub(
        world({
          files: [file(1), file(2)],
          refs: [
            { file_id: fid(1), notes: { id: N2, title: "Pricing" } },
            { file_id: fid(1), notes: { id: N1, title: "Acme" } },
            { file_id: fid(1), notes: null },
            { file_id: fid(2), notes: { id: N3, title: "Kickoff" } },
          ],
        }),
      ),
    );
    expect(data.files.map((f) => f.refs)).toEqual([
      [
        { id: N1, title: "Acme" },
        { id: N2, title: "Pricing" },
      ],
      [{ id: N3, title: "Kickoff" }],
    ]);
  });

  it("puts a file in every folder of the caller's that holds it", async () => {
    const data = await loaded(
      stub(
        world({
          files: [file(1), file(2)],
          folders: [
            { id: F1, name: "Acme", parent_id: null },
            { id: F2, name: "Pricing", parent_id: F1 },
          ],
          memberships: [
            { folder_id: F1, file_id: fid(1) },
            { folder_id: F2, file_id: fid(1) },
            { folder_id: F2, file_id: GONE },
          ],
        }),
      ),
    );
    expect(data.files.map((f) => f.folders)).toEqual([[F1, F2], []]);
    expect(data.folders).toEqual([
      { id: F1, name: "Acme", parent_id: null },
      { id: F2, name: "Pricing", parent_id: F1 },
    ]);
  });

  it("keeps the old PDF and image thumbnail caps while signing samples in one call", async () => {
    const MB = 1024 * 1024;
    const smallPdf = file(1, { size_bytes: MB });
    const bigPdf = file(2, { size_bytes: 6 * MB });
    const smallPng = image(3, { size_bytes: MB });
    const bigPng = image(4, { size_bytes: 3 * MB });
    const csv = file(5, {
      name: "rows.csv",
      mime: "text/csv",
      kind: "csv",
      size_bytes: 1024,
      storage_path: `${ME}/${W1}/outputs/data/rows.csv`,
    });
    const edgePdf = file(6, { size_bytes: PDF_THUMB_MAX });
    const t = stub(
      world({ files: [smallPdf, bigPdf, smallPng, bigPng, csv, edgePdf] }),
    );
    const data = await loaded(t);
    expect(t.createSignedUrls).toHaveBeenCalledTimes(1);
    expect(t.createSignedUrls.mock.calls[0]![0]).toEqual([
      smallPdf.storage_path,
      bigPdf.storage_path,
      smallPng.storage_path,
      bigPng.storage_path,
      csv.storage_path,
      edgePdf.storage_path,
    ]);
    expect(data.files.map((f) => f.thumb !== null)).toEqual([
      true,
      false,
      true,
      false,
      false,
      true,
    ]);
  });

  it("an unreadable session note leaves the session without a note, not an error", async () => {
    const t = stub(
      world({
        files: [file(1, { session_id: S1 })],
        sessions: [session(S1, { note_id: N2 })],
        notes: [],
      }),
    );
    const data = await loaded(t);
    expect(data.sessions[0]!.note).toBeNull();
    // Read in its own, fourth wave, only for the note not read with the files'.
    const reads = table(t, "notes");
    expect(reads).toHaveLength(1);
    expect(args(reads[0]!, "in")).toEqual(["id", [N2]]);
  });

  it("a session note read in the fourth wave gives the session its title", async () => {
    const t = stub((c) =>
      c.table === "notes" &&
      (args(c, "in") as [string, string[]])[1].includes(N2)
        ? ok([
            {
              id: N2,
              title: "Session log",
              member_id: ME,
              effective: "private",
            },
          ])
        : world({
            files: [file(1, { session_id: S1, note_id: N1 })],
            sessions: [session(S1, { note_id: N2 })],
            notes: [
              { id: N1, title: "Home", member_id: ME, effective: "private" },
            ],
          })(c),
    );
    const data = await loaded(t);
    expect(data.sessions[0]!.note).toEqual({ id: N2, title: "Session log" });
    expect(data.files[0]!.note).toEqual({ id: N1, title: "Home" });
    expect(table(t, "notes").map((q) => args(q, "in"))).toEqual([
      ["id", [N1]],
      ["id", [N2]],
    ]);
  });

  it("a failed folders query fails the page; a failed references query costs only the references", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const fail of ["gallery_folders", "gallery_folder_files"]) {
      const t = stub(world({ fail, files: [file(1)] }));
      expect(await loadGallery(t.db)).toEqual({ state: "error" });
    }
    const t = stub(
      world({
        fail: "file_references",
        files: [file(1, { note_id: N1 })],
        notes: [
          {
            id: N1,
            title: "Acme",
            member_id: ME,
            access: {
              scope: "group",
              stamp: "e".repeat(32),
              held: false,
              readers: [],
              rule: null,
            },
          },
        ],
      }),
    );
    const data = await loaded(t);
    expect(data.files[0]).toMatchObject({
      refs: [],
      note: { id: N1, title: "Acme" },
      sharing: "through-note",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("Secret name");
  });

  it("a failed sessions query costs only the sessions", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const data = await loaded(
      stub(world({ fail: "sessions", files: [file(1, { session_id: S1 })] })),
    );
    expect(data.sessions).toEqual([]);
    expect(data.files[0]!.session_id).toBe(S1);
  });
});

describe("loadPage: server filters", () => {
  it("loadPage applies every server filter on indexed columns", async () => {
    const t = stub(world({ files: [] }));
    await loadPage(
      t.db,
      {
        kinds: ["pdf", "slides"],
        session: S1,
        owner: AHMED,
        agent: null,
        folder: null,
        vault: null,
        from: "2026-11-01T00:00:00.000Z",
        to: "2026-11-02T00:00:00.000Z",
      },
      null,
    );
    const [q] = table(t, "files");
    const ops = q!.ops.map(([m, a]) => [m, ...a]);
    expect(ops).toContainEqual(["in", "kind", ["pdf", "slides"]]);
    expect(ops).toContainEqual(["eq", "session_id", S1]);
    expect(ops).toContainEqual(["eq", "member_id", AHMED]);
    expect(ops).toContainEqual(["gte", "dated_at", "2026-11-01T00:00:00.000Z"]);
    expect(ops).toContainEqual(["lt", "dated_at", "2026-11-02T00:00:00.000Z"]);
    expect(ops).toContainEqual(["eq", "hive_id", HIVE]);
    expect(args(q!, "limit")).toEqual([201]);
    expect(op(q!, "or")).toHaveLength(0);
    // No embedded filter without an agent or a folder.
    expect(args(q!, "select")).toEqual([FILE_COLUMNS]);
  });

  it("filters by agent through the file's session, in the same one request", async () => {
    const t = stub(
      world({
        files: [
          file(1, { session_id: S1, sessions: { agent_name: "Claude" } }),
        ],
        sessions: [session(S1)],
      }),
    );
    const page = await loadPage(
      t.db,
      { ...NO_FILTER, agent: "Claude (work), v2" },
      null,
    );
    const reads = table(t, "files");
    expect(reads).toHaveLength(1);
    expect(args(reads[0]!, "select")).toEqual([
      `${FILE_COLUMNS},sessions!inner(agent_name)`,
    ]);
    // A parameter, never written into a filter string.
    expect(reads[0]!.ops.map(([m, a]) => [m, ...a])).toContainEqual([
      "eq",
      "sessions.agent_name",
      "Claude (work), v2",
    ]);
    expect(op(reads[0]!, "or")).toHaveLength(0);
    expect(page!.files.map((f) => f.id)).toEqual([fid(1)]);
    // The embedded session goes nowhere: the file is built from named values only.
    expect(Object.keys(page!.files[0]!)).not.toContain("sessions");
  });

  it("filters by folder through the caller's memberships, however many files it holds", async () => {
    const rowsIn = Array.from({ length: 201 }, (_, i) =>
      file(i + 1, { gallery_folder_files: [{ folder_id: F2 }] }),
    );
    const t = stub(world({ files: rowsIn }));
    const cursor = {
      at: "2026-11-21T00:00:00.000000+00:00",
      id: fid(999),
    };
    const page = await loadPage(t.db, { ...NO_FILTER, folder: F2 }, cursor);
    const reads = table(t, "files");
    expect(reads).toHaveLength(1);
    expect(args(reads[0]!, "select")).toEqual([
      `${FILE_COLUMNS},gallery_folder_files!inner(folder_id)`,
    ]);
    expect(reads[0]!.ops.map(([m, a]) => [m, ...a])).toContainEqual([
      "eq",
      "gallery_folder_files.folder_id",
      F2,
    ]);
    expect(op(reads[0]!, "in")).toHaveLength(0);
    expect(op(reads[0]!, "or")).toHaveLength(1);
    expect(page!.files).toHaveLength(200);
    expect(page!.next).toEqual({
      at: file(200).dated_at,
      id: fid(200),
    });
    // Each file is in the folder, even with its membership beyond the 5000 read.
    expect(page!.files.every((f) => f.folders.includes(F2))).toBe(true);
    expect(Object.keys(page!.files[0]!)).not.toContain("gallery_folder_files");
  });

  it("combines agent and folder, and a failed filtered read fails the page", async () => {
    const t = stub(world({ files: [] }));
    await loadPage(t.db, { ...NO_FILTER, agent: "Claude", folder: F1 }, null);
    const [q] = table(t, "files");
    expect(args(q!, "select")).toEqual([
      `${FILE_COLUMNS},sessions!inner(agent_name),gallery_folder_files!inner(folder_id)`,
    ]);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = stub(world({ fail: "files" }));
    expect(
      await loadPage(failing.db, { ...NO_FILTER, folder: F1 }, null),
    ).toBeNull();
  });

  it("adds nothing for an empty filter, and the keyset with a cursor", async () => {
    const t = stub(world({ files: [] }));
    const cursor = {
      at: "2026-11-20T10:00:00.000100+00:00",
      id: fid(9),
    };
    await loadPage(t.db, { ...NO_FILTER, kinds: ["csv"] }, cursor);
    const [q] = table(t, "files");
    expect(op(q!, "in").map(([, a]) => a)).toEqual([["kind", ["csv"]]]);
    expect(op(q!, "eq").map(([, a]) => a)).toEqual([["hive_id", HIVE]]);
    expect(op(q!, "gte")).toHaveLength(0);
    expect(op(q!, "lt")).toHaveLength(0);
    expect(args(q!, "or")).toEqual([
      `dated_at.lt.${cursor.at},and(dated_at.eq.${cursor.at},id.lt.${cursor.id})`,
    ]);
  });

  it("returns files, their sessions and next, and reads no folders", async () => {
    const t = stub(
      world({
        files: [file(1, { session_id: S1 })],
        sessions: [session(S1)],
        memberships: [{ folder_id: F1, file_id: fid(1) }],
      }),
    );
    const page = await loadPage(t.db, NO_FILTER, null);
    expect(Object.keys(page!).sort()).toEqual(["files", "next", "sessions"]);
    expect(page!.sessions.map((s) => s.id)).toEqual([S1]);
    expect(page!.files[0]!.folders).toEqual([F1]);
    expect(table(t, "gallery_folders")).toHaveLength(0);
  });
});

describe("loadGallery: vault files and preview copies", () => {
  it("dates a file by dated_at and says which vault folder it sits in, never its path", async () => {
    const data = await loaded(
      stub(
        world({
          files: [
            file(1, {
              source_path: "outputs/decks/Aldar/pitch.html",
              dated_at: "2024-05-01T10:00:00+00:00",
              name: "pitch.html",
              mime: "text/html",
              kind: "web",
            }),
            file(2, { source_path: "top.pdf" }),
            file(3),
          ],
        }),
      ),
    );
    expect(data.files.map((f) => [f.kind, f.date, f.vaultDir])).toEqual([
      ["web", "2024-05-01T10:00:00+00:00", "outputs/decks/Aldar"],
      ["pdf", file(2).dated_at, ""],
      ["pdf", file(3).dated_at, null],
    ]);
    // The folder goes to the browser; the file's full vault path and the column do not.
    expect(JSON.stringify(data)).not.toContain(
      "outputs/decks/Aldar/pitch.html",
    );
    expect(JSON.stringify(data)).not.toContain("source_path");
  });

  it("reads the stored kinds web, video and audio", async () => {
    const data = await loaded(
      stub(
        world({
          files: [
            file(1, { kind: "web" }),
            file(2, { kind: "video" }),
            file(3, { kind: "audio" }),
          ],
        }),
      ),
    );
    expect(data.files.map((f) => f.kind)).toEqual(["web", "video", "audio"]);
  });

  it("signs an Office file's PDF copy as its thumbnail and says it has one, never the copy's path", async () => {
    const copy = `${ME}/${W1}/.previews/${fid(1)}.pdf`;
    const page = `${ME}/${W1}/.previews/${fid(2)}.html`;
    const t = stub(
      world({
        files: [
          deck(1, { size_bytes: 80 * 1024 * 1024, preview_path: copy }),
          file(2, {
            name: "d.html",
            mime: "text/html",
            kind: "web",
            preview_path: page,
          }),
          deck(3),
        ],
      }),
    );
    const data = await loaded(t);
    expect(data.files.map((f) => f.preview)).toEqual(["pdf", "html", null]);
    expect(data.files[0]!.thumb).toBe(`https://signed/${copy}`);
    expect(data.files[1]!.thumb).toBeNull();
    expect(data.files[2]!.thumb).toBeNull();
    expect(t.createSignedUrls.mock.calls[0]![0]).toEqual([
      copy,
      file(2).storage_path,
      deck(3).storage_path,
    ]);
    // Only the signed link carries the copy's key, as a thumbnail link carries a file's today.
    for (const f of data.files)
      expect(Object.keys(f)).not.toContain("preview_path");
  });
});

describe("loadGallery: the Vault tree and the vault folder filter", () => {
  it("asks for the folder counts once, in the second wave, and hands them over", async () => {
    const t = stub(world({ files: [file(1)] }), {
      rpc: () =>
        ok([
          { folder: "outputs", n: 3 },
          { folder: "outputs/decks", n: "2" },
          { folder: "", n: 1 },
        ]),
    });
    const data = await loaded(t);
    expect(t.rpc).toHaveBeenCalledTimes(2);
    expect(t.rpc).toHaveBeenCalledWith("gallery_vault_folders", {
      p_hive: HIVE,
    });
    expect(data.vaultFolders).toEqual([
      { folder: "outputs", n: 3 },
      { folder: "outputs/decks", n: 2 },
    ]);
    expect(data.vaultCapped).toBe(false);
  });

  it("says the tree is capped when the database answered its 1,000 folders, empty ones counted", async () => {
    const answer = (count: number) => [
      { folder: "", n: 1 },
      ...Array.from({ length: count - 1 }, (_, i) => ({
        folder: `f${i}`,
        n: 1,
      })),
    ];
    const full = await loaded(
      stub(world({ files: [file(1)] }), { rpc: () => ok(answer(1000)) }),
    );
    expect(full.vaultFolders).toHaveLength(999);
    expect(full.vaultCapped).toBe(true);
    const short = await loaded(
      stub(world({ files: [file(1)] }), { rpc: () => ok(answer(999)) }),
    );
    expect(short.vaultCapped).toBe(false);
  });

  it("a failed count costs the tree, not the page", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = stub(world({ files: [file(1)] }), {
      rpc: () => ({
        data: null,
        error: { message: "boom", code: "XX000", details: "Secret" } as never,
      }),
    });
    const data = await loaded(t);
    expect(data.files).toHaveLength(1);
    expect(data.vaultFolders).toEqual([]);
    expect(data.vaultCapped).toBe(false);
    expect(JSON.stringify(log.mock.calls)).not.toContain("Secret");
  });

  it("loadPage asks no counts and filters a vault folder by its escaped source_path prefix", async () => {
    const t = stub(world({ files: [file(1)] }));
    await loadPage(t.db, { ...NO_FILTER, vault: "sources/e&/a_b%c\\d" }, null);
    const [q] = table(t, "files");
    expect(op(q!, "like").map(([, a]) => a)).toEqual([
      ["source_path", "sources/e&/a\\_b\\%c\\\\d/%"],
    ]);
    expect(op(q!, "eq").map(([, a]) => a)).toEqual([["hive_id", HIVE]]);
    expect(t.rpc).not.toHaveBeenCalled();
  });

  it("sends only the folder part of source_path, never the file's own name in it", async () => {
    const t = stub(
      world({
        files: [
          file(1, {
            source_path: "outputs/decks/secret-name.html",
            vault_path: "x/y.html",
          }),
        ],
      }),
    );
    const data = await loaded(t);
    expect(data.files[0]!.vaultDir).toBe("outputs/decks");
    const json = JSON.stringify(data);
    expect(json).not.toContain("secret-name");
    expect(json).not.toContain("x/y.html");
  });
});

describe("Gallery library query", () => {
  it("reads text coverage and library values on first paint, with no extracted body", async () => {
    const t = stub(
      world({
        files: [
          file(1, { gallery_text: { status: "ready" }, index_version: N1 }),
          file(2, { member_id: AHMED, gallery_text: null, index_version: N2 }),
        ],
      }),
      {
        rpc: (name) =>
          ok(
            name === "gallery_facets"
              ? { extensions: ["docx", "pdf"], agents: ["Browser upload"] }
              : [],
          ),
      },
    );
    const data = await loaded(t);
    expect(data.extensions).toEqual(["docx", "pdf"]);
    expect(data.agents).toEqual(["Browser upload"]);
    expect(data.files[0]).toMatchObject({
      indexVersion: N1,
      textStatus: "ready",
    });
    expect(data.files[1]!.textStatus).toBeNull();
    expect(data.files[1]!.indexVersion).toBeUndefined();
    expect(data.files[0]!.excerpt).toBeUndefined();
  });
  it("binds all search and keyset inputs to one server read across the whole library", async () => {
    const all = Array.from({ length: 201 }, (_, i) =>
      file(i + 1, {
        sort_key: "(same),.pdf",
        excerpt: "A match",
        text_status: "partial",
        body: "must not be sent",
      }),
    );
    const t = stub(world(), { rpc: () => ok(all) });
    const filter = {
      ...NO_FILTER,
      scope: "mine" as const,
      sort: "name" as const,
      q: "match",
      searchIn: "content" as const,
      extensions: ["pdf", "docx"],
      folder: F1,
    };
    const page = await loadPage(t.db, filter, null);
    expect(page!.files).toHaveLength(200);
    expect(page!.files[0]).toMatchObject({
      excerpt: "A match",
      textStatus: "partial",
      folders: [F1],
    });
    expect(JSON.stringify(page)).not.toContain("must not be sent");
    expect(page!.next).toEqual({
      at: all[199]!.dated_at,
      id: fid(200),
      key: "(same),.pdf",
    });
    await loadPage(t.db, filter, page!.next);
    expect(table(t, "files")).toHaveLength(0);
    expect(t.rpcCalls).toEqual(
      [null, page!.next].map((p_after) => ({
        name: "gallery_search",
        params: { p_hive: HIVE, p_filter: filter, p_after },
      })),
    );
  });
  it("signs bounded lazy previews and range-capable media together", async () => {
    const mb = 1024 * 1024;
    const sources: [string, string, number, boolean][] = [
      ["image", "photo.png", 10, true],
      ["image", "huge.png", 10.1, false],
      ["pdf", "sheet.pdf", 12, true],
      ["pdf", "huge.pdf", 12.1, false],
      ["web", "page.html", 2, true],
      ["other", "upload.htm", 1, true],
      ["text", "readme.md", 2.1, false],
      ["csv", "data.csv", 2, true],
      ["other", "data.json", 1, true],
      ["other", "archive.zip", 8, true],
      ["other", "table.ods", 8, true],
      ["other", "brief.odt", 8, true],
      ["other", "slides.odp", 8.1, false],
      ["other", "notes.rtf", 1, true],
      ["other", "huge.zip", 8.1, false],
      ["doc", "file.docx", 8, true],
      ["slides", "deck.pptx", 8.1, false],
      ["audio", "talk.mp3", 100, true],
      ["video", "video.mp4", 100, true],
      ["other", "run.exe", 1, false],
    ];
    const files = sources.map(([kind, name, size], i) =>
      file(i, { kind, name, size_bytes: Math.floor(size * mb) }),
    );
    const t = stub(world({ files }));
    const data = await loaded(t);
    expect(data.files.map((f) => !!f.sampleUrl)).toEqual(
      sources.map((x) => x[3]),
    );
    expect(t.createSignedUrls).toHaveBeenCalledTimes(1);
    expect(t.createSignedUrls).toHaveBeenCalledWith(
      files.filter((_, i) => sources[i]![3]).map((r) => r.storage_path),
      600,
    );
  });
  it("pages only the owner's missing entries, using the id cursor and a 20-file batch", async () => {
    const files = Array.from({ length: 21 }, (_, i) => file(i + 1));
    const t = stub(world({ files }));
    const page = await loadIndexPage(t.db, HIVE, ME, fid(0));
    expect(page!.files).toHaveLength(20);
    expect(page!.files[0]).toMatchObject({ mine: true, indexVersion: fid(1) });
    expect(page!.next).toEqual(fid(20));
    const [q] = table(t, "files");
    expect(op(q!, "eq").map((x) => x[1])).toEqual([
      ["hive_id", HIVE],
      ["member_id", ME],
    ]);
    expect(args(q!, "is")).toEqual(["gallery_text", null]);
    expect(args(q!, "gt")).toEqual(["id", fid(0)]);
    expect(args(q!, "order")).toEqual(["id", { ascending: true }]);
    expect(args(q!, "limit")).toEqual([21]);
    expect(t.createSignedUrls.mock.calls[0]![0]).toHaveLength(20);

    // After indexing, the first twenty files no longer match the missing-text query.
    files.splice(0, 20);
    const rest = await loadIndexPage(t.db, HIVE, ME, page!.next);
    expect(args(table(t, "files")[1]!, "gt")).toEqual(["id", fid(20)]);
    expect(rest!.files.map((f) => f.id)).toEqual([fid(21)]);
    expect(rest!.next).toBeNull();
  });
});
