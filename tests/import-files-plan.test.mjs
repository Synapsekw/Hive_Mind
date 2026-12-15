import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  chooseHome,
  collectMentions,
  fileIndex,
  findMentions,
  findPathMentions,
  mimeFor,
  planFiles,
  resolveTarget,
  storageKey,
  walkVault,
} from "../scripts/import-files/plan.mjs";

const idx = (paths) => fileIndex(paths.map((path) => ({ path, size: 1 })));

test("findMentions reads wiki links, embeds and markdown links", () => {
  const body = [
    "![[deck.pptx]] and [[sheet.xlsx|the sheet]] and [[doc/a.pdf#page=3]]",
    "[label](outputs/x%20y.pdf) ![](<img/a b.png>) [n](note.md)",
    "[web](https://example.com/a.pdf) [m](mailto:a@b.c)",
  ].join("\n");
  assert.deepEqual(findMentions(body), [
    { target: "deck.pptx", how: "wiki" },
    { target: "sheet.xlsx", how: "wiki" },
    { target: "doc/a.pdf", how: "wiki" },
    { target: "outputs/x y.pdf", how: "link" },
    { target: "img/a b.png", how: "link" },
  ]);
});

test("findMentions ignores .md targets and targets without an extension", () => {
  assert.deepEqual(findMentions("[[Some note]] [[other.md]] [x](folder/)"), []);
});

test("findPathMentions finds written-out paths, spaces included", () => {
  const index = idx([
    "outputs/proposals/Aldar/Aldar PSF V3.1.xlsx",
    "outputs/decks/a.pptx",
    "Sessions/local.pdf",
  ]);
  const body =
    "- File: `outputs/proposals/Aldar/Aldar PSF V3.1.xlsx` (V3 stays)\n" +
    "see outputs/decks/a.pptx, and local.pdf, and outputs/none.pdf";
  assert.deepEqual(
    findPathMentions(body, "Sessions/n.md", index)
      .map((m) => m.path)
      .sort(),
    ["outputs/decks/a.pptx", "outputs/proposals/Aldar/Aldar PSF V3.1.xlsx"],
  );
});

test("findPathMentions resolves a path relative to the note's folder", () => {
  const index = idx(["Projects/X/assets/plan.pdf"]);
  assert.deepEqual(
    findPathMentions("see `assets/plan.pdf`", "Projects/X/note.md", index),
    [{ path: "Projects/X/assets/plan.pdf", full: false }],
  );
});

test("resolveTarget: vault path, note-relative path, case-insensitive", () => {
  const index = idx(["a/b/c.pdf", "n/sub/d.pdf"]);
  assert.deepEqual(resolveTarget("a/b/c.pdf", "x.md", index), {
    status: "ok",
    path: "a/b/c.pdf",
    full: true,
  });
  assert.deepEqual(resolveTarget("sub/d.pdf", "n/note.md", index), {
    status: "ok",
    path: "n/sub/d.pdf",
    full: false,
  });
  assert.deepEqual(resolveTarget("A/B/C.PDF", "x.md", index), {
    status: "ok",
    path: "a/b/c.pdf",
    full: true,
  });
});

test("resolveTarget: bare names — unique, same folder, shortest, ambiguous, missing", () => {
  const index = idx([
    "only/one.pdf",
    "p/q/same.png",
    "r/same.png",
    "t/tie.jpg",
    "u/tie.jpg",
  ]);
  assert.deepEqual(resolveTarget("one.pdf", "z.md", index), {
    status: "ok",
    path: "only/one.pdf",
    full: false,
  });
  assert.equal(
    resolveTarget("same.png", "p/q/n.md", index).path,
    "p/q/same.png",
  );
  assert.equal(resolveTarget("same.png", "z.md", index).path, "r/same.png");
  assert.deepEqual(resolveTarget("tie.jpg", "z.md", index), {
    status: "ambiguous",
    candidates: ["t/tie.jpg", "u/tie.jpg"],
  });
  assert.deepEqual(resolveTarget("gone.pdf", "z.md", index), {
    status: "missing",
  });
});

