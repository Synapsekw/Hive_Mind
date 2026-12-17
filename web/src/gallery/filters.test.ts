import { describe, expect, it } from "vitest";
import {
  applyFilters,
  byVaultFolder,
  cleanVaultFolder,
  dateBounds,
  dateOf,
  DEFAULT_FILTERS,
  folderTree,
  fromQuery,
  groupBySession,
  inVault,
  needsServer,
  toQuery,
  toServerFilter,
  vaultOf,
  viewable,
} from "./filters";
import type { Filters, GalleryFile, GallerySession } from "./types";

const NOW = Date.UTC(2026, 10, 24, 12);
const day = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const f = (over: Partial<GalleryFile>): GalleryFile => ({
  id: over.name ?? "x",
  name: "x",
  kind: "pdf",
  size: 1,
  created_at: day(0),
  owner: "Dani",
  owner_id: "m1",
  mine: true,
  note: null,
  sharing: "private",
  thumb: null,
  session_id: null,
  fromVault: false,
  refs: [],
  folders: [],
  ...over,
});
const S = (
  id: string,
  start: number,
  agent = "Mac Claude",
): GallerySession => ({
  id,
  title: id,
  agent,
  started_at: day(start),
  ended_at: null,
  note: null,
  mine: true,
});
const sessions = new Map([
  ["s1", S("s1", 1)],
  ["s2", S("s2", 0, "ChatGPT")],
]);
const none = () => new Set<string>();
const with_ = (over: Partial<Filters>): Filters => ({
  ...DEFAULT_FILTERS,
  ...over,
});

describe("query round-trip", () => {
  it("writes only what differs from the default and reads it back", () => {
    const x = with_({
      view: "grid",
      kinds: ["pdf", "slides"],
      date: "month",
      session: "s1",
      q: "acme",
    });
    const q = toQuery(x);
    expect(q).toBe("kinds=pdf%2Cslides&date=month&session=s1&q=acme");
    expect(fromQuery(new URLSearchParams(q))).toEqual(x);
  });
  it("drops unknown values", () => {
    expect(
      fromQuery(
        new URLSearchParams("view=bad&kinds=pdf,evil&date=never&scope=x"),
      ),
    ).toEqual(with_({ kinds: ["pdf"] }));
  });
  it("keeps a range only with both ends as dates", () => {
    expect(
      fromQuery(
        new URLSearchParams("date=range&from=2026-11-01&to=2026-11-20"),
      ),
    ).toEqual(with_({ date: "range", from: "2026-11-01", to: "2026-11-20" }));
    expect(fromQuery(new URLSearchParams("date=range&from=nope")).date).toBe(
      "any",
    );
  });
});

describe("range validation", () => {
  it.each([
    "date=range&from=2026-13-45&to=2026-13-46",
    "date=range&from=2026-02-31&to=2026-03-01",
    "date=range&from=2026-11-20&to=2026-11-01",
  ])("falls back to any for %s", (q) => {
    const x = fromQuery(new URLSearchParams(q));
    expect(x).toEqual(DEFAULT_FILTERS);
    expect(() => toServerFilter(x, NOW)).not.toThrow();
  });
});

describe("dateBounds", () => {
  it("today is the current local day", () => {
    const b = dateBounds(with_({ date: "today" }), NOW)!;
    expect(new Date(b.from).toISOString()).toBe(
      new Date(2026, 10, 24).toISOString(),
    );
    expect(new Date(b.to).toISOString()).toBe(
      new Date(2026, 10, 25).toISOString(),
    );
  });
  it("week is seven days including today; any is null", () => {
    expect(
      new Date(dateBounds(with_({ date: "week" }), NOW)!.from).toISOString(),
    ).toBe(new Date(2026, 10, 18).toISOString());
    expect(dateBounds(DEFAULT_FILTERS, NOW)).toBeNull();
  });
});

