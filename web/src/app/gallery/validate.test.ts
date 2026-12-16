import { describe, expect, it } from "vitest";
import {
  cleanCursor,
  cleanName,
  cleanQuery,
  cleanServerFilter,
  cleanUploadRequest,
  isUuid,
} from "./validate";

const ID = "00000000-0000-4000-8000-000000030001";

describe("isUuid", () => {
  it("is the vault's check", () => {
    expect(isUuid(ID)).toBe(true);
    expect(isUuid("1 or 1=1")).toBe(false);
  });
});

describe("cleanCursor", () => {
  it("accepts a timestamp and a uuid, and returns a fresh object with only those keys", () => {
    const raw = {
      at: "2026-11-20T10:00:00.000Z",
      id: ID,
      storage_path: "x",
    };
    const out = cleanCursor(raw);
    expect(out).toEqual({ at: "2026-11-20T10:00:00.000Z", id: ID });
    expect(out).not.toBe(raw);
    expect(Object.keys(out!).sort()).toEqual(["at", "id"]);
  });

  it("keeps the timestamp exactly as the database wrote it", () => {
    const at = "2026-11-20T10:00:00.123456+00:00";
    expect(cleanCursor({ at, id: ID })).toEqual({ at, id: ID });
  });

  it("refuses anything that is not an object with both keys", () => {
    for (const bad of [
      null,
      undefined,
      "2026-11-20T10:00:00.000Z",
      42,
      [],
      {},
      { id: ID },
      { at: "2026-11-20T10:00:00.000Z" },
    ])
      expect(cleanCursor(bad)).toBeNull();
  });

  it("refuses an id that is not a uuid", () => {
    for (const id of ["nope", 7, null, `${ID})`])
      expect(cleanCursor({ at: "2026-11-20T10:00:00.000Z", id })).toBeNull();
  });

  it("refuses an `at` that is not a date, is too long, or could break out of the filter", () => {
    for (const at of [
      "x",
      "",
      7,
      null,
      "2026-11-20T10:00:00.000Z,id.gt.0",
      "Nov 20, 2026",
      "2026-11-20T10:00:00.000Z)",
      "(2026-11-20T10:00:00.000Z",
      '"2026-11-20T10:00:00.000Z"',
      `2026-11-20T10:00:00.${"0".repeat(40)}Z`,
    ])
      expect(cleanCursor({ at, id: ID })).toBeNull();
  });
});

describe("cleanServerFilter", () => {
  const S = "00000000-0000-4000-8000-0000000000a5";
  const base = {
    kinds: [],
    session: null,
    owner: null,
    agent: null,
    folder: null,
    vault: null,
    from: null,
    to: null,
  };

  it("accepts the empty filter and returns a fresh object with only the known keys", () => {
    const out = cleanServerFilter({ ...base, extra: "x" });
    expect(out).toEqual(base);
    expect(Object.keys(out!).sort()).toEqual(Object.keys(base).sort());
  });

  it("takes a clean vault folder, refuses a dirty one or one beside a gallery folder", () => {
    const { vault: _vault, ...noVault } = base;
    expect(cleanServerFilter(noVault)).toMatchObject({ vault: null });
    expect(cleanServerFilter(base)).toMatchObject({ vault: null });
    expect(
      cleanServerFilter({ ...base, vault: "outputs/decks" }),
    ).toMatchObject({ vault: "outputs/decks", folder: null });
    expect(
      cleanServerFilter({ ...base, vault: "sources/e&/a_b%c" }),
    ).toMatchObject({ vault: "sources/e&/a_b%c" });
    for (const bad of [
      "../x",
      "a/../b",
      "/x",
      "x/",
      "a//b",
      "a/*",
      "a\\b",
      "x".repeat(1025),
      "",
      7,
      true,
      ["a"],
      { folder: "a" },
    ])
      expect(cleanServerFilter({ ...base, vault: bad })).toBeNull();
    expect(
      cleanServerFilter({ ...base, vault: "x".repeat(1024) }),
    ).toMatchObject({ vault: "x".repeat(1024) });
    expect(
      cleanServerFilter({ ...base, vault: "outputs", folder: S }),
    ).toBeNull();
  });

  it("keeps every filter, de-duplicating kinds and writing instants in ISO form", () => {
    expect(
      cleanServerFilter({
        kinds: ["pdf", "slides", "pdf"],
        session: S,
        owner: ID,
        agent: "Mac Claude",
        folder: S,
        from: "2026-11-01T00:00:00Z",
        to: "2026-11-02T00:00:00.000Z",
      }),
    ).toEqual({
      kinds: ["pdf", "slides"],
      session: S,
      owner: ID,
      agent: "Mac Claude",
      folder: S,
      vault: null,
      from: "2026-11-01T00:00:00.000Z",
      to: "2026-11-02T00:00:00.000Z",
    });
  });

  it("keeps an agent name of 1 to 80 characters as given, commas and brackets included", () => {
    expect(
      cleanServerFilter({ ...base, agent: "Claude (work), v2" })?.agent,
    ).toBe("Claude (work), v2");
    expect(cleanServerFilter({ ...base, agent: "a".repeat(80) })?.agent).toBe(
      "a".repeat(80),
    );
  });

  it("drops a key it does not know, such as the old id list", () => {
    expect(cleanServerFilter({ ...base, ids: [ID] })).toEqual(base);
  });

  it("refuses anything malformed", () => {
    for (const bad of [
      null,
      "x",
      [],
      { ...base, kinds: ["pdf", "exe"] },
      { ...base, kinds: "pdf" },
      { ...base, session: "s1" },
      { ...base, owner: 7 },
      { ...base, from: "yesterday" },
      { ...base, from: "2026-11-01T00:00:00Z,id.gt.0" },
      { ...base, to: `2026-11-01T00:00:00.${"0".repeat(40)}Z` },
      {
        ...base,
        from: "2026-11-02T00:00:00Z",
        to: "2026-11-01T00:00:00Z",
      },
      { ...base, agent: "" },
      { ...base, agent: "   " },
      { ...base, agent: "a".repeat(81) },
      { ...base, agent: 7 },
      { ...base, agent: ["Claude"] },
      { ...base, folder: "f1" },
      { ...base, folder: 1 },
      { kinds: [], session: null, owner: null, from: null, to: null },
    ])
      expect(cleanServerFilter(bad)).toBeNull();
  });
});