test("collectMentions groups by file and keeps whether the full path was named", () => {
  const index = idx(["out/a.pdf", "t/tie.jpg", "u/tie.jpg"]);
  const notes = [
    { path: "n1.md", body: "![[a.pdf]] ![[tie.jpg]] ![[gone.pdf]]" },
    { path: "n2.md", body: "`out/a.pdf`" },
    { path: "n3.md", body: "![[a.pdf]] and again out/a.pdf" },
  ];
  const r = collectMentions(notes, index);
  assert.deepEqual(r.byFile.get("out/a.pdf"), [
    { note: "n1.md", full: false },
    { note: "n2.md", full: true },
    { note: "n3.md", full: true },
  ]);
  assert.equal(r.ambiguous.length, 1);
  assert.deepEqual(r.missing, [{ note: "n1.md", target: "gone.pdf" }]);
});

test("chooseHome prefers a full-path mention, then the oldest note, then path", () => {
  const hiveNotes = new Map([
    ["old.md", { id: "1", created_at: "2020-01-01T00:00:00Z" }],
    ["mid.md", { id: "2", created_at: "2022-01-01T00:00:00Z" }],
    ["new.md", { id: "3", created_at: "2024-01-01T00:00:00Z" }],
  ]);
  const r = chooseHome(
    [
      { note: "new.md", full: true },
      { note: "old.md", full: false },
      { note: "mid.md", full: true },
      { note: "not-in-hive.md", full: true },
    ],
    hiveNotes,
  );
  assert.deepEqual(r.home, { note: "mid.md", id: "2" });
  assert.deepEqual(r.refs, [
    { note: "old.md", id: "1" },
    { note: "new.md", id: "3" },
  ]);
  assert.deepEqual(chooseHome([{ note: "x.md", full: true }], hiveNotes), {
    home: null,
    refs: [],
  });
});

