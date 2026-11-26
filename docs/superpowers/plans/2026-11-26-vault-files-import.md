# Vault Files Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** A CLI that uploads every file a vault note mentions into the hive's gallery, with one
home note and a reference from every other mentioning note.

**Architecture:** A pure planning module (`scripts/import-files/plan.mjs`) walks the vault,
finds and resolves mentions, picks home notes and storage keys. A store module
(`scripts/import-files/store.mjs`) talks to Supabase REST and Storage (resumable TUS uploads)
as the signed-in person. The CLI (`scripts/import-files.mjs`) joins them and prints a report.
One migration raises the bucket's per-file limit to 2 GB. Every permission is still decided by
the database.

**Tech Stack:** Node 22 ESM (`.mjs`), `node:test`, PGlite via `scripts/local-db.mjs`, Supabase
REST + Storage TUS endpoint, no new dependencies.

Spec: `docs/superpowers/specs/2026-11-26-vault-files-import-design.md`.

## Global Constraints

- Per-file cap: 2 GB = `2147483648` bytes (bucket `files`, `file_size_limit`).
- Storage key: `<member_id>/<workspace_id>/<vault-relative path>`, unsafe segments made ASCII
  with a hash suffix; safe set is `A–Z a–z 0–9 _ / ! - . * ' ( ) space & $ @ = ; : + , ?`.
- Only files at least one note mentions; `.md` files are never imported as files.
- Dot-folders and dot-files are skipped; notes over 1,000,000 bytes are not read.
- Home note: oldest mentioning hive note (by `created_at`, then path) among those that named
  the full vault path; else oldest mentioning note. Others become `file_references`.
- Re-run: same key and same size = already there; same key and other size = reported only;
  nothing is ever overwritten or deleted, except an object this run uploaded whose row insert
  failed, or an orphan object (in Storage, no row) being replaced.
- Sign in as the person (reuse `personSession`, `ownMembership`, `personCredentials` from
  `scripts/import-vault.mjs`); never an agent; no service-role key.
- The MCP server and browser upload limits (50 MB) do not change.
- Migrations only via `scripts/new-migration.sh <slug>`; never edit a shipped migration.
- Stage files by path; commit identity is pinned by `start-task.sh`; commit messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Done = `pnpm typecheck && pnpm lint && pnpm test && pnpm build` pass, then
  `scripts/finish-task.sh`.

## File structure

| File                                                | Responsibility                                     |
| --------------------------------------------------- | -------------------------------------------------- |
| `supabase/migrations/<stamp>_files_bucket_2gb.sql`  | Raise bucket limit                                 |
| `tests/files-bucket.test.mjs`                       | Bucket limit + person may insert file/reference    |
| `scripts/import-files/plan.mjs`                     | Walk, mentions, resolve, home, key, mime, plan     |
| `tests/import-files-plan.test.mjs`                  | Unit tests for `plan.mjs`                          |
| `scripts/import-files/store.mjs`                    | REST reads/writes, TUS upload, session refresh     |
| `tests/import-files-store.test.mjs`                 | Unit tests with a recording fake `fetch`           |
| `scripts/import-vault.mjs` (modify `personSession`) | Also return `refreshToken`, `expiresIn` if present |
| `scripts/import-files.mjs`                          | `importFiles()` + CLI `main()` + report printing   |
| `tests/import-files.test.mjs`                       | `importFiles()` against PGlite as the person       |
| `package.json` (modify)                             | `import:files` script                              |
| `docs/hosted-db-bringup.md` (modify)                | Runbook: project-wide upload limit, how to run     |

---

### Task A: Migration — bucket limit 2 GB, and the person's inserts proven

**Files:**

- Create: `supabase/migrations/<stamp>_files_bucket_2gb.sql` (via `scripts/new-migration.sh files_bucket_2gb`)
- Create: `tests/files-bucket.test.mjs`

**Interfaces:**

- Consumes: `setupHive()` from `tests/helpers/hive.mjs` (`as`, `person`, `addNote`, `members`,
  `ws`, `hive`, `agentFor`, `saveFile`).
- Produces: bucket `files` with `file_size_limit = 2147483648`.

- [ ] **Step 1: Write the failing test** — `tests/files-bucket.test.mjs`:

```js
// The files bucket takes files up to 2 GB, and a person (not only an agent)
// can store a file on their own note and reference it from another, which is
// what scripts/import-files.mjs does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupHive } from "./helpers/hive.mjs";

const h = await setupHive();
const dani = () => h.person("dani");

test("the files bucket allows files up to 2 GB", async () => {
  const r = await h.db.query(
    `select file_size_limit from storage.buckets where id = 'files'`,
  );
  assert.equal(Number(r.rows[0].file_size_limit), 2147483648);
});

test("a person stores a file on their own note and references it from another", async () => {
  const home = await h.addNote("dani", "fb home");
  const other = await h.addNote("dani", "fb other");
  const path = `${h.members.dani}/${h.ws.dani}/outputs/decks/Big deck.pptx`;
  await h.as(
    dani(),
    `insert into storage.objects (bucket_id, name) values ('files', $1)`,
    [path],
  );
  const [f] = await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, mime, size_bytes)
     values ($1, $2, $3, $4, $5, 'Big deck.pptx', null, 1500000000) returning id, kind`,
    [h.hive, h.members.dani, h.ws.dani, home.id, path],
  );
  assert.equal(f.kind, "slides");
  await h.as(
    dani(),
    `insert into public.file_references (file_id, note_id) values ($1, $2)`,
    [f.id, other.id],
  );
  const refs = await h.as(
    dani(),
    `select note_id from public.file_references where file_id = $1`,
    [f.id],
  );
  assert.deepEqual(
    refs.map((r) => r.note_id),
    [other.id],
  );
});

test("a person cannot home a file on someone else's note", async () => {
  const theirs = await h.addNote("ahmed", "fb ahmed");
  const path = `${h.members.dani}/${h.ws.dani}/outputs/x/y.pdf`;
  await h.as(
    dani(),
    `insert into storage.objects (bucket_id, name) values ('files', $1)`,
    [path],
  );
  await assert.rejects(
    h.as(
      dani(),
      `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name)
       values ($1, $2, $3, $4, $5, 'y.pdf')`,
      [h.hive, h.members.dani, h.ws.dani, theirs.id, path],
    ),
    /your own note/,
  );
});
```

Before writing the kind assertion, check `tests/fixtures/kind-cases.json` for the kind a
`.pptx` gets and use that exact value (expected `"slides"`; if the table says otherwise, use
the table's value).

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test tests/files-bucket.test.mjs`
Expected: the first test FAILS (`52428800 !== 2147483648`); the other two PASS. If either of
the other two fails, stop: a sharing rule refuses a person's insert, and the fix is a separate
migration plus a test in `tests/sharing-rules.test.mjs`, reported back before going on.