describe("applyFilters", () => {
  const files = [
    f({ name: "a.pdf", kind: "pdf", session_id: "s1", created_at: day(1) }),
    f({
      name: "b.pptx",
      kind: "slides",
      session_id: "s2",
      mine: false,
      owner_id: "m2",
    }),
    f({ name: "c.png", kind: "image", created_at: day(40), folders: ["fold"] }),
  ];
  const names = (x: Filters) =>
    applyFilters(
      files,
      x,
      sessions,
      (id) => new Set(id === "fold" ? ["c.png"] : []),
      NOW,
    ).map((v) => v.name);
  it("finds canonically equivalent names and preserves their original spelling", () => {
    const originals = [
      f({ name: "Cafe\u0301.pdf" }),
      f({ name: "café.pdf" }),
      f({ name: "الملف.pdf" }),
      f({ name: "文档.pdf" }),
    ];
    const matching = (q: string) =>
      applyFilters(originals, with_({ q }), sessions, none, NOW);
    expect(matching("CAFÉ")).toEqual(originals.slice(0, 2));
    expect(matching("الملف")).toEqual([originals[2]]);
    expect(matching("文档")).toEqual([originals[3]]);
  });
  it("kinds are OR within, AND with the rest", () => {
    expect(names(with_({ kinds: ["pdf", "slides"] }))).toEqual([
      "a.pdf",
      "b.pptx",
    ]);
    expect(names(with_({ kinds: ["pdf", "slides"], scope: "mine" }))).toEqual([
      "a.pdf",
    ]);
  });
  it("filters by date, session, agent, owner, folder and name", () => {
    expect(names(with_({ date: "month" }))).toEqual(["a.pdf", "b.pptx"]);
    expect(names(with_({ session: "s2" }))).toEqual(["b.pptx"]);
    expect(names(with_({ agent: "Mac Claude" }))).toEqual(["a.pdf"]);
    expect(names(with_({ owner: "m2" }))).toEqual(["b.pptx"]);
    expect(names(with_({ folder: "fold" }))).toEqual(["c.png"]);
    expect(names(with_({ q: " B.PP " }))).toEqual(["b.pptx"]);
  });
});

describe("groupBySession", () => {
  it("orders groups newest session first, files without a session last", () => {
    const g = groupBySession(
      [
        f({ name: "a", session_id: "s1" }),
        f({ name: "b", session_id: "s2" }),
        f({ name: "c" }),
      ],
      sessions,
    );
    expect(
      g.map((x) => (x.session as GallerySession | null)?.id ?? null),
    ).toEqual(["s2", "s1", null]);
  });
});

describe("groupBySession with a vault", () => {
  it("heads the files a vault keeps and no session saved, before No session", () => {
    const g = groupBySession(
      [
        f({ name: "a", session_id: "s1" }),
        f({ name: "n" }),
        f({ name: "v", fromVault: true }),
        f({ name: "w", fromVault: true, session_id: "gone" }),
        f({ name: "k", fromVault: true, session_id: "s2" }),
      ],
      sessions,
    );
    expect(
      g.map((x) =>
        typeof x.session === "object" && x.session ? x.session.id : x.session,
      ),
    ).toEqual(["s2", "s1", "vault", null]);
    expect(g[2]!.files.map((x) => x.name)).toEqual(["v", "w"]);
    expect(g[3]!.files.map((x) => x.name)).toEqual(["n"]);
  });
});

describe("groupBySession with a colleague's synced file", () => {
  it("leaves it under No session", () => {
    const g = groupBySession(
      [f({ name: "t", mine: false, fromVault: true })],
      sessions,
    );
    expect(g.map((x) => x.session)).toEqual([null]);
  });
});

describe("needsServer", () => {
  it("keeps complete metadata filtering local and queries incomplete scopes", () => {
    expect(needsServer(with_({ kinds: ["pdf"] }), true)).toBe(false);
    expect(needsServer(with_({ kinds: ["pdf"] }), false)).toBe(true);
    expect(
      needsServer(with_({ q: "x", view: "grid", scope: "mine" }), false),
    ).toBe(true);
  });
});

describe("toServerFilter", () => {
  it("turns presets into instants and passes the agent and the folder", () => {
    const s = toServerFilter(
      with_({
        date: "today",
        kinds: ["pdf"],
        agent: "Mac Claude",
        folder: "fold",
      }),
      NOW,
    );
    expect(s).toEqual({
      kinds: ["pdf"],
      session: null,
      owner: null,
      agent: "Mac Claude",
      folder: "fold",
      vault: null,
      from: new Date(2026, 10, 24).toISOString(),
      to: new Date(2026, 10, 25).toISOString(),
    });
  });

  it("asks the server for every filter needsServer counts, the agent included", () => {
    const s = toServerFilter(with_({ agent: "Codex" }), NOW);
    expect(needsServer(with_({ agent: "Codex" }), false)).toBe(true);
    expect(s.agent).toBe("Codex");
    expect(toServerFilter(DEFAULT_FILTERS, NOW)).toEqual({
      kinds: [],
      session: null,
      owner: null,
      agent: null,
      folder: null,
      vault: null,
      from: null,
      to: null,
    });
  });
});