test("storageKey keeps safe paths and makes unsafe segments ASCII and distinct", () => {
  assert.equal(
    storageKey("m", "w", "sources/e&/Deck (v2).pptx"),
    "m/w/sources/e&/Deck (v2).pptx",
  );
  const a = storageKey("m", "w", "x/Price per m².pdf");
  const b = storageKey("m", "w", "x/Price per m2.pdf");
  assert.match(a, /^m\/w\/x\/[A-Za-z0-9_ !\-.*'()&$@=;:+,]+$/);
  assert.notEqual(a, b);
  assert.equal(a, storageKey("m", "w", "x/Price per m².pdf"));
  assert.ok(a.endsWith(".pdf"));
});

test("storageKey hashes a segment with a question mark", () => {
  const k = storageKey("m", "w", "x/what? now.pdf");
  assert.match(k, /^m\/w\/x\/what_ now-[0-9a-f]{8}\.pdf$/);
});

test("mimeFor knows the common kinds", () => {
  assert.equal(mimeFor("a.PDF"), "application/pdf");
  assert.equal(mimeFor("v.mp4"), "video/mp4");
  assert.equal(mimeFor("x.unknownext"), null);
});

test("planFiles: upload, add refs, already there, changed, too big, no note", () => {
  const files = [
    { path: "a.pdf", size: 10 },
    { path: "b.pdf", size: 10 },
    { path: "c.pdf", size: 10 },
    { path: "big.mov", size: 3_000_000_000 },
    { path: "orphan.pdf", size: 10 },
    { path: "unmentioned.pdf", size: 10 },
  ];
  const hiveNotes = new Map([
    ["n1.md", { id: "1", created_at: "2020-01-01T00:00:00Z" }],
    ["n2.md", { id: "2", created_at: "2021-01-01T00:00:00Z" }],
  ]);
  const two = [
    { note: "n1.md", full: true },
    { note: "n2.md", full: false },
  ];
  const byFile = new Map([
    ["a.pdf", two],
    ["b.pdf", two],
    ["c.pdf", two],
    ["big.mov", two],
    ["orphan.pdf", [{ note: "gone.md", full: true }]],
  ]);
  const existing = new Map([
    ["m/w/b.pdf", { id: "fb", note_id: "1", size_bytes: 10, refs: new Set() }],
    [
      "m/w/c.pdf",
      { id: "fc", note_id: "1", size_bytes: 99, refs: new Set(["2"]) },
    ],
  ]);
  const actions = planFiles({
    files,
    byFile,
    hiveNotes,
    existing,
    memberId: "m",
    workspaceId: "w",
  });
  assert.deepEqual(actions, [
    {
      do: "upload",
      path: "a.pdf",
      key: "m/w/a.pdf",
      size: 10,
      mime: "application/pdf",
      name: "a.pdf",
      homeId: "1",
      refIds: ["2"],
    },
    {
      do: "add-refs",
      path: "b.pdf",
      key: "m/w/b.pdf",
      fileId: "fb",
      refIds: ["2"],
    },
    { do: "skip", path: "big.mov", reason: "too big", size: 3_000_000_000 },
    { do: "skip", path: "c.pdf", reason: "changed on disk", size: 10 },
    { do: "skip", path: "orphan.pdf", reason: "no note in the hive", size: 10 },
  ]);
});

test("planFiles: a file already there with every reference is 'already there'", () => {
  const actions = planFiles({
    files: [{ path: "a.pdf", size: 10 }],
    byFile: new Map([
      [
        "a.pdf",
        [
          { note: "n1.md", full: true },
          { note: "n2.md", full: true },
        ],
      ],
    ]),
    hiveNotes: new Map([
      ["n1.md", { id: "1", created_at: "2020-01-01T00:00:00Z" }],
      ["n2.md", { id: "2", created_at: "2021-01-01T00:00:00Z" }],
    ]),
    existing: new Map([
      [
        "m/w/a.pdf",
        { id: "f", note_id: "1", size_bytes: 10, refs: new Set(["2"]) },
      ],
    ]),
    memberId: "m",
    workspaceId: "w",
  });
  assert.deepEqual(actions, [
    { do: "skip", path: "a.pdf", reason: "already there", size: 10 },
  ]);
});

test("walkVault skips dot paths and big notes, applies include/exclude to files", () => {
  const dir = mkdtempSync(join(tmpdir(), "vault-"));
  const put = (rel, data) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), data);
  };
  put("n.md", "![[a.pdf]]");
  put("big.md", "x".repeat(1_000_001));
  put("a.pdf", "%PDF");
  put(".obsidian/x.json", "{}");
  put("out/.hidden.png", "x");
  put("skip/b.png", "x");
  const r = walkVault(dir, { exclude: ["skip"] });
  assert.deepEqual(
    r.notes.map((n) => n.path),
    ["n.md"],
  );
  assert.deepEqual(r.files, [{ path: "a.pdf", size: 4 }]);
});

const found = (body, paths, note = "z.md") =>
  findPathMentions(body, note, idx(paths)).map((m) => m.path);

test("findPathMentions: a path may follow a quote, colon, comma, semicolon, =, bracket", () => {
  const paths = ["out/c.pdf"];
  for (const body of [
    "'out/c.pdf'",
    "File:out/c.pdf",
    "a,out/c.pdf",
    "a;out/c.pdf",
    "k=out/c.pdf",
    "\u201cout/c.pdf\u201d",
    "\u2018out/c.pdf\u2019",
    "{out/c.pdf}",
    "**out/c.pdf**",
  ])
    assert.deepEqual(found(body, paths), ["out/c.pdf"], body);
  assert.deepEqual(found("xout/c.pdf", paths), []);
});