describe("cleanName", () => {
  it("trims and keeps 1 to 60 characters", () => {
    expect(cleanName("  Acme ")).toBe("Acme");
    expect(cleanName("x".repeat(60))).toBe("x".repeat(60));
    for (const bad of ["", "   ", "x".repeat(61), 7, null, ["Acme"]])
      expect(cleanName(bad)).toBeNull();
  });
});

describe("cleanQuery", () => {
  it("trims and keeps at most 100 characters", () => {
    expect(cleanQuery(" acme ")).toBe("acme");
    expect(cleanQuery("")).toBe("");
    for (const bad of ["x".repeat(101), 7, null, { q: "a" }])
      expect(cleanQuery(bad)).toBeNull();
  });
});

describe("cleanUploadRequest", () => {
  const good = {
    files: [{ name: "Deck v2.pptx", size: 10 }],
    noteId: null,
    folderId: null,
  };

  it("returns a fresh copy of a good request", () => {
    const raw = { ...good, extra: 1, files: [{ ...good.files[0], type: "x" }] };
    expect(cleanUploadRequest(raw)).toEqual(good);
    expect(cleanUploadRequest({ ...good, noteId: ID, folderId: ID })).toEqual({
      ...good,
      noteId: ID,
      folderId: ID,
    });
  });

  it("refuses too many or too big files, bad names and bad ids", () => {
    for (const bad of [
      null,
      { ...good, files: [] },
      { ...good, files: Array(21).fill(good.files[0]) },
      { ...good, files: [{ name: "a.pdf", size: 50 * 1024 * 1024 + 1 }] },
      { ...good, files: [{ name: "a.pdf", size: -1 }] },
      { ...good, files: [{ name: "a.pdf", size: 1.5 }] },
      { ...good, files: [{ name: "  ", size: 1 }] },
      { ...good, files: [{ name: "x".repeat(256), size: 1 }] },
      { ...good, files: [{ name: 7, size: 1 }] },
      { ...good, noteId: "nope" },
      { ...good, folderId: 7 },
      { files: good.files },
    ])
      expect(cleanUploadRequest(bad)).toBeNull();
  });
});

describe("gallery library search", () => {
  const base = {
    kinds: [],
    session: null,
    owner: null,
    agent: null,
    folder: null,
    vault: null,
    from: null,
    to: null,
  };
  it("accepts combined filters and normalizes dates and extension alternatives", () => {
    expect(
      cleanServerFilter({
        ...base,
        q: "  FY 2026  ",
        extensions: ["PDF", "docx", "pdf"],
        sort: "name",
        searchIn: "all",
        scope: "mine",
        from: "2026-12-15T00:00:00+04:00",
        to: "2026-12-16T00:00:00+04:00",
      }),
    ).toEqual({
      ...base,
      q: "FY 2026",
      extensions: ["pdf", "docx"],
      sort: "name",
      searchIn: "all",
      scope: "mine",
      from: "2026-12-14T20:00:00.000Z",
      to: "2026-12-15T20:00:00.000Z",
    });
  });
  it("rejects malformed criteria instead of broadening the result", () => {
    for (const patch of [
      { q: 5 },
      { q: "x".repeat(201) },
      { q: "a\u0000b" },
      { searchIn: "body" },
      { scope: ["mine"] },
      { sort: "id" },
      { extensions: ["*.pdf"] },
      { extensions: [7] },
      { extensions: ["a".repeat(17)] },
      { extensions: Array(65).fill("doc") },
    ])
      expect(cleanServerFilter({ ...base, ...patch })).toBeNull();
  });
  it("keeps the exact text cursor only for name or folder order", () => {
    const date = { at: "2026-12-15T14:08:09.000300Z", id: ID };
    for (const key of ["", "deck (new),.pdf"]) {
      expect(cleanCursor({ ...date, key }, "folder")).toEqual({ ...date, key });
      expect(cleanCursor({ ...date, key }, "latest")).toBeNull();
    }
    expect(cleanCursor(date, "name")).toBeNull();
    expect(cleanCursor({ ...date, key: "a".repeat(4097) }, "name")).toBeNull();
  });
});