describe("folderTree", () => {
  it("nests one level, sorted by name", () => {
    const t = folderTree([
      { id: "2", name: "beta", parent_id: null },
      { id: "1", name: "Alpha", parent_id: null },
      { id: "3", name: "child", parent_id: "1" },
    ]);
    expect(
      t.map((x) => [x.folder.name, x.children.map((c) => c.name)]),
    ).toEqual([
      ["Alpha", ["child"]],
      ["beta", []],
    ]);
  });
});

describe("dates", () => {
  it("dateOf is the file's own date, else when it was saved", () => {
    expect(dateOf(f({ created_at: day(3) }))).toBe(day(3));
    expect(dateOf(f({ created_at: day(3), date: day(400) }))).toBe(day(400));
  });

  it("the date chips read the file's date, not its upload", () => {
    const old = f({ name: "old.pdf", created_at: day(0), date: day(90) });
    const fresh = f({ name: "fresh.pdf", created_at: day(0), date: day(1) });
    expect(
      applyFilters(
        [old, fresh],
        with_({ date: "week" }),
        sessions,
        none,
        NOW,
      ).map((x) => x.name),
    ).toEqual(["fresh.pdf"]);
  });
});

describe("viewable", () => {
  it("requests readable originals and skips unsupported or oversized files", () => {
    expect(viewable(f({ kind: "doc", name: "Report.docx" }))).toBe(true);
    expect(viewable(f({ kind: "sheet", name: "Rates.xlsx" }))).toBe(true);
    expect(viewable(f({ kind: "other", name: "Catalog.zip" }))).toBe(true);
    expect(
      viewable(
        f({ kind: "other", name: "Catalog.zip", size: 9 * 1024 * 1024 }),
      ),
    ).toBe(false);
    for (const kind of [
      "image",
      "text",
      "csv",
      "web",
      "video",
      "audio",
    ] as const)
      expect(viewable(f({ kind }))).toBe(true);
    for (const kind of ["slides", "doc", "sheet"] as const) {
      expect(viewable(f({ kind }))).toBe(false);
      expect(viewable(f({ kind, preview: "pdf" }))).toBe(true);
    }
    expect(viewable(f({ kind: "pdf", size: 26 * 1024 * 1024 }))).toBe(false);
    expect(viewable(f({ kind: "other" }))).toBe(false);
  });
});