test("findPathMentions: the longest candidate wins; full says vault-relative", () => {
  const index = idx(["c.pdf/x", "b/c.pdf", "a/b/c.pdf", "n/b/c.pdf"]);
  assert.deepEqual(findPathMentions("see a/b/c.pdf", "z.md", index), [
    { path: "a/b/c.pdf", full: true },
  ]);
  assert.deepEqual(findPathMentions("see b/c.pdf", "n/z.md", index), [
    { path: "b/c.pdf", full: true },
  ]);
  assert.deepEqual(
    findPathMentions("see b/c.pdf", "n/z.md", idx(["n/b/c.pdf"])),
    [{ path: "n/b/c.pdf", full: false }],
  );
});

test("resolveTarget: a slash target has no suffix fallback", () => {
  const index = idx(["deep/er/a/b.pdf"]);
  assert.deepEqual(resolveTarget("a/b.pdf", "x.md", index), {
    status: "missing",
  });
});

test("resolveTarget: case-only twins prefer the exact case, else ambiguous", () => {
  const index = idx(["a/X.pdf", "a/x.pdf", "b/Y.pdf", "c/y.PDF"]);
  assert.equal(resolveTarget("a/X.pdf", "n.md", index).path, "a/X.pdf");
  assert.equal(resolveTarget("a/x.pdf", "n.md", index).path, "a/x.pdf");
  assert.equal(resolveTarget("a/x.PDF", "n.md", index).status, "ambiguous");
  assert.equal(resolveTarget("Y.pdf", "n.md", index).path, "b/Y.pdf");
});

test("findMentions: with extensions, only extensions the vault has count", () => {
  const exts = new Set(["pdf"]);
  assert.deepEqual(
    findMentions(
      "[[Squad strategy v2.0]] [[a.pdf]] [[b.xyz]] [m](c.xyz)",
      exts,
    ),
    [{ target: "a.pdf", how: "wiki" }],
  );
  assert.equal(findMentions("[[b.xyz]]").length, 1);
});

test("findMentions: backticked bare names and absolute links", () => {
  const exts = new Set(["xlsx", "pdf"]);
  assert.deepEqual(
    findMentions("`Aldar PSF V3.xlsx` `a/b.pdf` `plain` Aldar.pdf", exts),
    [{ target: "Aldar PSF V3.xlsx", how: "name" }],
  );
  assert.deepEqual(
    findMentions(
      "[x](computer:///V/My%20Vault/o/x.pdf) [y](file:///V/y.pdf) [z](computer://V/z.pdf)",
      exts,
    ),
    [
      { target: "/V/My Vault/o/x.pdf", how: "abs" },
      { target: "/V/y.pdf", how: "abs" },
      { target: "/V/z.pdf", how: "abs" },
    ],
  );
});

test("collectMentions: absolute links need the root; backtick names resolve by name", () => {
  const index = idx([
    "o/x.pdf",
    "p/Aldar PSF V3.xlsx",
    "t/tie.pdf",
    "u/tie.pdf",
  ]);
  const notes = [
    {
      path: "n.md",
      body:
        "[x](computer:///V/My%20Vault/o/x.pdf) [o](computer:///Elsewhere/o/x.pdf) " +
        "`Aldar PSF V3.xlsx` `tie.pdf` `nope.pdf` [[Some note.v2]]",
    },
  ];
  const r = collectMentions(notes, index, { root: "/V/My Vault" });
  assert.deepEqual(r.byFile.get("o/x.pdf"), [{ note: "n.md", full: true }]);
  assert.deepEqual(r.byFile.get("p/Aldar PSF V3.xlsx"), [
    { note: "n.md", full: false },
  ]);
  assert.equal(r.ambiguous.length, 1);
  assert.deepEqual(r.missing, []);
  const none = collectMentions(notes, index);
  assert.equal(none.byFile.has("o/x.pdf"), false);
});

