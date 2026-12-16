import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  chooseHome,
  collectMentions,
  DELIVERABLE_EXTENSIONS,
  fileIndex,
  findMentions,
  findPathMentions,
  isClutter,
  isDeliverable,
  mimeFor,
  nearestHome,
  notesByFolder,
  planBackfill,
  planDeliverables,
  planFiles,
  planPrune,
  previewFor,
  previewKey,
  resolveTarget,
  SKIP_EXTENSIONS,
  SKIP_SEGMENTS,
  storageKey,
  UPLOADS_PATH,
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
      sourcePath: "a.pdf",
      fileDate: null,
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
  assert.deepEqual(
    r.files.map(({ path, size }) => ({ path, size })),
    [{ path: "a.pdf", size: 4 }],
  );
  assert.equal(typeof r.files[0].mtime, "number");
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

test("the skip list, deliverable extensions and skip segments are the spec's", () => {
  assert.deepEqual(
    [...SKIP_EXTENSIONS].sort(),
    "py sh bat command service conf yaml yml json js mjs css wasm map ttf otf woff woff2 tgz gz zip rar 7z skill canvas"
      .split(" ")
      .sort(),
  );
  assert.deepEqual(
    [...DELIVERABLE_EXTENSIONS].sort(),
    "html htm pdf pptx ppt docx doc xlsx xls csv".split(" ").sort(),
  );
  assert.deepEqual([...SKIP_SEGMENTS].sort(), [
    "_source",
    "_superseded",
    "assets",
    "build",
    "dist",
    "node_modules",
  ]);
  assert.equal(UPLOADS_PATH, "Uploads.md");
});

test("isClutter goes by extension, in any case", () => {
  for (const p of [
    "a/run.py",
    "x/B.JSON",
    "deck/app.js",
    "f.woff2",
    "a.7z",
    "s.skill",
  ])
    assert.equal(isClutter(p), true, p);
  for (const p of ["a/deck.html", "a.pdf", "notes.md", "jsons/a.pdf", "noext"])
    assert.equal(isClutter(p), false, p);
});

test("planFiles skips a mentioned clutter file and gives uploads their source and date", () => {
  const mtime = Date.UTC(2024, 4, 1, 10);
  const actions = planFiles({
    files: [
      { path: "o/build.py", size: 3, mtime },
      { path: "o/deck.html", size: 5, mtime },
    ],
    byFile: new Map([
      ["o/build.py", [{ note: "n.md", full: true }]],
      ["o/deck.html", [{ note: "n.md", full: true }]],
    ]),
    hiveNotes: new Map([["n.md", { id: "1", created_at: "2020-01-01" }]]),
    existing: new Map(),
    memberId: "m",
    workspaceId: "w",
  });
  assert.deepEqual(actions, [
    { do: "skip", path: "o/build.py", reason: "clutter", size: 3 },
    {
      do: "upload",
      path: "o/deck.html",
      key: "m/w/o/deck.html",
      size: 5,
      mime: "text/html",
      name: "deck.html",
      homeId: "1",
      refIds: [],
      sourcePath: "o/deck.html",
      fileDate: "2024-05-01T10:00:00.000Z",
    },
  ]);
});

test("a path over 1,024 characters is skipped, never given as a source path", () => {
  const path = `${"d/".repeat(600)}x.pdf`;
  const files = [{ path, size: 1 }];
  const hiveNotes = new Map([
    ["outputs/n.md", { id: "n", created_at: "2024" }],
  ]);
  const a = planFiles({
    files,
    byFile: new Map([[path, [{ note: "outputs/n.md", full: true }]]]),
    hiveNotes,
    existing: new Map(),
    memberId: "m",
    workspaceId: "w",
  });
  assert.deepEqual(a, [{ do: "skip", path, reason: "path too long", size: 1 }]);
  const b = planDeliverables({
    files: [{ path: `outputs/${path}`, size: 1 }],
    byFile: new Map(),
    hiveNotes,
    existing: new Map(),
    memberId: "m",
    workspaceId: "w",
    folder: "outputs",
    uploadsId: "u",
  });
  assert.equal(b[0].reason, "path too long");
  assert.deepEqual(
    planBackfill({
      files,
      existing: new Map([
        [
          storageKey("m", "w", path),
          { id: "x", source_path: null, file_date: null },
        ],
      ]),
      memberId: "m",
      workspaceId: "w",
    }),
    [],
  );
});

test("isDeliverable: under the folder, a document extension, no skip segment", () => {
  for (const p of [
    "outputs/a.pdf",
    "outputs/decks/Aldar/deck.HTML",
    "Outputs/p/q.xlsx",
    "outputs/x.csv",
    "outputs/old.ppt",
  ])
    assert.equal(isDeliverable(p, "outputs"), true, p);
  for (const p of [
    "sources/a.pdf",
    "outputs-old/a.pdf",
    "outputs/a.png",
    "outputs/a.json",
    "outputs/deck/_source/a.pdf",
    "outputs/deck/_Superseded/a.pdf",
    "outputs/site/node_modules/x/readme.html",
    "outputs/site/dist/index.html",
    "outputs/site/build/index.html",
    "outputs/deck/assets/logo.pdf",
  ])
    assert.equal(isDeliverable(p, "outputs"), false, p);
});