describe("vault folders", () => {
  it("cleanVaultFolder takes a relative path without '.', '..', '*', backslash or empty parts", () => {
    expect(cleanVaultFolder("outputs/decks/Aldar")).toBe("outputs/decks/Aldar");
    expect(cleanVaultFolder("sources/e&")).toBe("sources/e&");
    for (const bad of [
      "",
      "/outputs",
      "outputs/",
      "a//b",
      "a/../b",
      "./a",
      "a/*",
      "a\\b",
      "x".repeat(1025),
      7,
      null,
    ])
      expect(cleanVaultFolder(bad)).toBeNull();
  });

  it("travels in the address as folder=vault:<path> and back", () => {
    const x = with_({ view: "grid", folder: "vault:outputs/decks" });
    const q = toQuery(x);
    expect(new URLSearchParams(q).get("folder")).toBe("vault:outputs/decks");
    expect(fromQuery(new URLSearchParams(q))).toEqual(x);
    expect(
      fromQuery(new URLSearchParams("folder=vault:../etc")).folder,
    ).toBeNull();
    expect(vaultOf("vault:outputs")).toBe("outputs");
    expect(vaultOf("fold")).toBeNull();
  });

  it("the default view comes from the page; only another view is written", () => {
    expect(fromQuery(new URLSearchParams(""), "grid").view).toBe("grid");
    expect(toQuery(with_({ view: "grid" }), "grid")).toBe("");
    expect(toQuery(with_({ view: "session" }), "grid")).toBe("view=session");
    expect(fromQuery(new URLSearchParams("view=session"), "grid").view).toBe(
      "session",
    );
  });

  it("narrows to the folder and everything below it, and asks the server by source path", () => {
    const files = [
      f({ name: "a", vaultDir: "outputs/decks" }),
      f({ name: "b", vaultDir: "outputs/decks/Aldar" }),
      f({ name: "c", vaultDir: "outputs/decks2" }),
      f({ name: "d", vaultDir: null }),
      f({ name: "e" }),
    ];
    expect(inVault(files[1]!, "outputs/decks")).toBe(true);
    expect(inVault(files[2]!, "outputs/decks")).toBe(false);
    const x = with_({ folder: "vault:outputs/decks" });
    expect(
      applyFilters(files, x, sessions, none, NOW).map((y) => y.name),
    ).toEqual(["a", "b"]);
    expect(needsServer(x, false)).toBe(true);
    expect(toServerFilter(x, NOW)).toMatchObject({
      folder: null,
      vault: "outputs/decks",
    });
    expect(toServerFilter(with_({ folder: "fold" }), NOW)).toMatchObject({
      folder: "fold",
      vault: null,
    });
  });

  it("byVaultFolder: outputs, then sources, then the rest by name, then the vault's top, then the others", () => {
    const files = [
      f({ name: "1", vaultDir: null }),
      f({ name: "2", vaultDir: "admin" }),
      f({ name: "3", vaultDir: "sources/zain" }),
      f({ name: "4", vaultDir: "" }),
      f({ name: "5", vaultDir: "outputs/decks" }),
      f({ name: "6", vaultDir: "Archive" }),
      f({ name: "7", vaultDir: "outputs" }),
    ];
    expect(
      byVaultFolder(files).map((s) => [s.folder, s.files.map((x) => x.name)]),
    ).toEqual([
      ["outputs", ["5", "7"]],
      ["sources", ["3"]],
      ["admin", ["2"]],
      ["Archive", ["6"]],
      ["", ["4"]],
      [null, ["1"]],
    ]);
  });
});

describe("combined library search", () => {
  it("opens in Grid and round trips layout, scope, extensions, date and order", () => {
    expect(fromQuery(new URLSearchParams()).view).toBe("grid");
    const state = with_({
      view: "focus",
      q: "harbor",
      sort: "folder",
      searchIn: "content",
      extensions: ["pdf", "docx"],
      date: "month",
      scope: "mine",
    });
    expect(fromQuery(new URLSearchParams(toQuery(state)))).toEqual(state);
    expect(toServerFilter(state, NOW)).toMatchObject({
      q: "harbor",
      scope: "mine",
      sort: "folder",
      extensions: ["pdf", "docx"],
      searchIn: "content",
    });
    expect(
      fromQuery(new URLSearchParams("ext=PDF,pdf,../,xlsx&sort=bad&in=b"))
        .extensions,
    ).toEqual(["pdf", "xlsx"]);
  });
  it("queries indexed words even with all metadata loaded", () => {
    expect(needsServer(with_({ q: "harbor" }), true)).toBe(true);
    expect(needsServer(with_({ q: "harbor", searchIn: "name" }), true)).toBe(
      false,
    );
    const fields: Partial<Filters>[] = [
      { q: "test" },
      { scope: "shared" },
      { extensions: ["docx"] },
      { sort: "oldest" },
    ];
    for (const x of fields) expect(needsServer(with_(x), false)).toBe(true);
  });
  it("uses local midnight across a daylight saving change", () => {
    expect(
      dateBounds(
        with_({ date: "range", from: "2026-03-08", to: "2026-03-08" }),
        NOW,
      ),
    ).toEqual({ from: +new Date(2026, 2, 8), to: +new Date(2026, 2, 9) });
  });
  it("intersects extension alternatives with author, file date and text scope", () => {
    const items = [
      f({ name: "Dock.PDF", excerpt: "safe harbor" }),
      f({ name: "Notes.docx", excerpt: "harbor" }),
      f({ name: "harbor.txt" }),
      f({ name: "old.docx", excerpt: "harbor", date: day(60) }),
    ];
    const results = (over: Partial<Filters>) =>
      applyFilters(
        items,
        with_({ date: "week", extensions: ["pdf", "docx"], ...over }),
        sessions,
        none,
        NOW,
      );
    expect(results({ q: "harbor", searchIn: "content" })).toEqual(
      items.slice(0, 2),
    );
    expect(results({ q: "harbor", searchIn: "name" })).toEqual([]);
    expect(results({ q: "Dani" })).toEqual(items.slice(0, 2));
  });
});