test("collectMentions: a slash target that does not resolve is missing", () => {
  const r = collectMentions(
    [{ path: "n.md", body: "![[wrong/dir/a.pdf]]" }],
    idx(["right/a.pdf"]),
  );
  assert.equal(r.byFile.size, 0);
  assert.deepEqual(r.missing, [{ note: "n.md", target: "wrong/dir/a.pdf" }]);
});

test("planFiles: add-refs is idempotent when an older note outranks the stored home", () => {
  const hiveNotes = new Map([
    ["a.md", { id: "A", created_at: "2022-01-01T00:00:00Z" }],
    ["b.md", { id: "B", created_at: "2020-01-01T00:00:00Z" }],
  ]);
  const args = (refs) => ({
    files: [{ path: "f.pdf", size: 5 }],
    byFile: new Map([
      [
        "f.pdf",
        [
          { note: "a.md", full: true },
          { note: "b.md", full: true },
        ],
      ],
    ]),
    hiveNotes,
    existing: new Map([
      ["m/w/f.pdf", { id: "F", note_id: "A", size_bytes: 5, refs }],
    ]),
    memberId: "m",
    workspaceId: "w",
  });
  assert.deepEqual(planFiles(args(new Set())), [
    {
      do: "add-refs",
      path: "f.pdf",
      key: "m/w/f.pdf",
      fileId: "F",
      refIds: ["B"],
    },
  ]);
  assert.deepEqual(planFiles(args(new Set(["B"]))), [
    { do: "skip", path: "f.pdf", reason: "already there", size: 5 },
  ]);
});

test("walkVault include limits files to the listed folders", () => {
  const dir = mkdtempSync(join(tmpdir(), "vault-"));
  for (const rel of ["keep/a.png", "keep/sub/b.png", "other/c.png", "d.png"]) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), "x");
  }
  const r = walkVault(dir, { include: ["Keep"] });
  assert.deepEqual(
    r.files.map((f) => f.path),
    ["keep/a.png", "keep/sub/b.png"],
  );
});

test("findMentions: backtick spans count only when they are a single file name", () => {
  const exts = new Set(["py", "txt", "webp", "xlsx", "pdf"]);
  const body =
    "`python3 extract.py` `.txt` `*.webp` `a?.pdf` `rm old.pdf` `Aldar PSF V3.xlsx` `ok.pdf`";
  assert.deepEqual(findMentions(body, exts), [
    { target: "Aldar PSF V3.xlsx", how: "name" },
    { target: "ok.pdf", how: "name" },
  ]);
  assert.deepEqual(findMentions("[[.pdf]] [[*.pdf]] [a](.pdf)", exts), []);
});

test("collectMentions: an unresolved backtick name is ignored, an ambiguous one reported", () => {
  const r = collectMentions(
    [
      {
        path: "n.md",
        body: "`nope.pdf` `tie.pdf` [[gone.pdf]] [x](computer:///V/gone2.pdf)",
      },
    ],
    idx(["t/tie.pdf", "u/tie.pdf", "z.pdf"]),
    { root: "/V" },
  );
  assert.equal(r.ambiguous.length, 1);
  assert.deepEqual(r.missing, [
    { note: "n.md", target: "gone.pdf" },
    { note: "n.md", target: "gone2.pdf" },
  ]);
});

test("findMentions: a backtick span that is a file's lowercase name counts even with spaces", () => {
  const exts = new Set(["pptx", "py"]);
  const body = "`client deck final.pptx` `python3 extract.py` `run it.py`";
  const byName = new Map([
    ["client deck final.pptx", ["a/Client Deck Final.pptx"]],
  ]);
  assert.deepEqual(findMentions(body, exts, { byName }), [
    { target: "client deck final.pptx", how: "name" },
  ]);
  // A file literally named like a command counts too.
  const named = new Map([["python3 extract.py", ["python3 extract.py"]]]);
  assert.deepEqual(
    findMentions("`python3 extract.py`", exts, { byName: named }),
    [{ target: "python3 extract.py", how: "name" }],
  );
});