test("nearestHome: oldest note in the folder, then the nearest ancestor, never the vault's top, then Uploads", () => {
  const folders = notesByFolder(
    new Map([
      ["outputs/decks/Aldar/b.md", { id: "b", created_at: "2024-02-01" }],
      ["outputs/decks/Aldar/a.md", { id: "a", created_at: "2024-02-01" }],
      ["outputs/decks/Aldar/old.md", { id: "old", created_at: "2023-01-01" }],
      ["outputs/proposals/p.md", { id: "p", created_at: "2024-01-01" }],
      ["readme.md", { id: "top", created_at: "2000-01-01" }],
    ]),
  );
  assert.deepEqual(nearestHome("outputs/decks/Aldar/x.pdf", folders, "u"), {
    id: "old",
    note: "outputs/decks/Aldar/old.md",
  });
  assert.deepEqual(
    nearestHome("outputs/proposals/sub/deep/x.pdf", folders, "u"),
    {
      id: "p",
      note: "outputs/proposals/p.md",
    },
  );
  assert.deepEqual(nearestHome("outputs/loose.docx", folders, "u"), {
    id: "u",
    note: "Uploads.md",
  });
  assert.equal(nearestHome("outputs/loose.docx", folders, null), null);
  const tie = notesByFolder(
    new Map([
      ["d/b.md", { id: "b", created_at: "2024-02-01" }],
      ["d/a.md", { id: "a", created_at: "2024-02-01" }],
    ]),
  );
  assert.equal(nearestHome("d/x.pdf", tie, null).id, "a");
});

test("planDeliverables: unmentioned documents only, homed by folder, already-there and too-big skipped", () => {
  const mtime = Date.UTC(2024, 0, 2);
  const files = [
    { path: "outputs/decks/a.html", size: 5, mtime },
    { path: "outputs/decks/mentioned.pdf", size: 5, mtime },
    { path: "outputs/decks/there.pdf", size: 5, mtime },
    { path: "outputs/decks/huge.pdf", size: 3_000_000_000, mtime },
    { path: "outputs/decks/_source/raw.pdf", size: 5, mtime },
    { path: "outputs/data.json", size: 5, mtime },
    { path: "sources/s.pdf", size: 5, mtime },
  ];
  const actions = planDeliverables({
    files,
    byFile: new Map([
      ["outputs/decks/mentioned.pdf", [{ note: "n.md", full: true }]],
    ]),
    hiveNotes: new Map([
      ["outputs/decks/n.md", { id: "n", created_at: "2024-01-01" }],
    ]),
    existing: new Map([["m/w/outputs/decks/there.pdf", { id: "t" }]]),
    memberId: "m",
    workspaceId: "w",
    folder: "outputs",
    uploadsId: "u",
  });
  assert.deepEqual(actions, [
    {
      do: "upload",
      path: "outputs/decks/a.html",
      key: "m/w/outputs/decks/a.html",
      size: 5,
      mime: "text/html",
      name: "a.html",
      homeId: "n",
      refIds: [],
      sourcePath: "outputs/decks/a.html",
      fileDate: "2024-01-02T00:00:00.000Z",
      deliverable: true,
    },
    {
      do: "skip",
      path: "outputs/decks/huge.pdf",
      reason: "too big",
      size: 3_000_000_000,
    },
    {
      do: "skip",
      path: "outputs/decks/there.pdf",
      reason: "already there",
      size: 5,
    },
  ]);
});

test("planBackfill lists only rows whose source or date differ; the same values twice list nothing", () => {
  const mtime = Date.UTC(2024, 0, 2, 3, 4, 5, 678) + 0.25;
  const files = [
    { path: "a/x.pdf", size: 1, mtime },
    { path: "a/y.pdf", size: 1, mtime },
    { path: "a/z.pdf", size: 1, mtime },
    { path: "a/new.pdf", size: 1, mtime },
  ];
  const existing = new Map([
    ["m/w/a/x.pdf", { id: "x", source_path: null, file_date: null }],
    [
      "m/w/a/y.pdf",
      {
        id: "y",
        source_path: "a/y.pdf",
        file_date: "2024-01-02T03:04:05.678+00:00",
      },
    ],
    [
      "m/w/a/z.pdf",
      {
        id: "z",
        source_path: "a/z.pdf",
        file_date: "2023-01-01T00:00:00+00:00",
      },
    ],
  ]);
  assert.deepEqual(
    planBackfill({ files, existing, memberId: "m", workspaceId: "w" }),
    [
      {
        fileId: "x",
        path: "a/x.pdf",
        sourcePath: "a/x.pdf",
        fileDate: "2024-01-02T03:04:05.678Z",
      },
      {
        fileId: "z",
        path: "a/z.pdf",
        sourcePath: "a/z.pdf",
        fileDate: "2024-01-02T03:04:05.678Z",
      },
    ],
  );
});

test("planPrune picks the clutter by name; previewFor and previewKey name the copy", () => {
  const rows = [
    { id: "1", name: "tool.py" },
    { id: "2", name: "deck.html" },
    { id: "3", name: "bundle.TGZ" },
  ];
  assert.deepEqual(
    planPrune(rows).map((r) => r.id),
    ["1", "3"],
  );
  for (const [p, kind] of [
    ["a.pptx", "pdf"],
    ["a.ppt", "pdf"],
    ["a.DOCX", "pdf"],
    ["a.doc", "pdf"],
    ["a.xlsx", "pdf"],
    ["a.xls", "pdf"],
    ["a.html", "html"],
    ["a.htm", "html"],
    ["a.pdf", null],
    ["a.csv", null],
  ])
    assert.equal(previewFor(p), kind, p);
  assert.equal(previewKey("m", "w", "f1", "pdf"), "m/w/.previews/f1.pdf");
});