- [ ] **Step 3: Mint and write the migration**

Run: `scripts/new-migration.sh files_bucket_2gb`, then put in the new file:

```sql
-- Hive Mind: the files bucket takes files up to 2 GB.
-- The vault's decks and videos run to 1.5 GB (scripts/import-files.mjs). The
-- browser upload and the MCP server keep their own 50 MB limits; this only
-- raises the bucket's ceiling. On the hosted project the project-wide Storage
-- upload limit (dashboard, Storage settings) must be at least as high.
update storage.buckets set file_size_limit = 2147483648 where id = 'files';
```

- [ ] **Step 4: Run the tests**

Run: `node --test tests/files-bucket.test.mjs`
Expected: 3 pass.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/*_files_bucket_2gb.sql tests/files-bucket.test.mjs
git commit -m "feat(db): files bucket takes files up to 2 GB"
```

---

### Task B: `plan.mjs` — mentions, resolution, home notes, keys, the plan

**Files:**

- Create: `scripts/import-files/plan.mjs`
- Create: `tests/import-files-plan.test.mjs`

**Interfaces:**

- Consumes: `parseNote(raw, relPath)` from `scripts/import-vault.mjs` (returns
  `{ title, frontmatter, body }`).
- Produces (all exported from `scripts/import-files/plan.mjs`):
  - `MAX_FILE_BYTES = 2147483648`, `MAX_NOTE_BYTES = 1_000_000`
  - `walkVault(folder, { include = [], exclude = [] } = {})` →
    `{ notes: Array<{ path: string, body: string }>, files: Array<{ path: string, size: number }> }`
    (relative POSIX paths, sorted; notes over `MAX_NOTE_BYTES` left out; dot segments skipped;
    include/exclude apply to files only)
  - `fileIndex(files)` → `{ byPath: Map<lowerPath, path>, byName: Map<lowerName, path[]>, extensions: Set<string> }`
  - `findMentions(body)` → `Array<{ target: string, how: "wiki" | "link" }>`
  - `findPathMentions(body, notePath, index)` → `Array<string>` (resolved vault paths)
  - `resolveTarget(target, notePath, index)` →
    `{ status: "ok", path: string, full: boolean } | { status: "ambiguous", candidates: string[] } | { status: "missing" }`
  - `collectMentions(notes, index)` →
    `{ byFile: Map<path, Array<{ note: string, full: boolean }>>, ambiguous: Array<{ note, target, candidates }>, missing: Array<{ note, target }> }`
  - `chooseHome(mentions, hiveNotes)` where `hiveNotes: Map<path, { id, created_at }>` →
    `{ home: { note: string, id: string } | null, refs: Array<{ note: string, id: string }> }`
  - `storageKey(memberId, workspaceId, relPath)` → `string`
  - `mimeFor(name)` → `string | null`
  - `planFiles({ files, byFile, hiveNotes, existing, memberId, workspaceId, maxBytes = MAX_FILE_BYTES })`
    where `existing: Map<storage_path, { id, size_bytes, refs: Set<note_id> }>` →
    `Array<Action>`; `Action` is one of
    - `{ do: "upload", path, key, size, mime, name, homeId, refIds: string[] }`
    - `{ do: "add-refs", path, key, fileId, refIds: string[] }`
    - `{ do: "skip", path, reason: "already there" | "changed on disk" | "too big" | "no note in the hive", size }`

- [ ] **Step 1: Write the failing tests** — `tests/import-files-plan.test.mjs`:

```js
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
  assert.deepEqual(findPathMentions(body, "Sessions/n.md", index).sort(), [
    "outputs/decks/a.pptx",
    "outputs/proposals/Aldar/Aldar PSF V3.1.xlsx",
  ]);
});

test("findPathMentions resolves a path relative to the note's folder", () => {
  const index = idx(["Projects/X/assets/plan.pdf"]);
  assert.deepEqual(
    findPathMentions("see `assets/plan.pdf`", "Projects/X/note.md", index),
    ["Projects/X/assets/plan.pdf"],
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
  assert.match(a, /^m\/w\/x\/[A-Za-z0-9_ !\-.*'()&$@=;:+,?]+$/);
  assert.notEqual(a, b);
  assert.equal(a, storageKey("m", "w", "x/Price per m².pdf"));
  assert.ok(a.endsWith(".pdf"));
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
    ["m/w/b.pdf", { id: "fb", size_bytes: 10, refs: new Set() }],
    ["m/w/c.pdf", { id: "fc", size_bytes: 99, refs: new Set(["2"]) }],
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
      ["m/w/a.pdf", { id: "f", size_bytes: 10, refs: new Set(["2"]) }],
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
```

Note: `planFiles` returns actions sorted by `path`. Files that no note mentions produce no
action at all.

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/import-files-plan.test.mjs`
Expected: FAIL — `Cannot find module '../scripts/import-files/plan.mjs'`.

- [ ] **Step 3: Implement `scripts/import-files/plan.mjs`**

```js
// The pure half of the files import: which files the vault's notes mention,
// which note each file lives under, and where it is stored. No network here;
// scripts/import-files/store.mjs does the talking. Spec:
// docs/superpowers/specs/2026-11-26-vault-files-import-design.md
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { parseNote } from "../import-vault.mjs";

export const MAX_FILE_BYTES = 2147483648;
export const MAX_NOTE_BYTES = 1_000_000;

const lower = (s) => s.toLowerCase();
const clean = (p) =>
  p
    .replaceAll("\\", "/")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
const under = (rel, pattern) =>
  rel === pattern || rel.startsWith(`${pattern}/`);
const ext = (p) => {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(p);
  return m ? m[1].toLowerCase() : "";
};

// ------------------------------------------------------------------ walking

export function walkVault(folder, { include = [], exclude = [] } = {}) {
  const inc = include.map(clean).filter(Boolean);
  const exc = exclude.map(clean).filter(Boolean);
  const pick = (rel) => {
    const r = lower(rel);
    if (exc.some((p) => under(r, p))) return false;
    return inc.length === 0 || inc.some((p) => under(r, p));
  };
  const notes = [];
  const files = [];
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const full = join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(full, r);
      else if (!e.isFile()) continue;
      else if (/\.md$/i.test(e.name)) {
        if (statSync(full).size > MAX_NOTE_BYTES) continue;
        notes.push({
          path: r,
          body: parseNote(readFileSync(full, "utf8"), r).body,
        });
      } else if (pick(r)) files.push({ path: r, size: statSync(full).size });
    }
  };
  walk(folder, "");
  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return { notes: notes.sort(byPath), files: files.sort(byPath) };
}

// ------------------------------------------------------------------ index

export function fileIndex(files) {
  const byPath = new Map();
  const byName = new Map();
  const extensions = new Set();
  for (const { path } of files) {
    byPath.set(lower(path), path);
    const name = lower(posix.basename(path));
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(path);
    if (ext(path)) extensions.add(ext(path));
  }
  for (const list of byName.values()) list.sort();
  return { byPath, byName, extensions };
}

// ------------------------------------------------------------------ mentions

const WIKI = /!?\[\[([^\]\n]+?)\]\]/g;
const LINK = /!?\[[^\]\n]*\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;

const tidy = (raw) => {
  let t = raw.trim();
  if (t.startsWith("<") && t.endsWith(">")) t = t.slice(1, -1);
  t = t.split("|")[0].split("#")[0].trim();
  try {
    t = decodeURIComponent(t);
  } catch {
    // Not percent-encoded after all; keep it as written.
  }
  return t.replace(/^\.\//, "");
};
const isFileTarget = (t) =>
  t && !/^[a-z][a-z0-9+.-]*:/i.test(t) && ext(t) && ext(t) !== "md";

export function findMentions(body) {
  const out = [];
  for (const m of body.matchAll(WIKI)) {
    const t = tidy(m[1]);
    if (isFileTarget(t)) out.push({ target: t, how: "wiki" });
  }
  for (const m of body.matchAll(LINK)) {
    const t = tidy(m[1]);
    if (isFileTarget(t)) out.push({ target: t, how: "link" });
  }
  return out;
}

// A path written out in the text: find each ".ext" the vault has, then look
// back for the longest run that names a real file, vault-relative or relative
// to the note's folder. Only runs containing "/" count (spec, rule 3).
const STOP = new Set([
  "\n",
  "`",
  '"',
  "(",
  ")",
  "<",
  ">",
  "[",
  "]",
  "|",
  "*",
  "\t",
]);
export function findPathMentions(body, notePath, index) {
  if (index.extensions.size === 0) return [];
  const exts = [...index.extensions].map((e) =>
    e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  const re = new RegExp(`\\.(?:${exts.join("|")})(?![A-Za-z0-9])`, "gi");
  const dir = posix.dirname(notePath) === "." ? "" : posix.dirname(notePath);
  const found = new Set();
  for (const m of body.matchAll(re)) {
    const end = m.index + m[0].length;
    let best = null;
    for (let start = m.index - 1; start >= 0 && end - start <= 400; start--) {
      const ch = body[start];
      if (STOP.has(ch)) break;
      if (start > 0 && !(STOP.has(body[start - 1]) || body[start - 1] === " "))
        continue;
      const cand = body.slice(start, end).replace(/^\.\//, "");
      if (!cand.includes("/")) continue;
      const hit =
        index.byPath.get(lower(cand)) ??
        (dir ? index.byPath.get(lower(`${dir}/${cand}`)) : undefined);
      if (hit) best = hit;
    }
    if (best) found.add(best);
  }
  return [...found];
}

// ------------------------------------------------------------------ resolve

export function resolveTarget(target, notePath, index) {
  const dir = posix.dirname(notePath) === "." ? "" : posix.dirname(notePath);
  if (target.includes("/")) {
    const full = index.byPath.get(lower(target));
    if (full) return { status: "ok", path: full, full: true };
    const rel = dir
      ? index.byPath.get(lower(posix.normalize(`${dir}/${target}`)))
      : null;
    if (rel) return { status: "ok", path: rel, full: false };
  }
  const cands = index.byName.get(lower(posix.basename(target))) ?? [];
  const fitting = target.includes("/")
    ? cands.filter((c) => lower(c).endsWith(`/${lower(target)}`))
    : cands;
  if (fitting.length === 0) return { status: "missing" };
  if (fitting.length === 1)
    return { status: "ok", path: fitting[0], full: false };
  const here = fitting.filter(
    (c) => (posix.dirname(c) === "." ? "" : posix.dirname(c)) === dir,
  );
  if (here.length === 1) return { status: "ok", path: here[0], full: false };
  const depth = (p) => p.split("/").length;
  const min = Math.min(...fitting.map(depth));
  const shortest = fitting.filter((c) => depth(c) === min);
  if (shortest.length === 1)
    return { status: "ok", path: shortest[0], full: false };
  return { status: "ambiguous", candidates: fitting };
}

export function collectMentions(notes, index) {
  const byFile = new Map();
  const ambiguous = [];
  const missing = [];
  for (const n of notes) {
    const hits = new Map(); // file path -> full?
    const add = (path, full) =>
      hits.set(path, (hits.get(path) ?? false) || full);
    for (const m of findMentions(n.body)) {
      const r = resolveTarget(m.target, n.path, index);
      if (r.status === "ok") add(r.path, r.full);
      else if (r.status === "ambiguous")
        ambiguous.push({
          note: n.path,
          target: m.target,
          candidates: r.candidates,
        });
      else missing.push({ note: n.path, target: m.target });
    }
    for (const p of findPathMentions(n.body, n.path, index)) add(p, true);
    for (const [path, full] of hits) {
      if (!byFile.has(path)) byFile.set(path, []);
      byFile.get(path).push({ note: n.path, full });
    }
  }
  return { byFile, ambiguous, missing };
}

// ------------------------------------------------------------------ home

export function chooseHome(mentions, hiveNotes) {
  const inHive = mentions
    .filter((m) => hiveNotes.has(m.note))
    .map((m) => ({ ...m, ...hiveNotes.get(m.note) }))
    .sort((a, b) =>
      a.created_at < b.created_at
        ? -1
        : a.created_at > b.created_at
          ? 1
          : a.note < b.note
            ? -1
            : a.note > b.note
              ? 1
              : 0,
    );
  if (inHive.length === 0) return { home: null, refs: [] };
  const home = inHive.find((m) => m.full) ?? inHive[0];
  return {
    home: { note: home.note, id: home.id },
    refs: inHive
      .filter((m) => m !== home)
      .map((m) => ({ note: m.note, id: m.id })),
  };
}

// ------------------------------------------------------------------ key, mime

const SAFE = /^[A-Za-z0-9_ !\-.*'()&$@=;:+,?]+$/;
const asciiSegment = (seg) => {
  if (SAFE.test(seg)) return seg;
  const hash = createHash("sha256").update(seg).digest("hex").slice(0, 8);
  const dot = seg.lastIndexOf(".");
  const [stem, tail] =
    dot > 0 ? [seg.slice(0, dot), seg.slice(dot)] : [seg, ""];
  const fold = (s) =>
    s
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9_ !\-.*'()&$@=;:+,?]/g, "_");
  return `${fold(stem)}~${hash}${fold(tail)}`;
};
export function storageKey(memberId, workspaceId, relPath) {
  return [memberId, workspaceId, ...relPath.split("/").map(asciiSegment)].join(
    "/",
  );
}

const MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  csv: "text/csv",
  txt: "text/plain",
  html: "text/html",
  json: "application/json",
  zip: "application/zip",
  mp4: "video/mp4",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
};
export const mimeFor = (name) => MIME[ext(name)] ?? null;

// ------------------------------------------------------------------ plan

export function planFiles({
  files,
  byFile,
  hiveNotes,
  existing,
  memberId,
  workspaceId,
  maxBytes = MAX_FILE_BYTES,
}) {
  const actions = [];
  for (const f of files) {
    const mentions = byFile.get(f.path);
    if (!mentions) continue;
    const skip = (reason) =>
      actions.push({ do: "skip", path: f.path, reason, size: f.size });
    const { home, refs } = chooseHome(mentions, hiveNotes);
    if (!home) {
      skip("no note in the hive");
      continue;
    }
    if (f.size > maxBytes) {
      skip("too big");
      continue;
    }
    const key = storageKey(memberId, workspaceId, f.path);
    const had = existing.get(key);
    const refIds = refs.map((r) => r.id);
    if (had) {
      if (Number(had.size_bytes) !== f.size) {
        skip("changed on disk");
        continue;
      }
      const missingRefs = refIds.filter(
        (id) => !had.refs.has(id) && id !== home.id,
      );
      if (missingRefs.length)
        actions.push({
          do: "add-refs",
          path: f.path,
          key,
          fileId: had.id,
          refIds: missingRefs,
        });
      else skip("already there");
      continue;
    }
    actions.push({
      do: "upload",
      path: f.path,
      key,
      size: f.size,
      mime: mimeFor(f.path),
      name: posix.basename(f.path),
      homeId: home.id,
      refIds,
    });
  }
  return actions.sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
}
```

- [ ] **Step 4: Run the tests and make them pass**

Run: `node --test tests/import-files-plan.test.mjs`
Expected: all pass. Fix the implementation, not the tests, unless a test contradicts the spec.

- [ ] **Step 5: Format and commit**

```bash
npx prettier --write scripts/import-files/plan.mjs tests/import-files-plan.test.mjs
git add scripts/import-files/plan.mjs tests/import-files-plan.test.mjs
git commit -m "feat(import-files): find the files notes mention and pick their home note"
```

---

### Task C: `store.mjs` — REST, TUS upload, session refresh

**Files:**

- Create: `scripts/import-files/store.mjs`
- Create: `tests/import-files-store.test.mjs`
- Modify: `scripts/import-vault.mjs` — `personSession` (around line 343) also returns
  `refreshToken` and `expiresIn` when the answer has them.

**Interfaces:**

- Consumes: nothing from other tasks.
- Produces (exported from `scripts/import-files/store.mjs`):
  - `CHUNK_BYTES = 6 * 1024 * 1024`
  - `sessionKeeper({ url, anonKey, jwt, refreshToken, expiresIn, now = Date.now, fetchFn = fetch })`
    → `{ token(): Promise<string> }` (refreshes through
    `/auth/v1/token?grant_type=refresh_token` when under 5 minutes are left)
  - `restFileStore({ url, anonKey, session, memberId, hiveId, fetchFn = fetch, readChunk })`
    where `session` is a `sessionKeeper` and `readChunk(localPath, start, end) → Promise<Uint8Array>`
    (default reads from disk with `fs/promises` `open().read()`), returning:
    - `findWorkspace(name) → Promise<string | null>`
    - `listNotes(ws) → Promise<Array<{ id, path, created_at }>>`
    - `listFiles(ws) → Promise<Array<{ id, storage_path, size_bytes, refs: string[] }>>`
    - `upload({ key, localPath, size, mime }) → Promise<void>` (TUS; on "already exists"
      deletes the orphan object and tries once more, but only when `listFiles` has no row for it
      — the caller guarantees that by only uploading `do: "upload"` actions)
    - `removeObject(key) → Promise<void>`
    - `insertFile({ workspaceId, key, name, mime, size, homeId }) → Promise<string>` (file id)
    - `insertReferences(fileId, noteIds) → Promise<void>`

- [ ] **Step 1: Write the failing tests** — `tests/import-files-store.test.mjs`:

```js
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
    return new Response(
      typeof body === "string" ? body : JSON.stringify(body),
      { status, headers },
    );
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
```

Also extend `tests/import-vault.test.mjs` with one test:

```js
test("personSession also returns the refresh token and lifetime when given", async () => {
  const { fetchFn } = recording(200, {
    access_token: "session-jwt",
    refresh_token: "refresh-1",
    expires_in: 3600,
    user: { id: "user-1" },
  });
  const session = await personSession({ ...site, ...who }, fetchFn);
  assert.deepEqual(session, {
    jwt: "session-jwt",
    userId: "user-1",
    refreshToken: "refresh-1",
    expiresIn: 3600,
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/import-files-store.test.mjs tests/import-vault.test.mjs`
Expected: FAIL — module not found, and the new personSession test fails on the missing fields.

- [ ] **Step 3: Change `personSession` in `scripts/import-vault.mjs`**

Replace its final `return { jwt, userId };` with:

```js
return {
  jwt,
  userId,
  ...(typeof data.refresh_token === "string" && data.refresh_token
    ? { refreshToken: data.refresh_token }
    : {}),
  ...(Number.isFinite(data.expires_in) ? { expiresIn: data.expires_in } : {}),
};
```

(The existing `deepEqual` test sends neither field, so it still passes.)

- [ ] **Step 4: Implement `scripts/import-files/store.mjs`**

```js
// The files import, talking to the hive as one signed-in person: REST for
// rows, Storage's resumable (TUS) endpoint for the bytes. It decides nothing
// about permissions; the database refuses what the person may not do.
import { open } from "node:fs/promises";

export const CHUNK_BYTES = 6 * 1024 * 1024; // Supabase's TUS chunk size
const PAGE = 200;
const RETRIES = 5;

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
const q = encodeURIComponent;

async function detail(res) {
  const text = await res.text();
  try {
    return JSON.parse(text).message ?? text;
  } catch {
    return text;
  }
}

export function sessionKeeper({
  url,
  anonKey,
  jwt,
  refreshToken,
  expiresIn,
  now = Date.now,
  fetchFn = fetch,
}) {
  let token = jwt;
  let refresh = refreshToken;
  let expiresAt = expiresIn ? now() + expiresIn * 1000 : Infinity;
  return {
    async token() {
      if (refresh && expiresAt - now() < 5 * 60_000) {
        const res = await fetchFn(
          `${url}/auth/v1/token?grant_type=refresh_token`,
          {
            method: "POST",
            headers: { apikey: anonKey, "Content-Type": "application/json" },
            body: JSON.stringify({ refresh_token: refresh }),
            redirect: "error",
          },
        );
        if (!res.ok) throw new Error(`Session refresh failed (${res.status})`);
        const data = await res.json();
        token = data.access_token;
        refresh = data.refresh_token ?? refresh;
        expiresAt = now() + (data.expires_in ?? 3600) * 1000;
      }
      return token;
    },
  };
}

async function readFromDisk(localPath, start, end) {
  const fh = await open(localPath, "r");
  try {
    const buf = Buffer.alloc(end - start);
    await fh.read(buf, 0, end - start, start);
    return buf;
  } finally {
    await fh.close();
  }
}

export function restFileStore({
  url,
  anonKey,
  session,
  memberId,
  hiveId,
  fetchFn = fetch,
  readChunk = readFromDisk,
}) {
  const headers = async (extra = {}) => ({
    apikey: anonKey,
    Authorization: `Bearer ${await session.token()}`,
    ...extra,
  });
  const rest = async (path, { method = "GET", body, prefer } = {}) => {
    const res = await fetchFn(`${url}/rest/v1/${path}`, {
      method,
      headers: await headers({
        "Content-Type": "application/json",
        ...(prefer ? { Prefer: prefer } : {}),
      }),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${res.status} ${await detail(res)}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };
  const all = async (path, order) => {
    const rows = [];
    for (let offset = 0; ; offset += PAGE) {
      const page = await rest(
        `${path}&order=${order}&limit=${PAGE}&offset=${offset}`,
      );
      rows.push(...page);
      if (page.length < PAGE) return rows;
    }
  };

  const removeObject = async (key) => {
    const res = await fetchFn(`${url}/storage/v1/object/files`, {
      method: "DELETE",
      headers: await headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ prefixes: [key] }),
    });
    if (!res.ok)
      throw new Error(
        `Could not remove ${key}: ${res.status} ${await detail(res)}`,
      );
  };

  const create = async ({ key, size, mime }) =>
    fetchFn(`${url}/storage/v1/upload/resumable`, {
      method: "POST",
      headers: await headers({
        "Tus-Resumable": "1.0.0",
        "Upload-Length": String(size),
        "x-upsert": "false",
        "Upload-Metadata": [
          `bucketName ${b64("files")}`,
          `objectName ${b64(key)}`,
          `contentType ${b64(mime ?? "application/octet-stream")}`,
          `cacheControl ${b64("3600")}`,
        ].join(","),
      }),
    });

  async function upload({ key, localPath, size, mime }) {
    let res = await create({ key, size, mime });
    if (res.status === 409) {
      // An object with no row (an earlier run stopped between the two): the
      // caller only uploads keys that have no row, so it is ours to replace.
      await removeObject(key);
      res = await create({ key, size, mime });
    }
    if (res.status !== 201)
      throw new Error(
        `Upload of ${key} refused: ${res.status} ${await detail(res)}`,
      );
    const location = res.headers.get("Location");
    let offset = 0;
    let failures = 0;
    while (offset < size) {
      const end = Math.min(offset + CHUNK_BYTES, size);
      const chunk = await readChunk(localPath, offset, end);
      const patch = await fetchFn(location, {
        method: "PATCH",
        headers: await headers({
          "Tus-Resumable": "1.0.0",
          "Upload-Offset": String(offset),
          "Content-Type": "application/offset+octet-stream",
        }),
        body: chunk,
      }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }));
      if (patch.status === 204) {
        offset = Number(patch.headers.get("Upload-Offset"));
        failures = 0;
        continue;
      }
      if (++failures > RETRIES)
        throw new Error(
          `Upload of ${key} failed at byte ${offset}: ${patch.status}`,
        );
      const head = await fetchFn(location, {
        method: "HEAD",
        headers: await headers({ "Tus-Resumable": "1.0.0" }),
      });
      if (head.ok) offset = Number(head.headers.get("Upload-Offset"));
    }
  }

  return {
    async findWorkspace(name) {
      const rows = await rest(
        `workspaces?select=id&member_id=eq.${memberId}&name=eq.${q(name)}`,
      );
      return rows[0]?.id ?? null;
    },
    listNotes: (ws) =>
      all(`notes?select=id,path,created_at&workspace_id=eq.${ws}`, "path"),
    async listFiles(ws) {
      const rows = await all(
        `files?select=id,storage_path,size_bytes,file_references(note_id)&workspace_id=eq.${ws}&member_id=eq.${memberId}`,
        "storage_path",
      );
      return rows.map(({ file_references, ...r }) => ({
        ...r,
        refs: (file_references ?? []).map((x) => x.note_id),
      }));
    },
    upload,
    removeObject,
    async insertFile({ workspaceId, key, name, mime, size, homeId }) {
      const rows = await rest("files?select=id", {
        method: "POST",
        prefer: "return=representation",
        body: {
          hive_id: hiveId,
          member_id: memberId,
          workspace_id: workspaceId,
          note_id: homeId,
          storage_path: key,
          name,
          mime,
          size_bytes: size,
        },
      });
      return rows[0].id;
    },
    async insertReferences(fileId, noteIds) {
      if (!noteIds.length) return;
      await rest("file_references", {
        method: "POST",
        prefer: "return=minimal",
        body: noteIds.map((note_id) => ({ file_id: fileId, note_id })),
      });
    },
  };
}
```

Note on the orphan test: the second scripted answer is for the DELETE; the store does not read
its body. The test's DELETE answer `[200, [{ name: ... }]]` matches Storage's real reply.

- [ ] **Step 5: Run the tests and make them pass**

Run: `node --test tests/import-files-store.test.mjs tests/import-vault.test.mjs`
Expected: all pass.

- [ ] **Step 6: Format and commit**

```bash
npx prettier --write scripts/import-files/store.mjs tests/import-files-store.test.mjs scripts/import-vault.mjs tests/import-vault.test.mjs
git add scripts/import-files/store.mjs tests/import-files-store.test.mjs scripts/import-vault.mjs tests/import-vault.test.mjs
git commit -m "feat(import-files): store with resumable uploads and session refresh"
```

---

### Task D: `import-files.mjs` — run, report, CLI

**Files:**

- Create: `scripts/import-files.mjs`
- Create: `tests/import-files.test.mjs`
- Modify: `package.json` — add `"import:files": "node --env-file=.env scripts/import-files.mjs"`
  next to `import:vault`.
- Modify: `docs/hosted-db-bringup.md` — a short "Import a vault's files" section (below).

**Interfaces:**

- Consumes: everything Task B exports; `restFileStore`, `sessionKeeper` from Task C;
  `personSession`, `ownMembership`, `personCredentials` from `scripts/import-vault.mjs`.
- Produces: `importFiles({ folder, workspace, include, exclude, dryRun, concurrency, store, memberId, maxBytes })`
  → `Promise<Report>` where
  `Report = { uploaded: Array<{ path, size }>, refsAdded: Array<{ path, count }>, skipped: Array<{ path, reason, size }>, ambiguous: Array<{ note, target, candidates }>, missing: Array<{ note, target }>, failed: Array<{ path, error }>, bytes: number }`.
  The store passed in has the shape `restFileStore` returns.

- [ ] **Step 1: Write the failing test** — `tests/import-files.test.mjs`, against PGlite as the
      person, with a store that does the same writes as SQL (the Storage upload becomes an insert into
      the stubbed `storage.objects`):

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setupHive } from "./helpers/hive.mjs";
import { importFiles } from "../scripts/import-files.mjs";

const h = await setupHive();
const dani = () => h.person("dani");
const folder = mkdtempSync(join(tmpdir(), "vault-files-"));
const put = (rel, data) => {
  mkdirSync(dirname(join(folder, rel)), { recursive: true });
  writeFileSync(join(folder, rel), data);
};

// The note rows the import expects to find, written as dani at the given dates.
const note = async (path, body, created_at) => {
  put(path, body);
  const [r] = await h.as(
    dani(),
    `insert into public.notes (hive_id, member_id, workspace_id, path, title, body, created_at)
     values ($1, $2, $3, $4, $4, $5, $6) returning id`,
    [h.hive, h.members.dani, h.ws.dani, path, body, created_at],
  );
  return r.id;
};

const uploads = [];
const pgStore = {
  findWorkspace: async () => h.ws.dani,
  listNotes: (ws) =>
    h.as(
      dani(),
      `select id, path, created_at::text from public.notes where workspace_id = $1`,
      [ws],
    ),
  async listFiles(ws) {
    const rows = await h.as(
      dani(),
      `select f.id, f.storage_path, f.size_bytes,
              coalesce(array_agg(r.note_id) filter (where r.note_id is not null), '{}') as refs
         from public.files f left join public.file_references r on r.file_id = f.id
        where f.workspace_id = $1 group by f.id`,
      [ws],
    );
    return rows.map((r) => ({ ...r, refs: r.refs.map(String) }));
  },
  async upload({ key }) {
    if (key.includes("fail-upload")) throw new Error("network down");
    uploads.push(key);
    await h.as(
      dani(),
      `insert into storage.objects (bucket_id, name) values ('files', $1)`,
      [key],
    );
  },
  removeObject: (key) =>
    h.as(
      dani(),
      `delete from storage.objects where bucket_id = 'files' and name = $1`,
      [key],
    ),
  async insertFile({ workspaceId, key, name, mime, size, homeId }) {
    const [r] = await h.as(
      dani(),
      `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, mime, size_bytes)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [h.hive, h.members.dani, workspaceId, homeId, key, name, mime, size],
    );
    return r.id;
  },
  async insertReferences(fileId, noteIds) {
    for (const id of noteIds)
      await h.as(
        dani(),
        `insert into public.file_references (file_id, note_id) values ($1, $2)`,
        [fileId, id],
      );
  },
};

const run = (extra = {}) =>
  importFiles({
    folder,
    workspace: "Main",
    store: pgStore,
    memberId: h.members.dani,
    concurrency: 2,
    ...extra,
  });

let older, newer;
test("setup", async () => {
  put("out/deck.pptx", "pptx-bytes");
  put("out/fail-upload.pdf", "x");
  put("unmentioned.pdf", "x");
  older = await note(
    "a-old.md",
    "![[deck.pptx]] ![[fail-upload.pdf]] ![[gone.pdf]]",
    "2020-01-01",
  );
  newer = await note("b-new.md", "made `out/deck.pptx`", "2024-01-01");
});

test("a dry run writes nothing and reports what it would do", async () => {
  const r = await run({ dryRun: true });
  assert.deepEqual(
    r.uploaded.map((u) => u.path),
    ["out/deck.pptx", "out/fail-upload.pdf"],
  );
  assert.deepEqual(r.missing, [{ note: "a-old.md", target: "gone.pdf" }]);
  assert.equal(uploads.length, 0);
  const rows = await h.as(
    dani(),
    `select id from public.files where workspace_id = $1`,
    [h.ws.dani],
  );
  assert.equal(rows.length, 0);
});

test("the run uploads, homes on the full-path note, references the other", async () => {
  const r = await run();
  assert.deepEqual(
    r.uploaded.map((u) => u.path),
    ["out/deck.pptx"],
  );
  assert.deepEqual(
    r.failed.map((f) => f.path),
    ["out/fail-upload.pdf"],
  );
  assert.equal(r.bytes, 10);
  const [f] = await h.as(
    dani(),
    `select id, note_id, name, kind, size_bytes from public.files where name = 'deck.pptx'`,
  );
  assert.equal(f.note_id, newer); // full path named, though newer
  assert.equal(Number(f.size_bytes), 10);
  const refs = await h.as(
    dani(),
    `select note_id from public.file_references where file_id = $1`,
    [f.id],
  );
  assert.deepEqual(
    refs.map((x) => x.note_id),
    [older],
  );
  const failedRows = await h.as(
    dani(),
    `select id from public.files where name = 'fail-upload.pdf'`,
  );
  assert.equal(failedRows.length, 0); // a failed upload leaves no row
});

test("a second run uploads nothing new and adds a reference from a new note", async () => {
  await note("c-later.md", "also ![[deck.pptx]]", "2025-01-01");
  uploads.length = 0;
  const r = await run();
  assert.deepEqual(uploads, []); // fail-upload.pdf fails again, deck is already there
  assert.deepEqual(r.refsAdded, [{ path: "out/deck.pptx", count: 1 }]);
});

test("a row insert that fails removes the uploaded object again", async () => {
  put("out/other.pdf", "x");
  await note("d.md", "![[other.pdf]]", "2025-02-01");
  const broken = {
    ...pgStore,
    insertFile: async () => {
      throw new Error("refused");
    },
  };
  const r = await run({ store: broken });
  assert.deepEqual(r.failed.map((f) => f.path).sort(), [
    "out/fail-upload.pdf",
    "out/other.pdf",
  ]);
  const objs = await h.as(
    dani(),
    `select name from storage.objects where name like '%other.pdf'`,
  );
  assert.equal(objs.length, 0);
});
```

If `notes.created_at` cannot be set on insert by a person (a trigger may overwrite it), set
it with `h.db.query('update public.notes set created_at = $2 where id = $1', ...)` right after
the insert instead; `h.db` runs as the superuser in PGlite.

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/import-files.test.mjs`
Expected: FAIL — `Cannot find module '../scripts/import-files.mjs'`.

- [ ] **Step 3: Implement `scripts/import-files.mjs`**

```js
#!/usr/bin/env node
// Put the files a vault's notes mention into the hive's gallery.
//
//   node --env-file=.env scripts/import-files.mjs <folder> <workspace>
//        [--include <path>]... [--exclude <path>]... [--dry-run] [--json]
//        [--concurrency <n>]
//
// Each file a note mentions is uploaded once, under the note that first named
// its full path (else the oldest note that mentions it), and referenced from
// every other note that mentions it. Running it again uploads only what is new
// and adds references from notes written since. It never overwrites a file,
// never deletes one, and never sets sharing: everything arrives private.
// It signs in as a person, like scripts/import-vault.mjs. Spec:
// docs/superpowers/specs/2026-11-26-vault-files-import-design.md
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  collectMentions,
  fileIndex,
  MAX_FILE_BYTES,
  planFiles,
  walkVault,
} from "./import-files/plan.mjs";
import { restFileStore, sessionKeeper } from "./import-files/store.mjs";
import {
  ownMembership,
  personCredentials,
  personSession,
  terminalPrompts,
} from "./import-vault.mjs";

const message = (e) => (e instanceof Error ? e.message : String(e));

export async function importFiles({
  folder,
  workspace,
  include = [],
  exclude = [],
  dryRun = false,
  concurrency = 3,
  store,
  memberId,
  maxBytes = MAX_FILE_BYTES,
  onProgress = () => {},
}) {
  const { notes, files } = walkVault(folder, { include, exclude });
  const { byFile, ambiguous, missing } = collectMentions(
    notes,
    fileIndex(files),
  );

  const ws = await store.findWorkspace(workspace);
  if (!ws) throw new Error(`No workspace "${workspace}" of yours in this hive`);
  const hiveNotes = new Map(
    (await store.listNotes(ws)).map((n) => [
      n.path,
      { id: n.id, created_at: n.created_at },
    ]),
  );
  const existing = new Map(
    (await store.listFiles(ws)).map((f) => [
      f.storage_path,
      { ...f, refs: new Set(f.refs) },
    ]),
  );
  const actions = planFiles({
    files,
    byFile,
    hiveNotes,
    existing,
    memberId,
    workspaceId: ws,
    maxBytes,
  });

  const report = {
    uploaded: [],
    refsAdded: [],
    skipped: actions
      .filter((a) => a.do === "skip")
      .map(({ path, reason, size }) => ({ path, reason, size })),
    ambiguous,
    missing,
    failed: [],
    bytes: 0,
  };
  const work = actions.filter((a) => a.do !== "skip");
  if (dryRun) {
    for (const a of work)
      if (a.do === "upload") {
        report.uploaded.push({ path: a.path, size: a.size });
        report.bytes += a.size;
      } else report.refsAdded.push({ path: a.path, count: a.refIds.length });
    return report;
  }

  const one = async (a) => {
    if (a.do === "add-refs") {
      await store.insertReferences(a.fileId, a.refIds);
      report.refsAdded.push({ path: a.path, count: a.refIds.length });
      return;
    }
    await store.upload({
      key: a.key,
      localPath: join(folder, a.path),
      size: a.size,
      mime: a.mime,
    });
    let id;
    try {
      id = await store.insertFile({
        workspaceId: ws,
        key: a.key,
        name: a.name,
        mime: a.mime,
        size: a.size,
        homeId: a.homeId,
      });
    } catch (e) {
      await store.removeObject(a.key).catch(() => {});
      throw e;
    }
    await store.insertReferences(id, a.refIds);
    report.uploaded.push({ path: a.path, size: a.size });
    report.bytes += a.size;
  };

  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < work.length) {
      const a = work[next++];
      try {
        await one(a);
      } catch (e) {
        report.failed.push({ path: a.path, error: message(e) });
      }
      onProgress(++done, work.length, a.path);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  for (const k of ["uploaded", "refsAdded", "failed"])
    report[k].sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
  return report;
}

// ------------------------------------------------------------------ CLI

function parseArgs(argv) {
  const opts = {
    include: [],
    exclude: [],
    dryRun: false,
    json: false,
    concurrency: 3,
    rest: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--include") opts.include.push(argv[++i]);
    else if (a === "--exclude") opts.exclude.push(argv[++i]);
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--concurrency") opts.concurrency = Number(argv[++i]);
    else opts.rest.push(a);
  }
  if (opts.rest.length !== 2)
    throw new Error(
      "usage: import-files.mjs <folder> <workspace> [--include p]... [--exclude p]... [--dry-run] [--json] [--concurrency n]",
    );
  return opts;
}

const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;

async function main(argv) {
  const opts = parseArgs(argv);
  const [folder, workspace] = opts.rest;
  const site = {
    url: process.env.SUPABASE_URL,
    anonKey: process.env.SUPABASE_ANON_KEY,
  };
  if (!site.url || !site.anonKey)
    throw new Error("SUPABASE_URL and SUPABASE_ANON_KEY must be set (.env)");

  const prompts = terminalPrompts();
  let creds;
  try {
    creds = await personCredentials({
      env: process.env,
      isTTY: process.stdin.isTTY,
      ask: prompts.ask,
      askHidden: prompts.askHidden,
    });
  } finally {
    prompts.close?.();
    delete process.env.HIVE_PERSON_PASSWORD;
  }
  const signed = await personSession({ ...site, ...creds });
  const { hiveName, memberId, hiveId } = await ownMembership({
    ...site,
    ...signed,
  });
  console.error(`Importing files into hive "${hiveName}" as ${creds.email}`);

  const session = sessionKeeper({ ...site, ...signed });
  const store = restFileStore({ ...site, session, memberId, hiveId });
  const report = await importFiles({
    folder,
    workspace,
    include: opts.include,
    exclude: opts.exclude,
    dryRun: opts.dryRun,
    concurrency: opts.concurrency,
    store,
    memberId,
    onProgress: (i, n, p) =>
      process.stderr.write(`\r${i}/${n} ${p.slice(-60).padEnd(60)}`),
  });
  process.stderr.write("\n");

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const by = (r) => report.skipped.filter((s) => s.reason === r);
    console.log(
      `${opts.dryRun ? "Dry run, nothing written. Would have: " : ""}` +
        `${report.uploaded.length} uploaded (${mb(report.bytes)}), ` +
        `${report.refsAdded.length} given new references, ` +
        `${by("already there").length} already there, ${by("changed on disk").length} changed on disk, ` +
        `${by("too big").length} too big, ${by("no note in the hive").length} with no note in the hive, ` +
        `${report.ambiguous.length} ambiguous mentions, ${report.missing.length} missing, ` +
        `${report.failed.length} failed.`,
    );
    for (const s of report.skipped.filter((x) => x.reason !== "already there"))
      console.log(`  ${s.reason}: ${s.path} (${mb(s.size)})`);
    for (const a of report.ambiguous)
      console.log(
        `  ambiguous in ${a.note}: ${a.target} -> ${a.candidates.join(" | ")}`,
      );
    for (const m of report.missing)
      console.log(`  missing in ${m.note}: ${m.target}`);
    for (const f of report.failed)
      console.log(`  FAILED ${f.path}: ${f.error}`);
  }
  if (report.failed.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    await main(process.argv.slice(2));
  } catch (e) {
    console.error(message(e));
    process.exit(1);
  }
```

`terminalPrompts()` is the hidden-password helper in `scripts/import-vault.mjs`; add `export`
to its `function terminalPrompts()` line so this script can use it (the password is never
echoed). Add `scripts/import-vault.mjs` to this task's commit.

- [ ] **Step 4: Run the tests and make them pass**

Run: `node --test tests/import-files.test.mjs tests/import-files-plan.test.mjs tests/import-files-store.test.mjs tests/import-vault.test.mjs`
Expected: all pass.

- [ ] **Step 5: `package.json` and the runbook**

Add to `scripts` in `package.json`:

```json
"import:files": "node --env-file=.env scripts/import-files.mjs",
```

Add to `docs/hosted-db-bringup.md`, after the vault import section:

```markdown
## Import a vault's files

The files a vault's notes mention go into the gallery with
`pnpm import:files "<vault folder>" Main --dry-run` (report only), then without `--dry-run`.
It signs in as you (email and password, or `HIVE_PERSON_EMAIL` / `HIVE_PERSON_PASSWORD`),
uploads by resumable upload, and can be stopped and run again. Files up to 2 GB: the bucket
allows that since `files_bucket_2gb`, and the project-wide limit in the dashboard
(Storage → Settings → Upload file size limit) must be at least 2 GB too.
```

- [ ] **Step 6: Full gates, format, commit**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
Expected: all pass (run `npx prettier --write` on changed files first if lint fails).

```bash
git add scripts/import-files.mjs tests/import-files.test.mjs scripts/import-vault.mjs package.json docs/hosted-db-bringup.md
git commit -m "feat(import-files): import a vault's files into the gallery"
```

---

### Task E: Hosted project — migration, dry run, real run

Done by the orchestrator with Danijel, not by a subagent.

- [ ] **Step 1:** Apply the migration on `tokyttkztrkjvkaksdnh` through the Supabase MCP
      (`apply_migration`), then re-stamp its version in `supabase_migrations.schema_migrations` to
      the repo file's stamp (gotcha 04). Check:
      `select file_size_limit from storage.buckets where id = 'files'` → `2147483648`.
- [ ] **Step 2:** Danijel sets the project-wide upload limit to at least 2 GB in the dashboard
      (Storage → Settings).
- [ ] **Step 3:** Danijel runs
      `pnpm import:files "/Users/danijeljovanovic/Dev/DRA Vault/DRA (Drones, Robotics, AI)" Main --dry-run`
      and shares the summary line. Expect roughly 1,200 to upload and about 13 GB; read the
      ambiguous and missing lists together before the real run.
- [ ] **Step 4:** The real run (same command without `--dry-run`); re-run until `failed` is 0.
- [ ] **Step 5:** Check by SQL: files per `kind` in workspace Main; every imported file has a
      `note_id`; reference count; total `size_bytes`. Open the gallery and one note's files in the
      browser.
- [ ] **Step 6:** `scripts/finish-task.sh`, then `/wrapup` with a "How to test" section.

---

## Execution DAG

**Dependency graph** (from the Interfaces blocks):

- A depends on nothing.
- B depends on nothing (consumes only the existing `parseNote`).
- C depends on nothing.
- D depends on B (`walkVault`, `fileIndex`, `collectMentions`, `planFiles`, `MAX_FILE_BYTES`)
  and C (`restFileStore`, `sessionKeeper`, `personSession` returning `refreshToken`).
- E depends on A (bucket limit live) and D (the script).

**Parallel batches:**

1. Batch 1: **A, B, C** — three agents at once. B and C touch disjoint files; C also edits
   `scripts/import-vault.mjs` and `tests/import-vault.test.mjs`, which no other task in this
   batch touches. All three commit on `task/vault-files-import`; commits are serialized by the
   orchestrator (each agent commits only its own paths).
2. Batch 2: **D**.
3. Batch 3: **E** (with Danijel). Step 1 of E (the hosted migration) may run as soon as A is
   reviewed, ahead of D.

**Critical path:** B (or C) → D → E. A is off the critical path.

## Spec coverage notes

- The spec said "`files.mime` from the extension table already used by the MCP server"; that
  table is TypeScript inside `mcp/src/index.ts` and cannot be imported by a `.mjs` script, so
  `plan.mjs` carries its own table, the MCP one plus video, audio, webp and gif.
- The spec said an orphan object is replaced "with `x-upsert`". The bucket has no update policy
  (nobody overwrites), so an upsert would be refused; the store deletes the orphan and uploads
  again instead. The spec is corrected in the same commit as this plan.
- A run of 13 GB outlives a one-hour session; `sessionKeeper` refreshes it (not in the spec,
  needed for it to work).
