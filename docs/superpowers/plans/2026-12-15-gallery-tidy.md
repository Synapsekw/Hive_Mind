# Gallery Tidy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** The gallery browses by the vault's own folders with the deliverables in `outputs/`
first, dates each imported file by its modified date on disk, drops clutter for good, and opens
HTML decks, video, audio and Office files in place.

**Architecture:** One migration adds `source_path`, `file_date`, `preview_path` and a
trigger-kept `dated_at` to `files`, three new kinds, two person-only setters, a folder-count
function, and lets a preview object be read exactly when its file is. The import script
(`scripts/import-files.mjs`) gains prune, backfill, deliverables and preview modes; the planning
stays pure in `plan.mjs`, the bundler and LibreOffice converter are their own modules, network
stays in `store.mjs`. The web gallery gets a Vault tree and folder filter (Task C) and a viewer
for web pages (sandboxed `srcdoc` frame), video, audio and Office PDF copies (Task D), on top of
shared types prepared in Task A2.

**Tech Stack:** Postgres/Supabase (PGlite in tests), Node 22 ESM (`.mjs`, `node:test`), Next.js
16 + React 19 (`vitest`, Playwright), LibreOffice `soffice`, ffmpeg (only to make two tiny test
media files). No new dependencies.

Spec: `docs/superpowers/specs/2026-12-15-gallery-tidy-design.md`.

## Global Constraints

- Migrations only via `scripts/new-migration.sh gallery_tidy`; fill the printed file. Never
  hand-invent a version, never edit a shipped migration.
- `files.source_path`: vault-relative, exact; checked relative (no leading `/`), no `..` segment,
  at most 1,024 characters. Null for uploads.
- `files.file_date`: modified date on disk. Null for uploads; readers use
  `coalesce(file_date, created_at)` (kept in `files.dated_at` by a trigger, see Task A1).
- `files.preview_path`: under `<member_id>/<workspace_id>/.previews/` of the file's own member
  and workspace (this plan pins it to `.previews/<file id>.pdf|html`).
- New kinds: `web` (`html`, `htm`, mime `text/html`), `video` (`mp4`, `mov`, `webm`, `m4v`),
  `audio` (`mp3`, `m4a`, `wav`, `ogg`); `doc` also for `doc`, `rtf`; `slides` for `ppt`; `sheet`
  for `xls`. SQL (`file_kind`) and web (`web/src/gallery/kind.ts`) agree; both are tested
  against `tests/fixtures/kind-cases.json`.
- `file_set_source(p_file uuid, p_source text, p_date timestamptz)` and
  `file_set_preview(p_file uuid, p_path text)`: owner only, refused for an `agent_id` claim,
  an app pass, a self-hosted claim and no user.
- Index `files_source_path_idx` with `text_pattern_ops`, `where source_path is not null`.
- `gallery_vault_folders(...)` returns `(folder text, n bigint)`, counted under RLS.
- Sharing does not change: a preview copy is readable exactly when the original is.
- Skip list (always): `py sh bat command service conf yaml yml json js mjs css wasm map ttf otf
woff woff2 tgz gz zip rar 7z skill canvas`. Mentions of these are reported as "skipped"
  (reason `clutter`).
- `--prune` asks for the word `delete`, or takes `--yes-delete` for a non-interactive run.
- `--deliverables <folder>` (used as `--deliverables outputs`) extensions:
  `html htm pdf pptx ppt docx doc xlsx xls csv`; skip any path with a segment `_source`,
  `_superseded`, `node_modules`, `dist`, `build` or `assets`.
- Deliverable home note: oldest note (by `created_at`, then path) in the file's folder, else the
  nearest ancestor folder with a note, else the `Uploads` note.
- Office previews (`pptx ppt docx doc xlsx xls`): `soffice --headless --convert-to pdf`, images
  reduced to **150 dpi**, in a temporary folder, **5-minute timeout** per file.
- HTML bundler inlines `<script src>`, `<link rel=stylesheet>`, `<img src>`, `srcset`,
  `<source src>` and CSS `url()` as data URIs, resolved inside the file's folder; no copy when an
  asset is missing, a script is a module that imports others, or the result is over **60 MB**.
  Self-contained HTML needs no copy.
- Preview objects at `<member>/<workspace>/.previews/<file id>.pdf|html` (TUS, as files), then
  `file_set_preview`; a failure is reported with its reason and retried next run.
- `--dry-run` covers every mode and writes nothing.
- Viewer web frame: `<iframe sandbox="allow-scripts" srcdoc=…>`, sandbox **exactly**
  `allow-scripts` (never `allow-same-origin`, `allow-top-navigation`, `allow-popups`,
  `allow-forms`). Over **60 MB**: "Too big to preview" with Download. A Full screen button.
- Video/audio: `<video controls>` / `<audio controls>` on a short-lived signed URL.
- Office with `preview_path`: PDF viewer and first-page card thumbnail; the **25 MB** PDF limit
  applies to the copy. Without a copy: kind icon and Download. No screenshot thumbnails for web.
- Deleting a file also removes its preview object.
- CSP: change only what the `srcdoc` frame needs (expected: nothing).
- Sign in as the person for the import (reuse `personSession`, `ownMembership`,
  `personCredentials`, `terminalPrompts`); never an agent, never the service-role key.
- UI work: load the `frontend-design` skill, read `docs/ui-concept.md` and `docs/ui/` first;
  screenshot `/dev/gallery` states before changing them (look first). Colours only from tokens
  (`web/src/gallery/no-literals.test.ts`).
- Stage files by path (never `git add -A` / `.`); commit messages end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Before each commit run
  `pnpm exec prettier --write <the files you touched>` (lint is `prettier --check .`, which also
  checks `.html`).
- Done = `pnpm typecheck && pnpm lint && pnpm test && pnpm build` pass, then
  `scripts/finish-task.sh`.

## Performance and data-fetching budget (gallery)

- **First paint:** one page of files (201 rows, as today, now ordered by
  `(hive_id, dated_at desc, id desc)` on `files_hive_dated_idx`) plus **one** folder-count call
  (`gallery_vault_folders`, bounded by the hive, `limit 5000` folders), both in the loader's
  second wave, in parallel. No new wave.
- **A Vault folder click:** **one** request: the existing server-filter path with
  `source_path like '<folder>/%'` on `files_source_path_idx (hive_id, source_path
text_pattern_ops)`, 201 rows a page. Zero requests when the whole gallery is already loaded.
- **Inside a fully loaded folder:** kind chips, date chips, name search and sort: **zero**
  requests (client state over the loaded answer; the address changes by `replaceState`).
- **Opening the Vault tree's branches:** zero requests (client state).
- **Viewer:** one server action per opened file (a signed link), then one fetch of the bytes
  (web, PDF copy) or a streamed `<video>`/`<audio>` read with byte ranges. Nothing on hover.
- No interaction changes server data except Delete (one action: object(s), then row).

## File structure

| File                                                                                             | Task  | Responsibility                                                                    |
| ------------------------------------------------------------------------------------------------ | ----- | --------------------------------------------------------------------------------- |
| `supabase/migrations/<stamp>_gallery_tidy.sql`                                                   | A1    | Columns, kinds, setters, preview read rule, folder counts                         |
| `tests/gallery-tidy.test.mjs`                                                                    | A1    | Kinds, columns, setters, folder counts (PGlite)                                   |
| `tests/sharing-rules.test.mjs` (append)                                                          | A1    | A preview object is read exactly when its file is                                 |
| `tests/fixtures/kind-cases.json`                                                                 | A1    | Shared `(name, mime) → kind` table                                                |
| `web/src/gallery/types.ts`                                                                       | A1,A2 | `Kind` union (A1); file, filter, cursor, link shapes (A2)                         |
| `web/src/gallery/kind.ts`                                                                        | A1,A2 | Kind table and labels (A1); `WEB_VIEW_MAX`, `OFFICE` (A2)                         |
| `web/src/gallery/filters.ts`                                                                     | A2,C  | `dateOf`, `viewable`, kinds (A2); vault folder filter, sections (C)               |
| `web/src/app/gallery/load-gallery.ts`                                                            | A2,C  | Columns, `dated_at` order, preview thumb (A2); folder counts and vault filter (C) |
| `web/src/app/gallery/validate.ts`                                                                | A2,C  | Cursor `{at,id}` (A2); vault folder check (C)                                     |
| `web/src/gallery/fixture.ts`                                                                     | A2    | `fixtureVault`, cursor shape                                                      |
| `web/src/app/dev/gallery/{page.tsx,DevGallery.tsx}`                                              | A2    | `?vault=1`; split into the two files below                                        |
| `web/src/app/dev/gallery/answer-page.ts`                                                         | A2,C  | The dev page's `loadPage` (A2), vault filter (C)                                  |
| `web/src/app/dev/gallery/open-sample.ts`                                                         | A2,D  | The dev page's `openFile` (A2), web/video/audio/copies (D)                        |
| `web/src/gallery/vault-tree.ts`, `VaultTree.tsx`                                                 | C     | Tree from counts; the sidebar's Vault group                                       |
| `web/src/gallery/{Sidebar,Gallery}.tsx`, `useGalleryUrl.ts`, `text.ts`, `gallery.module.css`     | C     | Tree in sidebar, default view, sections, settled folder, dates                    |
| `web/e2e/gallery-vault.spec.ts`                                                                  | C     | Tree, folder request, zero-request narrowing                                      |
| `web/src/gallery/Viewer.tsx`, `FileCard.tsx`                                                     | D     | Web/media/copy stages; Office copy thumbnail                                      |
| `web/src/gallery/preview/{plan.ts,WebView.tsx,MediaView.tsx,fetchChecked.ts,preview.module.css}` | D     | What to fetch, the frame, the players, `web` check                                |
| `web/src/app/gallery/{write.ts,actions.ts}`                                                      | D     | Links for web/video/audio/copies; delete removes preview                          |
| `web/public/dev/{sample-page.html,sample.webm,sample.ogg}`, `samples.ts`                         | D     | Dev samples                                                                       |
| `web/src/next-config.test.ts` (append)                                                           | D     | CSP leaves `srcdoc` frames alone                                                  |
| `web/e2e/gallery-preview.spec.ts`                                                                | D     | Frame isolation, video plays, Office copy                                         |
| `scripts/import-files/plan.mjs`                                                                  | B1    | Skip list, deliverables, nearest home, backfill/prune plans, keys                 |
| `scripts/import-files/bundle.mjs`                                                                | B2    | HTML bundler                                                                      |
| `scripts/import-files/convert.mjs`                                                               | B2    | LibreOffice converter with timeout                                                |
| `scripts/import-files/store.mjs`                                                                 | B3    | New columns, delete, setters, Uploads note                                        |
| `scripts/import-files.mjs`                                                                       | B4    | Modes, previews, report, CLI flags                                                |
| `tests/import-files-{plan,bundle,convert,store,tidy}.test.mjs`, `tests/import-files.test.mjs`    | B1–B4 | Unit and PGlite tests                                                             |
| `docs/hosted-db-bringup.md` (modify)                                                             | B4    | Runbook: the new flags                                                            |

**Partition rule for the parallel batch {C, D}:** C and D never edit the same file. Everything
both need (types, kinds, `viewable`, the loader's file fields, the fixture, the dev page split)
lands in A2 first. D only _reads_ `filters.ts`, `gallery.module.css` and `types.ts`; C never
touches anything under `web/src/gallery/preview/`, `Viewer.tsx`, `FileCard.tsx`, `write.ts`,
`actions.ts`, `open-sample.ts` or `web/public/dev/`.

---

### Task A1: Migration `gallery_tidy`, database tests, the shared kind table

**Files:**

- Create: `supabase/migrations/<stamp>_gallery_tidy.sql` (via `scripts/new-migration.sh gallery_tidy`)
- Create: `tests/gallery-tidy.test.mjs`
- Modify: `tests/sharing-rules.test.mjs` (append one test at the very end of the file)
- Modify: `tests/fixtures/kind-cases.json`
- Modify: `web/src/gallery/types.ts:6-7` (the `Kind` union only)
- Modify: `web/src/gallery/kind.ts:11-43` (labels and tables only)

**Interfaces:**

- Consumes: `setupHive()` from `tests/helpers/hive.mjs` (`as`, `person`, `agentFor`, `addNote`,
  `members`, `ws`, `hive`); in `sharing-rules.test.mjs` its own `as`, `person`, `members`, `ws`,
  `upload`, `fileRow`, `filePath`, `noteId` helpers (lines 339-381).
- Produces:
  - Columns on `public.files`: `source_path text`, `file_date timestamptz`,
    `preview_path text`, `dated_at timestamptz not null` (= `coalesce(file_date, created_at)`,
    set by trigger `files_set_dated` on insert and update).
  - `public.file_set_source(p_file uuid, p_source text, p_date timestamptz) returns void`
  - `public.file_set_preview(p_file uuid, p_path text) returns void` (null clears)
  - `public.gallery_vault_folders(p_hive uuid) returns table (folder text, n bigint)`
  - Indexes `files_hive_dated_idx (hive_id, dated_at desc, id desc)`,
    `files_hive_kind_dated_idx (hive_id, kind, dated_at desc)`,
    `files_source_path_idx (hive_id, source_path text_pattern_ops) where source_path is not null`,
    unique `files_preview_path_idx (preview_path) where preview_path is not null`.
  - `public.can_read_file(name)` also true for a `preview_path` of a readable file.
  - Web: `Kind = "image" | "pdf" | "slides" | "sheet" | "doc" | "text" | "csv" | "web" | "video" | "audio" | "other"`;
    `KIND_LABEL.web = "Web"`, `.video = "Video"`, `.audio = "Audio"`; `fileKind()` matches SQL.

- [ ] **Step 1: Extend the shared kind table** — in `tests/fixtures/kind-cases.json` change the
      line `{ "name": "a.html", "mime": "text/html", "kind": "other" }` to `"kind": "web"` and add
      before the closing `]` (after the `a.pdf.html` line, adding the comma):

```json
  { "name": "a.htm", "mime": "text/html; charset=utf-8", "kind": "web" },
  { "name": "a.html", "mime": "application/octet-stream", "kind": "other" },
  { "name": "a.html", "mime": null, "kind": "other" },
  { "name": "a.mp4", "mime": null, "kind": "video" },
  { "name": "a.MOV", "mime": "video/quicktime", "kind": "video" },
  { "name": "a.webm", "mime": null, "kind": "video" },
  { "name": "a.m4v", "mime": null, "kind": "video" },
  { "name": "a.mp3", "mime": "audio/mpeg", "kind": "audio" },
  { "name": "a.m4a", "mime": null, "kind": "audio" },
  { "name": "a.wav", "mime": null, "kind": "audio" },
  { "name": "a.ogg", "mime": null, "kind": "audio" },
  { "name": "a.doc", "mime": null, "kind": "doc" },
  { "name": "a.rtf", "mime": null, "kind": "doc" },
  { "name": "a.ppt", "mime": null, "kind": "slides" },
  { "name": "a.xls", "mime": null, "kind": "sheet" }
```

- [ ] **Step 2: Write the failing database tests** — create `tests/gallery-tidy.test.mjs`:

```js
// Gallery tidy: where an imported file came from, its date on disk, its preview copy, the new
// kinds and the vault's folder counts. Spec:
// docs/superpowers/specs/2026-12-15-gallery-tidy-design.md
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupHive } from "./helpers/hive.mjs";

const h = await setupHive();
const dani = () => h.person("dani");
const home = (who) => `${h.members[who]}/${h.ws[who]}`;
let made = 0;

/** A stored object and its files row, inserted as a person: the import's way. */
async function put(
  name,
  { note = null, mime = null, source = null, date = null } = {},
) {
  const path = `${home("dani")}/tidy/${++made}/${name}`;
  await h.as(
    dani(),
    `insert into storage.objects (bucket_id, name) values ('files', $1)`,
    [path],
  );
  const [f] = await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, mime, size_bytes, source_path, file_date)
     values ($1, $2, $3, $4, $5, $6, $7, 10, $8, $9) returning id, kind`,
    [h.hive, h.members.dani, h.ws.dani, note, path, name, mime, source, date],
  );
  return f;
}
/** One value of dani's file, worked out by SQL (dates compared in the database). */
const value = async (id, expr) =>
  (
    await h.as(dani(), `select ${expr} as v from public.files where id = $1`, [
      id,
    ])
  )[0]?.v;

test("a web page needs text/html; video, audio and the older Office names go by extension", async () => {
  for (const [name, mime, kind] of [
    ["deck.html", "text/html", "web"],
    ["deck.htm", "text/html", "web"],
    ["page.html", "application/octet-stream", "other"],
    ["walk.mp4", null, "video"],
    ["clip.MOV", null, "video"],
    ["call.m4a", null, "audio"],
    ["memo.wav", null, "audio"],
    ["old.ppt", null, "slides"],
    ["old.xls", null, "sheet"],
    ["old.doc", null, "doc"],
    ["notes.rtf", null, "doc"],
  ])
    assert.equal((await put(name, { mime })).kind, kind, name);
});

test("a person's insert keeps where the file came from; dated_at is its date on disk, else its upload", async () => {
  const dated = await put("a.pdf", {
    mime: "application/pdf",
    source: "misc/a.pdf",
    date: "2024-03-01T10:00:00Z",
  });
  assert.equal(await value(dated.id, "source_path"), "misc/a.pdf");
  assert.equal(
    await value(dated.id, "dated_at = '2024-03-01T10:00:00Z'::timestamptz"),
    true,
  );
  const plain = await put("b.pdf", { mime: "application/pdf" });
  assert.equal(await value(plain.id, "dated_at = created_at"), true);
  assert.equal(await value(plain.id, "source_path"), null);
});

test("a source path is relative, has no '..' segment and is at most 1,024 characters", async () => {
  for (const bad of [
    "/abs/a.pdf",
    "a/../b.pdf",
    "../a.pdf",
    "a/..",
    "",
    "x".repeat(1025),
  ])
    await assert.rejects(
      put("bad.pdf", { source: bad }),
      /files_source_path_check/,
      JSON.stringify(bad.slice(0, 20)),
    );
  assert.ok(await put("ok.pdf", { source: "misc/a..b/c..d.pdf" }));
});

test("only the owner, as a person, sets source and date; an agent and a colleague are refused", async () => {
  const f = await put("c.pdf", { mime: "application/pdf" });
  const agent = await h.agentFor("dani");
  const call = (who, src, d) =>
    h.as(who, `select public.file_set_source($1, $2, $3)`, [f.id, src, d]);
  await assert.rejects(
    call(agent, "misc/c.pdf", "2023-01-01T00:00:00Z"),
    /only a person/,
  );
  await assert.rejects(
    call(h.person("ahmed"), "misc/c.pdf", "2023-01-01T00:00:00Z"),
    /no such file/,
  );
  await assert.rejects(
    call(dani(), "../c.pdf", null),
    /files_source_path_check/,
  );
  await call(dani(), "misc/c.pdf", "2023-01-01T00:00:00Z");
  assert.equal(await value(f.id, "source_path"), "misc/c.pdf");
  assert.equal(
    await value(f.id, "dated_at = '2023-01-01T00:00:00Z'::timestamptz"),
    true,
  );
  await call(dani(), "misc/c.pdf", "2023-01-01T00:00:00Z"); // the same again: no change
  await call(dani(), "misc/c.pdf", null);
  assert.equal(await value(f.id, "dated_at = created_at"), true);
});

test("a preview is the file's own .previews/<id>.pdf or .html; only the owner sets or clears it", async () => {
  const f = await put("deck.pptx");
  const other = await put("other.pptx");
  const agent = await h.agentFor("dani");
  const set = (who, p) =>
    h.as(who, `select public.file_set_preview($1, $2)`, [f.id, p]);
  const own = `${home("dani")}/.previews/${f.id}.pdf`;
  await assert.rejects(set(agent, own), /only a person/);
  await assert.rejects(set(h.person("ahmed"), own), /no such file/);
  for (const bad of [
    `${home("dani")}/.previews/${other.id}.pdf`,
    `${home("ahmed")}/.previews/${f.id}.pdf`,
    `${home("dani")}/previews/${f.id}.pdf`,
    `${home("dani")}/.previews/${f.id}.exe`,
    `${home("dani")}/.previews/x/../${f.id}.pdf`,
  ])
    await assert.rejects(set(dani(), bad), /own \.previews folder/, bad);
  await set(dani(), own);
  assert.equal(await value(f.id, "preview_path"), own);
  await set(dani(), null);
  assert.equal(await value(f.id, "preview_path"), null);
  const html = `${home("dani")}/.previews/${f.id}.html`;
  await set(dani(), html);
  assert.equal(await value(f.id, "preview_path"), html);
});

test("an insert cannot point preview_path anywhere but the file's own copy", async () => {
  const path = `${home("dani")}/tidy/forged.pptx`;
  await h.as(
    dani(),
    `insert into storage.objects (bucket_id, name) values ('files', $1)`,
    [path],
  );
  await assert.rejects(
    h.as(
      dani(),
      `insert into public.files (hive_id, member_id, workspace_id, storage_path, name, preview_path)
       values ($1, $2, $3, $4, 'forged.pptx', $5)`,
      [
        h.hive,
        h.members.dani,
        h.ws.dani,
        path,
        `${home("dani")}/.previews/00000000-0000-4000-8000-000000000000.pdf`,
      ],
    ),
    /files_preview_path_check/,
  );
});

test("vault folder counts: every folder of the files the caller may read, counted", async () => {
  const shared = await h.addNote("dani", "vf shared", { visibility: "group" });
  const priv = await h.addNote("dani", "vf private");
  await put("a.html", {
    mime: "text/html",
    note: priv.id,
    source: "vf/outputs/decks/a.html",
  });
  await put("b.pdf", { note: priv.id, source: "vf/outputs/decks/Aldar/b.pdf" });
  await put("c.pdf", { note: priv.id, source: "vf/sources/zain/c.pdf" });
  await put("p.pdf", { note: shared.id, source: "vf/outputs/proposals/p.pdf" });
  await put("top.pdf", { note: shared.id, source: "top.pdf" }); // the vault's top: no folder
  const counts = async (who) =>
    Object.fromEntries(
      (
        await h.as(
          who,
          `select folder, n from public.gallery_vault_folders($1)`,
          [h.hive],
        )
      )
        .filter((r) => r.folder === "vf" || r.folder.startsWith("vf/"))
        .map((r) => [r.folder, Number(r.n)]),
    );
  assert.deepEqual(await counts(dani()), {
    vf: 4,
    "vf/outputs": 3,
    "vf/outputs/decks": 2,
    "vf/outputs/decks/Aldar": 1,
    "vf/outputs/proposals": 1,
    "vf/sources": 1,
    "vf/sources/zain": 1,
  });
  assert.deepEqual(await counts(h.person("ahmed")), {
    vf: 1,
    "vf/outputs": 1,
    "vf/outputs/proposals": 1,
  });
  assert.deepEqual(await counts(h.person("outsider")), {});
  const all = await h.as(
    dani(),
    `select folder from public.gallery_vault_folders($1)`,
    [h.hive],
  );
  assert.ok(all.every((r) => r.folder !== "" && r.folder !== "top.pdf"));
});
```

- [ ] **Step 3: Write the failing sharing test** — append at the very end of
      `tests/sharing-rules.test.mjs` (after the last test, so no earlier test's stored-object list
      changes):

```js
// ------------------------------------------------------------ preview copies
// A preview copy (an Office file's PDF, a bundled web page) lives at
// <member>/<workspace>/.previews/<file id>.<ext>. It is read exactly when its file is: by
// whoever may read the file's home note, and otherwise only by its owner.

test("a preview copy is read exactly when its file is", async () => {
  const original = filePath("dani", "deck-with-copy.pptx");
  await upload(person("dani"), original);
  const [f] = await fileRow(person("dani"), "dani", original, {
    note: await noteId("dani private"),
  });
  const copy = `${members.dani}/${ws.dani}/.previews/${f.id}.pdf`;
  await upload(person("dani"), copy);
  await as(person("dani"), `select public.file_set_preview($1, $2)`, [
    f.id,
    copy,
  ]);
  const sees = async (who, name) =>
    (
      await as(
        who === null ? null : person(who),
        `select name from storage.objects where name = $1`,
        [name],
      )
    ).length === 1;

  assert.equal(await sees("dani", copy), true);
  assert.equal(await sees("sara", copy), false); // the home note is private
  await as(person("dani"), `select public.file_set_home($1, $2)`, [
    f.id,
    await noteId("dani group"),
  ]);
  assert.equal(await sees("sara", copy), true);
  assert.equal(await sees("outsider", copy), false);
  assert.equal(await sees(null, copy), false);

  // An object in .previews that no file names stays its owner's alone.
  const stray = `${members.dani}/${ws.dani}/.previews/00000000-0000-4000-8000-000000000000.pdf`;
  await upload(person("dani"), stray);
  assert.equal(await sees("dani", stray), true);
  assert.equal(await sees("sara", stray), false);

  // Clearing the preview takes the copy out of reach again.
  await as(person("dani"), `select public.file_set_preview($1, null)`, [f.id]);
  assert.equal(await sees("sara", copy), false);
});
```

- [ ] **Step 4: Run the tests to verify they fail**

Run: `node --test tests/gallery-tidy.test.mjs tests/file-links.test.mjs`
Expected: FAIL — `column "source_path" of relation "files" does not exist`, and the kind table
case `a.html text/html` fails in `file-links.test.mjs` (`other !== web`).

Run: `node --test --test-name-pattern="preview copy" tests/sharing-rules.test.mjs`
Expected: FAIL — `function public.file_set_preview(uuid, unknown) does not exist`.

- [ ] **Step 5: Mint the migration**

Run: `scripts/new-migration.sh gallery_tidy`
Expected: it prints `supabase/migrations/<stamp>_gallery_tidy.sql`. Fill that printed file
(never rename it, never type a stamp by hand) with:

```sql
-- <the file name the script printed>
-- Version minted by scripts/new-migration.sh (real UTC stamp). Do not hand-edit
-- the version, and never edit a migration that has shipped.
--
-- What this migration does (docs/superpowers/specs/2026-12-15-gallery-tidy-design.md):
--   - files.source_path: the vault-relative path of an imported file, exact. Null for uploads.
--   - files.file_date: its modified date on disk. Null for uploads.
--   - files.preview_path: the storage key of its preview copy, always
--     <member>/<workspace>/.previews/<file id>.pdf|html of the file itself.
--   - files.dated_at: coalesce(file_date, created_at), kept by a trigger (not a generated
--     column: hive_frozen compares to_jsonb(OLD) and to_jsonb(NEW) in a before-trigger, where a
--     generated column is not computed yet; see 20261124184944_file_links.sql). The gallery
--     orders and pages on it.
--   - file_kind knows web (html, htm as text/html), video and audio, and doc/rtf, ppt, xls. The
--     stored kind of every existing row is worked out again.
--   - file_set_source, file_set_preview: the file's owner, as a person, sets them. Security
--     definer like file_set_home: there is no update policy on files, so an invoker function
--     could not write; each checks the owner and the caller itself.
--   - can_read_file: a preview object is read exactly when its file is. This widens no one's
--     reach: the copy follows the same files row (files_select) as the original.
--   - gallery_vault_folders: every folder prefix of the visible files' source_path in a hive,
--     with how many files sit at or below it, under the caller's row-level security.

-- ------------------------------------------------------------------ kinds

create or replace function public.file_kind(p_name text, p_mime text) returns text
language sql immutable set search_path = '' as $$
  select case
    when ext in ('png') then case when m = 'image/png' then 'image' else 'other' end
    when ext in ('jpg', 'jpeg') then case when m = 'image/jpeg' then 'image' else 'other' end
    when ext = 'gif' then case when m = 'image/gif' then 'image' else 'other' end
    when ext = 'webp' then case when m = 'image/webp' then 'image' else 'other' end
    when ext = 'avif' then case when m = 'image/avif' then 'image' else 'other' end
    when ext = 'pdf' then case when m = 'application/pdf' then 'pdf' else 'other' end
    when ext in ('md', 'txt') then case when m in ('text/markdown', 'text/plain') then 'text' else 'other' end
    when ext = 'csv' then case when m in ('text/csv', 'text/plain') then 'csv' else 'other' end
    when ext in ('html', 'htm') then case when m = 'text/html' then 'web' else 'other' end
    when ext in ('pptx', 'ppt') then 'slides'
    when ext in ('xlsx', 'xls') then 'sheet'
    when ext in ('docx', 'doc', 'rtf') then 'doc'
    when ext in ('mp4', 'mov', 'webm', 'm4v') then 'video'
    when ext in ('mp3', 'm4a', 'wav', 'ogg') then 'audio'
    else 'other'
  end
  from (select lower(substring(coalesce(p_name, '') from '\.([^./]+)$')) as ext,
               lower(btrim(split_part(coalesce(p_mime, ''), ';', 1))) as m) x
$$;

-- ------------------------------------------------------------------ columns

alter table public.files
  add column source_path text,
  add column file_date timestamptz,
  add column preview_path text,
  add column dated_at timestamptz;

alter table public.files
  add constraint files_source_path_check check (
    source_path is null or (
      char_length(source_path) between 1 and 1024
      and left(source_path, 1) <> '/'
      and source_path !~ '(^|/)\.\.(/|$)')),
  add constraint files_preview_path_check check (
    preview_path is null
    or preview_path ~ ('^' || member_id::text || '/' || workspace_id::text
                       || '/\.previews/' || id::text || '\.(pdf|html)$'));

-- By name it fires after files_keep_date (which settles created_at) and before zz_hive_frozen.
create function public.files_set_dated() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.dated_at := coalesce(new.file_date, new.created_at);
  return new;
end
$$;
create trigger files_set_dated before insert or update on public.files
  for each row execute function public.files_set_dated();
revoke all on function public.files_set_dated() from public, anon, authenticated;

-- The kind of every row again, and dated_at through the trigger above. As in file_links, the
-- freeze trigger is off for this one update only, in this transaction.
alter table public.files disable trigger zz_hive_frozen;
update public.files set kind = public.file_kind(name, mime);
alter table public.files enable trigger zz_hive_frozen;
alter table public.files alter column dated_at set not null;

-- ------------------------------------------------------------------ indexes

create index files_hive_dated_idx on public.files (hive_id, dated_at desc, id desc);
drop index public.files_hive_kind_idx;
create index files_hive_kind_dated_idx on public.files (hive_id, kind, dated_at desc);
create index files_source_path_idx on public.files (hive_id, source_path text_pattern_ops)
  where source_path is not null;
create unique index files_preview_path_idx on public.files (preview_path)
  where preview_path is not null;

-- ------------------------------------------------------------------ setters

create function public.file_set_source(p_file uuid, p_source text, p_date timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  f public.files;
begin
  if public.jwt_oauth_client() is not null then
    raise exception 'an app pass cannot do this';
  end if;
  if public.jwt_agent_id() is not null
     or public.jwt_is_self_hosted() or (select auth.uid()) is null then
    raise exception 'only a person says where a file came from';
  end if;
  select * into f from public.files
   where id = p_file and member_id in (select public.my_member_ids());
  if not found then raise exception 'no such file'; end if;
  if f.source_path is not distinct from p_source
     and f.file_date is not distinct from p_date then
    return;
  end if;
  update public.files set source_path = p_source, file_date = p_date where id = f.id;
end
$$;
revoke all on function public.file_set_source(uuid, text, timestamptz) from public, anon;
grant execute on function public.file_set_source(uuid, text, timestamptz) to authenticated;

create function public.file_set_preview(p_file uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f public.files;
begin
  if public.jwt_oauth_client() is not null then
    raise exception 'an app pass cannot do this';
  end if;
  if public.jwt_agent_id() is not null
     or public.jwt_is_self_hosted() or (select auth.uid()) is null then
    raise exception 'only a person sets a file''s preview';
  end if;
  select * into f from public.files
   where id = p_file and member_id in (select public.my_member_ids());
  if not found then raise exception 'no such file'; end if;
  if p_path is not null and p_path !~ ('^' || f.member_id::text || '/' || f.workspace_id::text
                                       || '/\.previews/' || f.id::text || '\.(pdf|html)$') then
    raise exception 'a preview lives in the file''s own .previews folder';
  end if;
  if f.preview_path is not distinct from p_path then return; end if;
  update public.files set preview_path = p_path where id = f.id;
end
$$;
revoke all on function public.file_set_preview(uuid, text) from public, anon;
grant execute on function public.file_set_preview(uuid, text) to authenticated;

-- ------------------------------------------------------------------ reading a copy

-- Not security definer on purpose (as before): both lookups in public.files run under the
-- caller's own row-level security, so a copy follows its file's home note.
create or replace function public.can_read_file(p_name text) returns boolean
language sql stable set search_path = '' as $$
  select (public.owns_file_path(p_name) and not public.jwt_is_self_hosted())
      or exists (select 1 from public.files f where f.storage_path = p_name)
      or exists (select 1 from public.files f where f.preview_path = p_name)
$$;

-- ------------------------------------------------------------------ folder counts

-- Invoker (the default): only files the caller may read are counted. A file at the vault's top
-- has no folder. Bounded by the hive and by 5000 folders.
create function public.gallery_vault_folders(p_hive uuid)
returns table (folder text, n bigint)
language sql stable set search_path = '' as $$
  select p.folder, count(*)::bigint as n
    from public.files f
    cross join lateral (
      select array_to_string((string_to_array(f.source_path, '/'))[1:i], '/') as folder
        from generate_series(1, cardinality(string_to_array(f.source_path, '/')) - 1) as i
    ) p
   where f.hive_id = p_hive and f.source_path is not null
   group by p.folder
   order by p.folder
   limit 5000
$$;
revoke all on function public.gallery_vault_folders(uuid) from public, anon;
grant execute on function public.gallery_vault_folders(uuid) to authenticated;
```

- [ ] **Step 6: Run the database tests**

Run: `node --test tests/gallery-tidy.test.mjs tests/file-links.test.mjs tests/files-bucket.test.mjs`
Expected: all pass.
Run: `node --test tests/sharing-rules.test.mjs`
Expected: all pass, including "a preview copy is read exactly when its file is".
Run: `node --test "tests/**/*.test.mjs"`
Expected: all pass (the hive deletion, sync and import tests must not notice the new columns).

- [ ] **Step 7: The web side of the same kind table** — `web/src/gallery/types.ts`, replace the
      `Kind` type with:

```ts
export type Kind =
  | "image"
  | "pdf"
  | "slides"
  | "sheet"
  | "doc"
  | "text"
  | "csv"
  | "web"
  | "video"
  | "audio"
  | "other";
```

In `web/src/gallery/kind.ts`, replace `KIND_LABEL`, `CHECKED` and `BY_NAME` with:

```ts
export const KIND_LABEL: Record<Kind, string> = {
  pdf: "PDF",
  image: "Images",
  slides: "Slides",
  sheet: "Sheets",
  doc: "Documents",
  text: "Text",
  csv: "CSV",
  web: "Web",
  video: "Video",
  audio: "Audio",
  other: "Other",
};

/** Kinds whose declared type must agree with the extension. */
const CHECKED = new Map<string, [Kind, string[]]>([
  ["png", ["image", ["image/png"]]],
  ["jpg", ["image", ["image/jpeg"]]],
  ["jpeg", ["image", ["image/jpeg"]]],
  ["gif", ["image", ["image/gif"]]],
  ["webp", ["image", ["image/webp"]]],
  ["avif", ["image", ["image/avif"]]],
  ["pdf", ["pdf", ["application/pdf"]]],
  ["md", ["text", ["text/markdown", "text/plain"]]],
  ["txt", ["text", ["text/markdown", "text/plain"]]],
  ["csv", ["csv", ["text/csv", "text/plain"]]],
  // A page only when it was declared one: a browser upload of .html is stored as bytes
  // (mime.ts), so it stays "other" and is only ever downloaded.
  ["html", ["web", ["text/html"]]],
  ["htm", ["web", ["text/html"]]],
]);
/** Kinds the extension alone decides. */
const BY_NAME = new Map<string, Kind>([
  ["pptx", "slides"],
  ["ppt", "slides"],
  ["xlsx", "sheet"],
  ["xls", "sheet"],
  ["docx", "doc"],
  ["doc", "doc"],
  ["rtf", "doc"],
  ["mp4", "video"],
  ["mov", "video"],
  ["webm", "video"],
  ["m4v", "video"],
  ["mp3", "audio"],
  ["m4a", "audio"],
  ["wav", "audio"],
  ["ogg", "audio"],
]);
```

- [ ] **Step 8: Run the web tests**

Run: `pnpm --filter @hive-mind/web test src/gallery/kind.test.ts`
Expected: PASS (every case of the shared table, including the new ones).
Run: `pnpm typecheck && pnpm --filter @hive-mind/web test`
Expected: PASS. (Until A2, the loader shows the three new kinds as "other"; nothing else reads
them yet.)

- [ ] **Step 9: Commit**

```bash
pnpm exec prettier --write tests/gallery-tidy.test.mjs tests/sharing-rules.test.mjs tests/fixtures/kind-cases.json web/src/gallery/types.ts web/src/gallery/kind.ts
git status
git add supabase/migrations/*_gallery_tidy.sql tests/gallery-tidy.test.mjs tests/sharing-rules.test.mjs tests/fixtures/kind-cases.json web/src/gallery/types.ts web/src/gallery/kind.ts
git commit -m "feat(db): files keep their vault path, date on disk and preview copy

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task A2: Shared web groundwork — file fields, dates, viewable kinds, fixture, dev page split

Everything C and D both need, so they can run in parallel without touching the same file.

**Files:**

- Modify: `web/src/gallery/types.ts` (`GalleryFile`, `ServerFilter`, `Cursor`, `GalleryData`,
  `OpenLink`, `GalleryActions.openFile`)
- Modify: `web/src/gallery/kind.ts` (add `WEB_VIEW_MAX`, `OFFICE`)
- Modify: `web/src/gallery/filters.ts:17-26` (kinds), `:137-166` (`applyFilters` date),
  `:214-225` (`toServerFilter`), `:244-251` (`viewable`); add `dateOf`
- Modify: `web/src/app/gallery/load-gallery.ts:29-30,46-66,108-147,255-284,306-329,443-446`
- Modify: `web/src/app/gallery/validate.ts:12-37,90-116`
- Modify: `web/src/gallery/fixture.ts` (add `fixtureVault`; `next` cursor shape)
- Create: `web/src/app/dev/gallery/answer-page.ts`, `web/src/app/dev/gallery/open-sample.ts`
- Modify: `web/src/app/dev/gallery/DevGallery.tsx`, `web/src/app/dev/gallery/page.tsx`
- Modify: `web/e2e/gallery.spec.ts:991-998` (cursor shape)
- Test: `web/src/app/gallery/load-gallery.test.ts`, `validate.test.ts`, `upload.test.ts`,
  `web/src/gallery/filters.test.ts`, `fixture.test.ts`

**Interfaces:**

- Consumes: `Kind` and `KIND_LABEL` from A1; columns `source_path`, `dated_at`, `preview_path`.
- Produces (C and D build on exactly these):
  - `types.ts`:
    - `GalleryFile` gains `date?: string` (ISO; `dated_at`), `vaultDir?: string | null`
      (folder part of `source_path`, `""` at the vault's top, null/absent for others),
      `preview?: "pdf" | "html" | null` (kind of the preview copy; its path never leaves the server)
    - `ServerFilter` gains `vault: string | null` (a vault folder, e.g. `"outputs/decks"`)
    - `Cursor = { at: string; id: string }` (`at` = `dated_at` as the database wrote it)
    - `VaultFolderCount = { folder: string; n: number }`; `GalleryData.vaultFolders?: VaultFolderCount[]`
    - `OpenLink = { url: string; kind: Kind; copy?: "pdf" | "html" }`;
      `GalleryActions.openFile(id: string): Promise<OpenLink | null>`
  - `kind.ts`: `WEB_VIEW_MAX = 60 * 1024 * 1024`; `OFFICE: ReadonlySet<Kind>` = slides, doc, sheet
  - `filters.ts`: `dateOf(f: GalleryFile): string`; `viewable(f)` true for image, text, csv,
    web, video, audio, PDF ≤ 25 MB, Office with `preview === "pdf"`
  - `load-gallery.ts`: `FILE_COLUMNS` adds `source_path,dated_at,preview_path`;
    `previewOf(r): "pdf" | "html" | null`; `vaultDirOf(r): string | null`;
    `thumbPath(r): string | null`; pages ordered and keyed on `dated_at`; `NO_FILTER.vault = null`
  - `fixture.ts`: `fixtureVault(now): { files: GalleryFile[]; folders: VaultFolderCount[] }`
  - `answer-page.ts`: `answerPage(all, sessions, filter, cursor, now): GalleryPage`
  - `open-sample.ts`: `openSample(file, { fail, mislabel }): Promise<OpenLink | null>`,
    `PIXEL: string`
  - dev page: `/dev/gallery?vault=1` adds the vault fixture and its folder counts

- [ ] **Step 1: Look first** — run `pnpm dev:web`, open `http://localhost:3000/dev/gallery` and
      `http://localhost:3000/dev/gallery?view=grid`, take a screenshot of each (keep them for C and
      D's before/after). No code yet.

- [ ] **Step 2: Types** — in `web/src/gallery/types.ts` add to `GalleryFile` after
      `folders: string[];`:

```ts
  /** The date the gallery shows and sorts by: a vault file's modified date on disk, else when it
   * was saved (files.dated_at). Absent on older shapes: read it through `dateOf`. */
  date?: string;
  /** The vault folder an imported file sits in ("outputs/decks/Aldar", "" at the vault's top);
   * null or absent for a file that did not come from a vault import. */
  vaultDir?: string | null;
  /** What its preview copy is, when the import made one. The copy's place never leaves the
   * server. */
  preview?: "pdf" | "html" | null;
```

Add to `ServerFilter` after `folder`:

```ts
/** A folder of the vault ("outputs/decks"): the files imported from it or below it. */
vault: string | null;
```

Replace `export type Cursor = { created_at: string; id: string };` with:

```ts
/** Where the next page starts: the last file's `dated_at`, exactly as the database wrote it. */
export type Cursor = { at: string; id: string };
/** A folder of the vault and how many readable files sit at or below it. */
export type VaultFolderCount = { folder: string; n: number };
/** A link the viewer may show; `copy` says it is the preview copy, not the file itself. */
export type OpenLink = { url: string; kind: Kind; copy?: "pdf" | "html" };
```

In `GalleryData` add `vaultFolders?: VaultFolderCount[];` and in `GalleryActions` replace the
`openFile` line with `openFile(id: string): Promise<OpenLink | null>;`.

- [ ] **Step 3: Kinds and limits** — append to `web/src/gallery/kind.ts`:

```ts
/** The largest web page the viewer shows, original or copy. */
export const WEB_VIEW_MAX = 60 * 1024 * 1024;
/** Kinds whose preview is a PDF copy made at import. */
export const OFFICE: ReadonlySet<Kind> = new Set<Kind>([
  "slides",
  "doc",
  "sheet",
]);
```

And to `kind.test.ts`'s "the caps" test add `expect(WEB_VIEW_MAX).toBe(60 * 1024 * 1024);`
(import it).

- [ ] **Step 4: Write the failing filter tests** — append to `web/src/gallery/filters.test.ts`
      (add `dateOf` and `viewable` to its import from `./filters`):

```ts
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
  it("opens web pages, video, audio, and Office files that have a PDF copy", () => {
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
```

Run: `pnpm --filter @hive-mind/web test src/gallery/filters.test.ts`
Expected: FAIL — `dateOf` is not exported.

- [ ] **Step 5: Filters** — in `web/src/gallery/filters.ts`: add `"web", "video", "audio"` to
      `KINDS` before `"other"`; add `OFFICE` to the import from `./kind`; add after the `DATES`
      constants:

```ts
/** The date a file is shown and sorted by: its own (a vault file's date on disk), else when it
 * was saved. */
export const dateOf = (f: GalleryFile): string => f.date ?? f.created_at;
```

In `applyFilters` replace `const t = Date.parse(x.created_at);` with
`const t = Date.parse(dateOf(x));`. In `toServerFilter` add `vault: null,` after `folder`.
Replace `viewable` with:

```ts
export function viewable(f: GalleryFile): boolean {
  switch (f.kind) {
    case "image":
    case "text":
    case "csv":
    case "web": // a page over 60 MB opens to "Too big to preview" and Download
    case "video":
    case "audio":
      return true;
    case "pdf":
      return f.size <= PDF_VIEW_MAX;
    default:
      return OFFICE.has(f.kind) && f.preview === "pdf";
  }
}
```

Run: `pnpm --filter @hive-mind/web test src/gallery/filters.test.ts`
Expected: PASS.

- [ ] **Step 6: Write the failing loader tests** — in
      `web/src/app/gallery/load-gallery.test.ts`:
  - In `file(n, over)` give every row the same `dated_at` as its `created_at`:

```ts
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
```

- The select expectation (line 309) becomes
  `"id,member_id,workspace_id,note_id,storage_path,name,mime,size_bytes,created_at,kind,session_id,vault_path,source_path,dated_at,preview_path"`;
  the order expectation (line 313) `["dated_at", { ascending: false }]`.
- Every expected `next` / cursor `{ created_at: X, id }` becomes `{ at: X, id }` where X is the
  same row's `dated_at` (lines 356-359, 648, 676, 1064, 1082, 1107); the keyset strings (lines
  655, 1117) become
  `` `dated_at.lt.${cursor.at},and(dated_at.eq.${cursor.at},id.lt.${cursor.id})` ``; the
  `gte`/`lt` column in the server-filter test (lines 1012, 1017) becomes `"dated_at"`.
- The full-object expectation in "carries the name, kind, size, date, owner and whether it is
  mine" gains `date: file(1).dated_at, vaultDir: null, preview: null,` after `folders: []`.
- Add these tests at the end of the file:

```ts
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
    expect(t.createSignedUrls.mock.calls[0]![0]).toEqual([copy]);
    // Only the signed link carries the copy's key, as a thumbnail link carries a file's today.
    for (const f of data.files)
      expect(Object.keys(f)).not.toContain("preview_path");
  });
});
```

- In `web/src/app/gallery/upload.test.ts`, the finished-upload `GalleryFile` expectation (near
  line 482) gains `date: "2026-11-25T10:00:00.000000+00:00", vaultDir: null, preview: null`.
- In `web/src/app/gallery/validate.test.ts` rename the cursor key `created_at` to `at` in every
  `cleanCursor` case (lines 20-72), including `["at", "id"]` for the key list, and rename the
  test "refuses a created_at that…" to "refuses an `at` that…".
- In `web/src/gallery/fixture.test.ts:133` the expected `next` becomes
  `{ at: last.created_at, id: last.id }`.

Run: `pnpm --filter @hive-mind/web test src/app/gallery`
Expected: FAIL (columns, order, `date`, `preview`, cursor keys).

- [ ] **Step 7: Loader** — in `web/src/app/gallery/load-gallery.ts`:

Imports: `import { OFFICE, PDF_THUMB_MAX, THUMB_MAX } from "../../gallery/kind";`.

```ts
/** The file index. `storage_path`, `preview_path`, `source_path`, `workspace_id` and `member_id`
 * are used here and not returned as they are. */
export const FILE_COLUMNS =
  "id,member_id,workspace_id,note_id,storage_path,name,mime,size_bytes,created_at,kind,session_id,vault_path,source_path,dated_at,preview_path";
```

`NO_FILTER` gains `vault: null,` after `folder: null,`. `KINDS` gains `"web", "video", "audio",`
before `"other"`. Replace `hasThumb` with:

```ts
/** What the import's preview copy is, read from its key's ending; the key itself stays here. */
export function previewOf(r: Row): "pdf" | "html" | null {
  const p = text(r.preview_path);
  return p.endsWith(".pdf") ? "pdf" : p.endsWith(".html") ? "html" : null;
}

/** The folder part of an imported file's vault path ("" at the vault's top); null otherwise. */
export function vaultDirOf(r: Row): string | null {
  const p = r.source_path;
  if (typeof p !== "string" || p === "") return null;
  const cut = p.lastIndexOf("/");
  return cut === -1 ? "" : p.slice(0, cut);
}

/**
 * The object a card's thumbnail is drawn from: an image up to 2 MB or a PDF up to 5 MB is its
 * own; an Office file with a PDF copy shows the copy's first page. Null for anything else.
 */
export function thumbPath(r: Row): string | null {
  const kind = kindOf(r);
  if (OFFICE.has(kind) && previewOf(r) === "pdf")
    return text(r.preview_path) || null;
  const size = r.size_bytes;
  if (typeof size !== "number" || size < 0) return null;
  const own =
    (kind === "image" && size <= THUMB_MAX) ||
    (kind === "pdf" && size <= PDF_THUMB_MAX);
  return own ? text(r.storage_path) || null : null;
}

/** True when the row has a card thumbnail. */
export const hasThumb = (r: Row): boolean => thumbPath(r) !== null;
```

In `toFile` replace the `thumb:` line and add three fields after `folders`:

```ts
    thumb: ((path) => (path && ctx.thumbs.get(path)) || null)(thumbPath(r)),
```

```ts
    date: text(r.dated_at) || text(r.created_at),
    vaultDir: vaultDirOf(r),
    preview: previewOf(r),
```

In `thumbsFor` replace the `paths` computation with:

```ts
const paths = [
  ...new Set(files.map(thumbPath).filter((p): p is string => !!p)),
];
```

In `page()`: `from`/`to` filter on `"dated_at"`; the keyset becomes

```ts
if (cursor)
  index = index.or(
    `dated_at.lt.${cursor.at},and(dated_at.eq.${cursor.at},id.lt.${cursor.id})`,
  );
```

the order `.order("dated_at", { ascending: false })`, and `next`:

```ts
      next:
        all.length > PAGE && last
          ? { at: text(last.dated_at) || text(last.created_at), id: text(last.id) }
          : null,
```

- [ ] **Step 8: Validation** — in `web/src/app/gallery/validate.ts` add the three new kinds
      (`"web"`, `"video"`, `"audio"`) to `KINDS` before `"other"`; replace `cleanCursor` with:

```ts
/**
 * Where the next page starts, rebuilt from its two known keys. `at` is kept exactly as the
 * database wrote it (its microseconds decide the order), so it is only checked: a date, at most
 * 40 characters, and nothing that could close or extend the filter.
 */
export function cleanCursor(v: unknown): Cursor | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const { at, id } = v as Record<string, unknown>;
  if (!isUuid(id)) return null;
  if (typeof at !== "string") return null;
  if (at.length < 1 || at.length > 40) return null;
  if (BREAKS.test(at) || Number.isNaN(Date.parse(at))) return null;
  return { at, id };
}
```

In `cleanServerFilter` destructure `vault` too, refuse anything but null or absent for now (C
widens this), and return it:

```ts
const { kinds, session, owner, agent, folder, vault, from, to } = v;
// A vault folder is C's (Task C widens this); until then only "none" is accepted.
if (vault !== undefined && vault !== null) return null;
```

and add `vault: null,` to the returned object after `folder: d,`. Add to `validate.test.ts`:

```ts
it("takes no vault folder yet, but accepts none", () => {
  const base = {
    kinds: [],
    session: null,
    owner: null,
    agent: null,
    folder: null,
    from: null,
    to: null,
  };
  expect(cleanServerFilter(base)).toMatchObject({ vault: null });
  expect(cleanServerFilter({ ...base, vault: null })).toMatchObject({
    vault: null,
  });
});
```

(inside the existing `describe` for `cleanServerFilter`).

Run: `pnpm --filter @hive-mind/web test src/app/gallery`
Expected: PASS.

- [ ] **Step 9: The vault fixture** — in `web/src/gallery/fixture.ts` add
      `VaultFolderCount` to the type import, change `fixtureGallery`'s `next` to
      `{ at: last.created_at, id: last.id }`, and append:

```ts
const VAULT_ID = (n: number) =>
  `00000000-0000-4000-8000-0000000007${String(n).padStart(2, "0")}`;

/** Files a vault import brought in: in folders, dated on disk, some with a preview copy. */
const VAULT: {
  name: string;
  dir: string;
  mime: string | null;
  size: number;
  daysAgo: number;
  preview?: "pdf" | "html";
}[] = [
  {
    name: "Aldar pitch.html",
    dir: "outputs/decks/Aldar",
    mime: "text/html",
    size: 420 * KB,
    daysAgo: 2,
  },
  {
    name: "Aldar deck.html",
    dir: "outputs/decks/Aldar",
    mime: "text/html",
    size: 3.2 * MB,
    daysAgo: 3,
    preview: "html",
  },
  {
    name: "Aldar proposal.pptx",
    dir: "outputs/proposals/Aldar",
    mime: PPTX,
    size: 8.4 * MB,
    daysAgo: 5,
    preview: "pdf",
  },
  {
    name: "Scope of work.docx",
    dir: "outputs/proposals/Aldar",
    mime: DOCX,
    size: 120 * KB,
    daysAgo: 9,
  },
  {
    name: "Site walk.mp4",
    dir: "outputs/media",
    mime: "video/mp4",
    size: 48 * MB,
    daysAgo: 12,
  },
  {
    name: "Client call.m4a",
    dir: "outputs/media",
    mime: "audio/mp4",
    size: 9 * MB,
    daysAgo: 14,
  },
  {
    name: "Zain RFP.pdf",
    dir: "sources/zain",
    mime: PDF,
    size: 2.1 * MB,
    daysAgo: 40,
  },
  {
    name: "Tender terms.pdf",
    dir: "sources/e&",
    mime: PDF,
    size: 900 * KB,
    daysAgo: 60,
  },
  { name: "Brief.pdf", dir: "admin", mime: PDF, size: 300 * KB, daysAgo: 90 },
];

/**
 * The dev page's `?vault=1`: nine of the caller's files from a vault import, all saved on one
 * day (ten days ago) and dated on disk, with the folder counts the database would answer.
 */
export function fixtureVault(now: number): {
  files: GalleryFile[];
  folders: VaultFolderCount[];
} {
  const saved = new Date(now - 240 * HOUR).toISOString();
  const files = VAULT.map((row, i): GalleryFile => ({
    id: VAULT_ID(i + 1),
    name: row.name,
    kind: fileKind(row.name, row.mime),
    size: Math.round(row.size),
    created_at: saved,
    date: new Date(now - row.daysAgo * 24 * HOUR).toISOString(),
    owner: OWNERS.me,
    owner_id: MEMBER_ID.me,
    mine: true,
    note: null,
    sharing: "private",
    thumb: null,
    session_id: null,
    fromVault: false,
    refs: [],
    folders: [],
    vaultDir: row.dir,
    preview: row.preview ?? null,
  }));
  const counts = new Map<string, number>();
  for (const f of files) {
    const parts = f.vaultDir!.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const key = parts.slice(0, i).join("/");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return {
    files,
    folders: [...counts]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([folder, n]) => ({ folder, n })),
  };
}
```

Append to `web/src/gallery/fixture.test.ts` (import `fixtureVault`):

```ts
describe("fixtureVault", () => {
  const { files, folders } = fixtureVault(NOW);

  it("has a web page, a video, an audio file and an Office file with and without a copy", () => {
    expect(files.map((f) => f.kind)).toEqual([
      "web",
      "web",
      "slides",
      "doc",
      "video",
      "audio",
      "pdf",
      "pdf",
      "pdf",
    ]);
    expect(files.filter((f) => f.preview).map((f) => f.name)).toEqual([
      "Aldar deck.html",
      "Aldar proposal.pptx",
    ]);
  });

  it("counts every folder prefix, as gallery_vault_folders does", () => {
    expect(folders).toContainEqual({ folder: "outputs", n: 6 });
    expect(folders).toContainEqual({ folder: "outputs/decks/Aldar", n: 2 });
    expect(folders).toContainEqual({ folder: "sources", n: 2 });
    expect(folders).toContainEqual({ folder: "admin", n: 1 });
  });

  it("dates files on disk, all saved the same day", () => {
    expect(new Set(files.map((f) => f.created_at)).size).toBe(1);
    expect(new Set(files.map((f) => f.date)).size).toBe(files.length);
  });
});
```

- [ ] **Step 10: Split the dev page's stand-ins** — create
      `web/src/app/dev/gallery/answer-page.ts`:

```ts
// What the dev page's loadPage answers: every server filter over the fixture, newest first by
// the file's own date, 200 a page after the cursor, as the loader does against the database.
import {
  applyFilters,
  dateOf,
  DEFAULT_FILTERS,
} from "../../../gallery/filters";
import type {
  Cursor,
  GalleryFile,
  GalleryPage,
  GallerySession,
  ServerFilter,
} from "../../../gallery/types";

export function answerPage(
  all: GalleryFile[],
  sessions: GallerySession[],
  filter: ServerFilter,
  cursor: Cursor | null,
  now: number,
): GalleryPage {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const from = filter.from ? Date.parse(filter.from) : -Infinity;
  const to = filter.to ? Date.parse(filter.to) : Infinity;
  const matching = applyFilters(
    all,
    {
      ...DEFAULT_FILTERS,
      kinds: filter.kinds,
      session: filter.session,
      owner: filter.owner,
      agent: filter.agent,
    },
    byId,
    () => new Set(),
    now,
  )
    .filter((f) => {
      const t = Date.parse(dateOf(f));
      return (
        t >= from &&
        t < to &&
        (!filter.folder || f.folders.includes(filter.folder))
      );
    })
    .sort(
      (a, b) => dateOf(b).localeCompare(dateOf(a)) || b.id.localeCompare(a.id),
    )
    .filter(
      (f) =>
        !cursor ||
        dateOf(f) < cursor.at ||
        (dateOf(f) === cursor.at && f.id < cursor.id),
    );
  const files = matching.slice(0, 200);
  const last = files[files.length - 1];
  return {
    files,
    sessions: [],
    next:
      matching.length > 200 && last ? { at: dateOf(last), id: last.id } : null,
  };
}
```

Create `web/src/app/dev/gallery/open-sample.ts` by moving `PIXEL`, `photo`, `PAGE` and the body
of `openFile` out of `DevGallery.tsx` unchanged in behaviour:

```ts
// What the dev page's openFile answers, with links that need no storage: images are data links
// and PDFs, CSV and text files open the samples under /dev/ (web/public/dev).
import type { GalleryFile, OpenLink } from "../../../gallery/types";
import { SAMPLES } from "./samples";

/** For an image too large to have a thumbnail: one pixel, as the fixture's thumbnails are. */
export const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOomrQAAAM2Aa03DvZDAAAAAElFTkSuQmCC";

/** What a mislabelled "PDF" really holds: a page with a script, declared as a PDF. It must
 * never be drawn. */
const PAGE = `data:application/pdf,${encodeURIComponent(
  "<title>pwned</title><h1>mislabelled page</h1><script>try{top.document.title='pwned'}catch(e){}</script>",
)}`;

/**
 * The image a file opens as: its thumbnail, drawn up to the size of a photo. The fixture's
 * thumbnails are one pixel each, which would leave the viewer looking empty; the link is still
 * a PNG data link made from the thumbnail alone.
 */
function photo(thumb: string, tall: boolean): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = tall ? 1000 : 1600;
      canvas.height = tall ? 1400 : 1000;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(thumb);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(thumb);
    img.src = thumb;
  });
}

export async function openSample(
  file: GalleryFile | undefined,
  { fail, mislabel }: { fail: boolean; mislabel: boolean },
): Promise<OpenLink | null> {
  if (fail || !file) return null;
  if (file.kind === "pdf")
    return { url: mislabel ? PAGE : SAMPLES.pdf, kind: "pdf" };
  if (file.kind === "csv") return { url: SAMPLES.csv, kind: "csv" };
  if (file.kind === "text") return { url: SAMPLES.text, kind: "text" };
  if (file.kind === "image")
    return {
      url: await photo(file.thumb ?? PIXEL, file.name.includes("plan")),
      kind: "image",
    };
  return null;
}
```

In `DevGallery.tsx`: delete `PIXEL`, `photo`, `PAGE` and the `SAMPLES` import; import
`{ openSample, PIXEL } from "./open-sample"`, `{ answerPage } from "./answer-page"` and
`{ fixtureVault }` from the fixture; drop the now unused `applyFilters`, `DEFAULT_FILTERS` and
`GallerySession` imports; add a `vault: boolean` prop (destructured and typed like the others);
then:

```ts
const everything = (): GalleryFile[] => [
  ...(vault ? fixtureVault(now).files : []),
  ...fixtureGallery(now).files,
  ...fixtureMore(now).files,
  ...(many ? fixtureArchive(now) : []),
];
```

```ts
    openFile: async (id) => {
      record("openFile", [id]);
      return openSample(find(id), { fail, mislabel });
    },
```

```ts
    loadPage: async (filter, cursor) => {
      record("loadPage", [filter, cursor]);
      if (slowPage) await new Promise((go) => setTimeout(go, 1500));
      if (fail) return null;
      return answerPage(everything(), data.sessions, filter, cursor, now);
    },
```

In `web/src/app/dev/gallery/page.tsx` add `//   ?vault=1     files from a vault import (folders, dates on disk, copies) and their folder counts`
to the comment list, and after the `?stale` block:

```ts
const vault = one(q.vault) === "1";
if (vault) {
  const v = fixtureVault(NOW);
  data = {
    ...data,
    files: [...v.files, ...data.files],
    vaultFolders: v.folders,
  };
}
```

(import `fixtureVault`), and pass `vault={vault}` to `<DevGallery>`.

In `web/e2e/gallery.spec.ts` change `after200`'s return to
`return { at: last.created_at, id: last.id };`.

- [ ] **Step 11: Run everything the web has**

Run: `pnpm typecheck && pnpm --filter @hive-mind/web test`
Expected: PASS.
Run: `pnpm --filter @hive-mind/web test:e2e e2e/gallery.spec.ts e2e/gallery-viewer.spec.ts`
Expected: PASS. (The two fixture `.html` files are now kind `web` and open the viewer, which
shows its tile until D; no existing test opens them.)

- [ ] **Step 12: Commit**

```bash
pnpm exec prettier --write web/src/gallery web/src/app/gallery web/src/app/dev/gallery web/e2e/gallery.spec.ts
git status
git add web/src/gallery/types.ts web/src/gallery/kind.ts web/src/gallery/kind.test.ts web/src/gallery/filters.ts web/src/gallery/filters.test.ts web/src/gallery/fixture.ts web/src/gallery/fixture.test.ts web/src/app/gallery/load-gallery.ts web/src/app/gallery/load-gallery.test.ts web/src/app/gallery/validate.ts web/src/app/gallery/validate.test.ts web/src/app/gallery/upload.test.ts web/src/app/dev/gallery/page.tsx web/src/app/dev/gallery/DevGallery.tsx web/src/app/dev/gallery/answer-page.ts web/src/app/dev/gallery/open-sample.ts web/e2e/gallery.spec.ts
git commit -m "feat(gallery): files carry their date, vault folder and preview kind

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task B1: `plan.mjs` — skip list, dates, deliverables, nearest home, backfill and prune plans

**Files:**

- Modify: `scripts/import-files/plan.mjs` (walk adds `mtime`; new exports; `planFiles` clutter
  and source columns; MIME table)
- Test: `tests/import-files-plan.test.mjs` (update two expectations, append tests)

**Interfaces:**

- Consumes: nothing new (pure; the existing `storageKey`, `mimeFor`, `ext`).
- Produces (all exported from `scripts/import-files/plan.mjs`):
  - `SKIP_EXTENSIONS`, `DELIVERABLE_EXTENSIONS`, `SKIP_SEGMENTS`, `OFFICE_EXTENSIONS`:
    `Set<string>`; `UPLOADS_PATH = "Uploads.md"`
  - `isClutter(path: string): boolean`
  - `walkVault(...)` files are `{ path, size, mtime }` (`mtime` = `statSync().mtimeMs`)
  - `planFiles(...)`: a mentioned clutter file is `{ do: "skip", reason: "clutter" }`; an upload
    action gains `sourcePath: string` and `fileDate: string | null` (ISO of `mtime`)
  - `isDeliverable(path: string, folder: string): boolean`
  - `notesByFolder(hiveNotes: Map<path, {id, created_at}>): Map<dir, {path,id,created_at}[]>`
  - `nearestHome(path, folders, uploadsId): { id: string, note: string } | null`
  - `planDeliverables({ files, byFile, hiveNotes, existing, memberId, workspaceId, folder, uploadsId, maxBytes })`
    → actions like `planFiles`'s, uploads marked `deliverable: true`, `refIds: []`
  - `planBackfill({ files, existing, memberId, workspaceId })`
    → `{ fileId, path, sourcePath, fileDate }[]` (only rows whose values differ)
  - `planPrune(rows)` → the rows whose `name` is clutter
  - `previewFor(path): "pdf" | "html" | null`
  - `previewKey(memberId, workspaceId, fileId, kind): string`
    = `<member>/<workspace>/.previews/<file id>.<kind>`

- [ ] **Step 1: Write the failing tests** — in `tests/import-files-plan.test.mjs`:
  - In "planFiles: upload, add refs, …" the expected upload action gains
    `sourcePath: "a.pdf", fileDate: null,` (its files have no `mtime`).
  - In "walkVault skips dot paths…" replace
    `assert.deepEqual(r.files, [{ path: "a.pdf", size: 4 }]);` with:

```js
assert.deepEqual(
  r.files.map(({ path, size }) => ({ path, size })),
  [{ path: "a.pdf", size: 4 }],
);
assert.equal(typeof r.files[0].mtime, "number");
```

- Add the new names to the import list at the top (`DELIVERABLE_EXTENSIONS, isClutter,
isDeliverable, nearestHome, notesByFolder, planBackfill, planDeliverables, planPrune,
previewFor, previewKey, SKIP_EXTENSIONS, SKIP_SEGMENTS, UPLOADS_PATH`) and append:

```js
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
  // Same date: the path decides.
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
  const mtime = Date.UTC(2024, 0, 2, 3, 4, 5, 678) + 0.25; // sub-millisecond, as on disk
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
```

Run: `node --test tests/import-files-plan.test.mjs`
Expected: FAIL — `SKIP_EXTENSIONS` is not exported (SyntaxError on import).

- [ ] **Step 2: Implement** — in `scripts/import-files/plan.mjs`:

In `walkVault`, replace the file branch with:

```js
      } else if (pick(r)) {
        const st = statSync(full);
        files.push({ path: r, size: st.size, mtime: st.mtimeMs });
      }
```

Add after the `ext` helper:

```js
const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const dirOf = (p) => (posix.dirname(p) === "." ? "" : posix.dirname(p));
const isoOf = (mtime) =>
  mtime === undefined ? null : new Date(mtime).toISOString();

// ------------------------------------------------------------------ lists

/** Never in the gallery: scripts, build files, archives, configs. */
export const SKIP_EXTENSIONS = new Set(
  "py sh bat command service conf yaml yml json js mjs css wasm map ttf otf woff woff2 tgz gz zip rar 7z skill canvas".split(
    " ",
  ),
);
/** What --deliverables imports when no note mentions it. */
export const DELIVERABLE_EXTENSIONS = new Set(
  "html htm pdf pptx ppt docx doc xlsx xls csv".split(" "),
);
/** A path through one of these folders is never a deliverable. */
export const SKIP_SEGMENTS = new Set([
  "_source",
  "_superseded",
  "node_modules",
  "dist",
  "build",
  "assets",
]);
/** Office files: their preview is a PDF made by LibreOffice. */
export const OFFICE_EXTENSIONS = new Set(
  "pptx ppt docx doc xlsx xls".split(" "),
);
/** The private note a gallery upload lives in (web/src/app/gallery/upload.ts). */
export const UPLOADS_PATH = "Uploads.md";

export const isClutter = (path) => SKIP_EXTENSIONS.has(ext(path));
```

In `planFiles`, right after `if (!mentions) continue;` and the `skip` helper, add:

```js
if (isClutter(f.path)) {
  skip("clutter");
  continue;
}
```

and give the `upload` action two more fields after `refIds`:

```js
      sourcePath: f.path,
      fileDate: isoOf(f.mtime),
```

Replace the final `return actions.sort(…)` with `return actions.sort(byPath);`. Add to `MIME`:

```js
  htm: "text/html",
  doc: "application/msword",
  ppt: "application/vnd.ms-powerpoint",
  xls: "application/vnd.ms-excel",
  rtf: "application/rtf",
  webm: "video/webm",
  m4v: "video/x-m4v",
  wav: "audio/wav",
  ogg: "audio/ogg",
```

Append at the end of the file:

```js
// ------------------------------------------------------------------ deliverables

export function isDeliverable(path, folder) {
  if (!under(lower(path), clean(folder))) return false;
  if (!DELIVERABLE_EXTENSIONS.has(ext(path))) return false;
  return !path.split("/").some((seg) => SKIP_SEGMENTS.has(lower(seg)));
}

/** The hive's notes by the folder they sit in, oldest first (then by path). */
export function notesByFolder(hiveNotes) {
  const out = new Map();
  for (const [path, n] of hiveNotes) {
    const dir = dirOf(path);
    if (!out.has(dir)) out.set(dir, []);
    out.get(dir).push({ path, id: n.id, created_at: n.created_at });
  }
  for (const list of out.values())
    list.sort((a, b) =>
      a.created_at < b.created_at
        ? -1
        : a.created_at > b.created_at
          ? 1
          : byPath(a, b),
    );
  return out;
}

/**
 * The note an unmentioned file lives in: the oldest note in its folder, else in the nearest
 * folder above it, else the Uploads note. The vault's top is never searched: a note there is
 * about the whole vault, not about this file.
 */
export function nearestHome(path, folders, uploadsId) {
  for (let dir = dirOf(path); dir !== ""; dir = dirOf(dir)) {
    const first = folders.get(dir)?.[0];
    if (first) return { id: first.id, note: first.path };
  }
  return uploadsId ? { id: uploadsId, note: UPLOADS_PATH } : null;
}

export function planDeliverables({
  files,
  byFile,
  hiveNotes,
  existing,
  memberId,
  workspaceId,
  folder,
  uploadsId,
  maxBytes = MAX_FILE_BYTES,
}) {
  const folders = notesByFolder(hiveNotes);
  const actions = [];
  for (const f of files) {
    if (byFile.has(f.path) || !isDeliverable(f.path, folder)) continue;
    const skip = (reason) =>
      actions.push({ do: "skip", path: f.path, reason, size: f.size });
    const key = storageKey(memberId, workspaceId, f.path);
    if (existing.has(key)) {
      skip("already there");
      continue;
    }
    if (f.size > maxBytes) {
      skip("too big");
      continue;
    }
    const home = nearestHome(f.path, folders, uploadsId);
    if (!home) {
      skip("no note in the hive");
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
      refIds: [],
      sourcePath: f.path,
      fileDate: isoOf(f.mtime),
      deliverable: true,
    });
  }
  return actions.sort(byPath);
}

// ------------------------------------------------------------------ backfill, prune

const sameInstant = (a, b) =>
  a == null || b == null ? a == b : Date.parse(a) === Date.parse(b);

export function planBackfill({ files, existing, memberId, workspaceId }) {
  const out = [];
  for (const f of files) {
    const row = existing.get(storageKey(memberId, workspaceId, f.path));
    if (!row) continue;
    const fileDate = isoOf(f.mtime);
    if (row.source_path === f.path && sameInstant(row.file_date, fileDate))
      continue;
    out.push({ fileId: row.id, path: f.path, sourcePath: f.path, fileDate });
  }
  return out;
}

export const planPrune = (rows) => rows.filter((r) => isClutter(r.name ?? ""));

// ------------------------------------------------------------------ previews

export function previewFor(path) {
  const e = ext(path);
  if (OFFICE_EXTENSIONS.has(e)) return "pdf";
  return e === "html" || e === "htm" ? "html" : null;
}

export const previewKey = (memberId, workspaceId, fileId, kind) =>
  `${memberId}/${workspaceId}/.previews/${fileId}.${kind}`;
```

- [ ] **Step 3: Run the tests**

Run: `node --test tests/import-files-plan.test.mjs tests/import-files.test.mjs`
Expected: PASS (the existing import tests do not look at `sourcePath`/`fileDate`).

- [ ] **Step 4: Commit**

```bash
pnpm exec prettier --write scripts/import-files/plan.mjs tests/import-files-plan.test.mjs
git status
git add scripts/import-files/plan.mjs tests/import-files-plan.test.mjs
git commit -m "feat(import): skip list, deliverables, nearest home, backfill and prune plans

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task B2: The HTML bundler and the LibreOffice converter

Two new modules with no shared file with B1 or B3.

**Files:**

- Create: `scripts/import-files/bundle.mjs`, `tests/import-files-bundle.test.mjs`
- Create: `scripts/import-files/convert.mjs`, `tests/import-files-convert.test.mjs`

**Interfaces:**

- Consumes: nothing from other tasks.
- Produces:
  - `bundle.mjs`: `MAX_BUNDLE_BYTES = 62914560` (60 MB); `isLocalRef(ref): boolean`;
    `bundleHtml(htmlPath, { maxBytes? })` →
    `{ status: "self-contained" } | { status: "bundled", html: string } | { status: "refused", reason: string }`
  - `convert.mjs`: `CONVERT_TIMEOUT_MS = 300000`; `IMAGE_DPI = 150`; `SOFFICE: string`;
    `sofficeArgs(input, { outDir, profileDir }): string[]`;
    `runProcess(cmd, args, { timeoutMs }): Promise<{ code: number|null, timedOut: boolean, stderr: string }>`;
    `convertToPdf(input, { run?, soffice?, timeoutMs?, tmp? }): Promise<{ pdf: string, cleanup(): void }>`
    (rejects with `conversion timed out after 5 minutes` or `conversion failed (exit N): …`)

- [ ] **Step 1: Write the failing bundler tests** — `tests/import-files-bundle.test.mjs`:

```js
// The bundler makes one self-contained copy of a page whose parts sit beside it, reading only
// inside the page's own folder. Spec: docs/superpowers/specs/2026-12-15-gallery-tidy-design.md
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  bundleHtml,
  isLocalRef,
  MAX_BUNDLE_BYTES,
} from "../scripts/import-files/bundle.mjs";

const vault = () => {
  const root = mkdtempSync(join(tmpdir(), "bundle-"));
  const put = (rel, data) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), data);
    return join(root, rel);
  };
  return { root, put };
};
const b64 = (s) => Buffer.from(s).toString("base64");

test("the cap is 60 MB; local references are paths, not schemes, //hosts or #ids", () => {
  assert.equal(MAX_BUNDLE_BYTES, 60 * 1024 * 1024);
  for (const r of ["a.js", "./a.js", "img/a b.png", "../x.css"])
    assert.equal(isLocalRef(r), true, r);
  for (const r of [
    "https://cdn.example/a.js",
    "//cdn/a.js",
    "data:image/png;base64,AA",
    "#top",
    "blob:x",
    "mailto:a@b",
    "",
  ])
    assert.equal(isLocalRef(r), false, r);
});

test("a page with nothing beside it needs no copy", () => {
  const { put } = vault();
  const page = put(
    "deck/a.html",
    `<html><head><script src="https://cdn.example/x.js"></script><link rel="stylesheet" href="//cdn/x.css"></head>
     <body><img src="data:image/png;base64,AAAA"><a href="#s2">next</a><script>let x = 1</script></body></html>`,
  );
  assert.deepEqual(bundleHtml(page), { status: "self-contained" });
});

test("inlines scripts, stylesheets with their fonts, images, srcset, sources and CSS url()", () => {
  const { put } = vault();
  put("deck/js/app.js", "document.title = '</script> ok';");
  put(
    "deck/css/site.css",
    "@font-face{src:url(../fonts/f.woff2)} body{background:url('bg.png')}",
  );
  put("deck/fonts/f.woff2", "FONT");
  put("deck/css/bg.png", "BG");
  put("deck/img/a.png", "A");
  put("deck/img/a2.png", "A2");
  put("deck/media/v.mp4", "V");
  put("deck/img/hero.jpg", "H");
  const page = put(
    "deck/index.html",
    `<html><head><link rel="stylesheet" href="css/site.css"><style>.h{background:url(img/hero.jpg)}</style></head>
<body><img src="img/a.png" srcset="img/a.png 1x, img/a2.png 2x" alt="a">
<video><source src="media/v.mp4" type="video/mp4"></video>
<div style="background:url(img/hero.jpg)"></div>
<script src="js/app.js"></script></body></html>`,
  );
  const out = bundleHtml(page);
  assert.equal(out.status, "bundled");
  const html = out.html;
  for (const ref of [
    "css/site.css",
    "img/a.png",
    "img/a2.png",
    "media/v.mp4",
    "img/hero.jpg",
    "js/app.js",
    "fonts/f.woff2",
    "bg.png",
  ])
    assert.ok(!html.includes(ref), `still refers to ${ref}`);
  assert.match(html, /<style>@font-face\{src:url\("data:font\/woff2;base64,/);
  assert.ok(html.includes(`data:image/png;base64,${b64("BG")}`));
  assert.ok(html.includes(`src="data:image/png;base64,${b64("A")}"`));
  assert.ok(html.includes(`data:image/png;base64,${b64("A2")} 2x`));
  assert.ok(html.includes(`src="data:video/mp4;base64,${b64("V")}"`));
  assert.ok(
    html.includes(
      `style="background:url('data:image/jpeg;base64,${b64("H")}')"`,
    ),
  );
  assert.ok(
    html.includes("<script>document.title = '<\\/script> ok';</script>"),
  );
});

test("refuses anything outside the page's folder, even when it exists", () => {
  const { put } = vault();
  put("secret.png", "S");
  put("deck/sub/x.css", "a{background:url(../../secret.png)}");
  const up = put("deck/a.html", `<img src="../secret.png">`);
  assert.deepEqual(bundleHtml(up), {
    status: "refused",
    reason: "outside the page's folder: ../secret.png",
  });
  const viaCss = put("deck/b.html", `<link rel="stylesheet" href="sub/x.css">`);
  assert.match(
    bundleHtml(viaCss).reason,
    /outside the page's folder: \.\.\/\.\.\/secret\.png/,
  );
  const abs = put("deck/c.html", `<img src="/etc/hosts">`);
  assert.match(bundleHtml(abs).reason, /not a path beside the page/);
});

test("refuses a module that imports others, inlines one that does not", () => {
  const { put } = vault();
  put("d/app.js", "import { x } from './lib.js';\nconsole.log(x);");
  put("d/lib.js", "export const x = 1;");
  put("d/solo.js", "console.log(1);");
  const imports = put(
    "d/a.html",
    `<script type="module" src="app.js"></script>`,
  );
  assert.match(
    bundleHtml(imports).reason,
    /a module that imports others: app\.js/,
  );
  const inline = put(
    "d/b.html",
    `<img src="lib.js"><script type="module">import "./lib.js";</script>`,
  );
  assert.match(bundleHtml(inline).reason, /a module that imports others/);
  const solo = put("d/c.html", `<script type="module" src="solo.js"></script>`);
  const out = bundleHtml(solo);
  assert.equal(out.status, "bundled");
  assert.ok(
    out.html.includes(`<script type="module">console.log(1);</script>`),
  );
  // A module that imports only from the web needs nothing beside it.
  const web = put(
    "d/e.html",
    `<script type="module">import x from "https://cdn.example/x.js";</script>`,
  );
  assert.deepEqual(bundleHtml(web), { status: "self-contained" });
});

test("refuses a missing asset and a result over the cap", () => {
  const { put } = vault();
  const missing = put("d/a.html", `<img src="img/gone.png">`);
  assert.deepEqual(bundleHtml(missing), {
    status: "refused",
    reason: "missing: img/gone.png",
  });
  put("d/big.png", "x".repeat(4000));
  const big = put("d/b.html", `<img src="big.png">`);
  assert.match(bundleHtml(big, { maxBytes: 1000 }).reason, /too big/);
});

test("a percent-encoded name and a query or fragment still find the file", () => {
  const { put } = vault();
  put("d/img/a b.png", "AB");
  const page = put("d/a.html", `<img src="img/a%20b.png?v=2#x">`);
  assert.ok(
    bundleHtml(page).html.includes(`data:image/png;base64,${b64("AB")}`),
  );
});
```

Run: `node --test tests/import-files-bundle.test.mjs`
Expected: FAIL — cannot find module `bundle.mjs`.

- [ ] **Step 2: Implement the bundler** — `scripts/import-files/bundle.mjs`:

```js
// One self-contained copy of a web page whose scripts, styles, images and fonts sit in files
// beside it: each is inlined as text or a data link. Only files inside the page's own folder
// are read; nothing outside it, nothing over the network. A page that refers to nothing beside
// it needs no copy. Spec: docs/superpowers/specs/2026-12-15-gallery-tidy-design.md
import { readFileSync, realpathSync, statSync } from "node:fs";
import {
  dirname,
  extname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";

export const MAX_BUNDLE_BYTES = 60 * 1024 * 1024;

const TYPES = {
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  wasm: "application/wasm",
};
const typeOf = (p) =>
  TYPES[extname(p).slice(1).toLowerCase()] ?? "application/octet-stream";

/** A reference to a file beside the page: not a scheme (https:, data:, blob:), not //host,
 * not #id. */
export function isLocalRef(ref) {
  const r = ref.trim();
  return (
    r !== "" &&
    !r.startsWith("#") &&
    !r.startsWith("//") &&
    !/^[a-z][a-z0-9+.-]*:/i.test(r)
  );
}

class Refused extends Error {}

// A module that loads files of its own: import … from "./x.js", import "./x.js", import("./x").
// A specifier with a scheme or //host is the web's, not the folder's.
const LOCAL = String.raw`["'](?![a-z][a-z0-9+.-]*:|\/\/)[^"']+["']`;
const LOCAL_IMPORT = new RegExp(
  String.raw`\b(?:import|export)\b[^"'\x60;]*?\bfrom\s*${LOCAL}|\bimport\s*${LOCAL}|\bimport\s*\(\s*${LOCAL}`,
  "i",
);
const isModule = (attrs) => /\btype\s*=\s*["']?module\b/i.test(attrs);

const ATTR = (name) =>
  new RegExp(
    String.raw`(\s${name}\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))`,
    "i",
  );
const getAttr = (tag, name) => {
  const m = ATTR(name).exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4]) : null;
};
const setAttr = (tag, name, value) =>
  tag.replace(ATTR(name), (_m, head) => `${head}"${value}"`);
const dropAttr = (tag, name) => tag.replace(ATTR(name), "");

const TOKEN =
  /<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>|<style\b([^>]*)>([\s\S]*?)<\/style\s*>|<[a-zA-Z][^>]*>/g;

export function bundleHtml(htmlPath, { maxBytes = MAX_BUNDLE_BYTES } = {}) {
  const root = realpathSync(dirname(htmlPath));
  const inside = (full) => {
    const rel = relative(root, full);
    return (
      rel !== "" &&
      rel !== ".." &&
      !rel.startsWith(`..${sep}`) &&
      !isAbsolute(rel)
    );
  };
  let inlined = 0;
  let bytes = 0;
  const tooBig = () =>
    new Refused(`too big (over ${+(maxBytes / 1048576).toFixed(4)} MB)`);

  const locate = (ref, fromDir) => {
    let p = ref.trim().split(/[?#]/)[0];
    try {
      p = decodeURIComponent(p);
    } catch {
      // Not percent-encoded after all; keep it as written.
    }
    if (p === "" || isAbsolute(p))
      throw new Refused(`not a path beside the page: ${ref}`);
    const full = resolve(fromDir, p);
    if (!inside(full)) throw new Refused(`outside the page's folder: ${ref}`);
    let real;
    try {
      real = realpathSync(full);
    } catch {
      throw new Refused(`missing: ${ref}`);
    }
    if (!inside(real)) throw new Refused(`outside the page's folder: ${ref}`);
    const st = statSync(real);
    if (!st.isFile()) throw new Refused(`missing: ${ref}`);
    bytes += st.size;
    if (bytes > maxBytes) throw tooBig();
    inlined += 1;
    return real;
  };
  const dataUri = (path) =>
    `data:${typeOf(path)};base64,${readFileSync(path).toString("base64")}`;
  const css = (text, fromDir) =>
    text.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (m, _q, ref) =>
      isLocalRef(ref) ? `url("${dataUri(locate(ref, fromDir))}")` : m,
    );
  const srcset = (value) =>
    value
      .split(",")
      .map((part) => {
        const [url, ...rest] = part.trim().split(/\s+/);
        return url && isLocalRef(url)
          ? [dataUri(locate(url, root)), ...rest].join(" ")
          : part.trim();
      })
      .join(", ");

  const startTag = (tag) => {
    const name = /^<([a-zA-Z][\w-]*)/.exec(tag)[1].toLowerCase();
    let t = tag;
    if (name === "link") {
      const rel = (getAttr(t, "rel") ?? "").toLowerCase();
      const href = getAttr(t, "href");
      if (/\bstylesheet\b/.test(rel) && href !== null && isLocalRef(href)) {
        const file = locate(href, root);
        const body = css(readFileSync(file, "utf8"), dirname(file));
        return `<style>${body.replace(/<\/style/gi, "<\\/style")}</style>`;
      }
      return t;
    }
    if (name === "img" || name === "source") {
      const src = getAttr(t, "src");
      if (src !== null && isLocalRef(src))
        t = setAttr(t, "src", dataUri(locate(src, root)));
      const set = getAttr(t, "srcset");
      if (set !== null) t = setAttr(t, "srcset", srcset(set));
    }
    const style = getAttr(t, "style");
    if (style !== null && /url\(/i.test(style))
      t = setAttr(t, "style", css(style, root).replace(/"/g, "'"));
    return t;
  };

  let out;
  try {
    out = readFileSync(htmlPath, "utf8").replace(
      TOKEN,
      (tag, sAttrs, sBody, stAttrs, stBody) => {
        if (tag.startsWith("<!--")) return tag;
        if (sAttrs !== undefined) {
          const src = getAttr(`<script${sAttrs}>`, "src");
          if (src !== null && isLocalRef(src)) {
            const js = readFileSync(locate(src, root), "utf8");
            if (isModule(sAttrs) && LOCAL_IMPORT.test(js))
              throw new Refused(`a module that imports others: ${src}`);
            return `<script${dropAttr(sAttrs, "src")}>${js.replace(/<\/script/gi, "<\\/script")}</script>`;
          }
          if (src === null && isModule(sAttrs) && LOCAL_IMPORT.test(sBody))
            throw new Refused("a module that imports others");
          return tag;
        }
        if (stAttrs !== undefined)
          return `<style${stAttrs}>${css(stBody, root)}</style>`;
        return startTag(tag);
      },
    );
  } catch (e) {
    if (e instanceof Refused) return { status: "refused", reason: e.message };
    throw e;
  }
  if (inlined === 0) return { status: "self-contained" };
  if (Buffer.byteLength(out) > maxBytes)
    return { status: "refused", reason: tooBig().message };
  return { status: "bundled", html: out };
}
```

Run: `node --test tests/import-files-bundle.test.mjs`
Expected: PASS. (If the `srcset`/`src` attribute order makes a case fail, fix the code, not the
test: each asset type must end up inlined.)

- [ ] **Step 3: Write the failing converter tests** — `tests/import-files-convert.test.mjs`:

```js
// The converter: LibreOffice turns an Office file into a PDF with images at 150 dpi, in a
// temporary folder, and gives up after five minutes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  CONVERT_TIMEOUT_MS,
  convertToPdf,
  IMAGE_DPI,
  runProcess,
  sofficeArgs,
} from "../scripts/import-files/convert.mjs";

const OPTIONS =
  '{"ReduceImageResolution":{"type":"boolean","value":"true"},"MaxImageResolution":{"type":"long","value":"150"}}';

test("five minutes, 150 dpi", () => {
  assert.equal(CONVERT_TIMEOUT_MS, 5 * 60 * 1000);
  assert.equal(IMAGE_DPI, 150);
});

test("the command line: headless, its own profile, the right PDF filter, images at 150 dpi", () => {
  assert.deepEqual(
    sofficeArgs("/v/decks/Aldar deck.pptx", {
      outDir: "/t/out",
      profileDir: "/t/profile",
    }),
    [
      `-env:UserInstallation=${pathToFileURL("/t/profile").href}`,
      "--headless",
      "--norestore",
      "--convert-to",
      `pdf:impress_pdf_Export:${OPTIONS}`,
      "--outdir",
      "/t/out",
      "/v/decks/Aldar deck.pptx",
    ],
  );
  for (const [name, filter] of [
    ["a.ppt", "impress_pdf_Export"],
    ["a.DOCX", "writer_pdf_Export"],
    ["a.doc", "writer_pdf_Export"],
    ["a.xlsx", "calc_pdf_Export"],
    ["a.xls", "calc_pdf_Export"],
  ])
    assert.equal(
      sofficeArgs(`/v/${name}`, { outDir: "o", profileDir: "/p" })[4],
      `pdf:${filter}:${OPTIONS}`,
    );
  assert.throws(
    () => sofficeArgs("/v/a.pdf", { outDir: "o", profileDir: "/p" }),
    /not an Office file/,
  );
});

test("a conversion that writes its PDF answers its path; cleanup removes the temporary folder", async () => {
  let seen;
  const run = async (cmd, args, opts) => {
    seen = { cmd, args, opts };
    const outDir = args[args.indexOf("--outdir") + 1];
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "Aldar deck.pdf"), "%PDF-1.4");
    return { code: 0, timedOut: false, stderr: "" };
  };
  const out = await convertToPdf("/v/Aldar deck.pptx", {
    run,
    soffice: "soffice-test",
  });
  assert.equal(seen.cmd, "soffice-test");
  assert.equal(seen.opts.timeoutMs, 300000);
  assert.ok(out.pdf.endsWith("/out/Aldar deck.pdf"));
  assert.ok(existsSync(out.pdf));
  out.cleanup();
  assert.equal(existsSync(out.pdf), false);
});

test("a conversion that times out or fails rejects with the reason and leaves nothing behind", async () => {
  let outDir;
  const slow = async (_c, args) => {
    outDir = args[args.indexOf("--outdir") + 1];
    return { code: null, timedOut: true, stderr: "" };
  };
  await assert.rejects(
    convertToPdf("/v/a.pptx", { run: slow }),
    /conversion timed out after 5 minutes/,
  );
  assert.equal(existsSync(join(outDir, "..")), false);
  const broken = async () => ({
    code: 1,
    timedOut: false,
    stderr: "Error: source file could not be loaded\n",
  });
  await assert.rejects(
    convertToPdf("/v/a.docx", { run: broken }),
    /conversion failed \(exit 1\): Error: source file could not be loaded/,
  );
  const silent = async () => ({ code: 0, timedOut: false, stderr: "" });
  await assert.rejects(
    convertToPdf("/v/a.xlsx", { run: silent }),
    /no PDF made/,
  );
});

test("runProcess kills a process that outlives its timeout", async () => {
  const started = Date.now();
  const r = await runProcess(
    process.execPath,
    ["-e", "setTimeout(() => {}, 30000)"],
    {
      timeoutMs: 300,
    },
  );
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - started < 5000);
  const ok = await runProcess(process.execPath, ["-e", "process.exit(0)"], {
    timeoutMs: 5000,
  });
  assert.deepEqual([ok.code, ok.timedOut], [0, false]);
});
```

Run: `node --test tests/import-files-convert.test.mjs`
Expected: FAIL — cannot find module `convert.mjs`.

- [ ] **Step 4: Implement the converter** — `scripts/import-files/convert.mjs`:

```js
// Office file to PDF with LibreOffice, for the gallery's preview copy: headless, with a profile
// of its own in a temporary folder (so an open LibreOffice window does not get in the way),
// images reduced to 150 dpi, and killed after five minutes. Spec:
// docs/superpowers/specs/2026-12-15-gallery-tidy-design.md
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { pathToFileURL } from "node:url";

export const CONVERT_TIMEOUT_MS = 5 * 60 * 1000;
export const IMAGE_DPI = 150;
export const SOFFICE =
  process.env.SOFFICE ??
  (existsSync("/opt/homebrew/bin/soffice")
    ? "/opt/homebrew/bin/soffice"
    : "soffice");

const FILTERS = {
  pptx: "impress_pdf_Export",
  ppt: "impress_pdf_Export",
  docx: "writer_pdf_Export",
  doc: "writer_pdf_Export",
  xlsx: "calc_pdf_Export",
  xls: "calc_pdf_Export",
};

export function sofficeArgs(input, { outDir, profileDir }) {
  const filter = FILTERS[extname(input).slice(1).toLowerCase()];
  if (!filter) throw new Error(`not an Office file: ${basename(input)}`);
  const options = JSON.stringify({
    ReduceImageResolution: { type: "boolean", value: "true" },
    MaxImageResolution: { type: "long", value: String(IMAGE_DPI) },
  });
  return [
    `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
    "--headless",
    "--norestore",
    "--convert-to",
    `pdf:${filter}:${options}`,
    "--outdir",
    outDir,
    input,
  ];
}

/** Runs a command (no shell) and kills its whole process group after `timeoutMs`. */
export function runProcess(cmd, args, { timeoutMs }) {
  return new Promise((resolve) => {
    let stderr = "";
    let timedOut = false;
    let done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, timedOut, stderr });
    };
    const child = spawn(cmd, args, {
      detached: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    child.stderr.on("data", (d) => {
      if (stderr.length < 4000) stderr += d;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, timeoutMs);
    child.on("error", (e) => {
      stderr += e.message;
      finish(null);
    });
    child.on("close", (code) => finish(code));
  });
}

export async function convertToPdf(
  input,
  {
    run = runProcess,
    soffice = SOFFICE,
    timeoutMs = CONVERT_TIMEOUT_MS,
    tmp = tmpdir(),
  } = {},
) {
  const work = mkdtempSync(join(tmp, "hive-convert-"));
  const cleanup = () => rmSync(work, { recursive: true, force: true });
  const outDir = join(work, "out");
  try {
    const r = await run(
      soffice,
      sofficeArgs(input, { outDir, profileDir: join(work, "profile") }),
      { timeoutMs },
    );
    if (r.timedOut)
      throw new Error(
        `conversion timed out after ${Math.round(timeoutMs / 60000)} minutes`,
      );
    const pdf = join(outDir, `${basename(input, extname(input))}.pdf`);
    if (r.code !== 0 || !existsSync(pdf))
      throw new Error(
        `conversion failed (exit ${r.code}): ${r.stderr.trim().slice(0, 200) || "no PDF made"}`,
      );
    return { pdf, cleanup };
  } catch (e) {
    cleanup();
    throw e;
  }
}
```

- [ ] **Step 5: Run the tests**

Run: `node --test tests/import-files-bundle.test.mjs tests/import-files-convert.test.mjs`
Expected: PASS.

Run once by hand (not in the suite) to prove the real command line works with the installed
LibreOffice:
`node -e 'import("./scripts/import-files/convert.mjs").then(async m => { const r = await m.convertToPdf(process.argv[1]); console.log(r.pdf); })' "<any .pptx on this Mac>"`
Expected: a path ending in `.pdf` that opens in Preview. If LibreOffice rejects the filter
options, stop and report the error text: the 150 dpi option is a spec value.

- [ ] **Step 6: Commit**

```bash
pnpm exec prettier --write scripts/import-files/bundle.mjs scripts/import-files/convert.mjs tests/import-files-bundle.test.mjs tests/import-files-convert.test.mjs
git status
git add scripts/import-files/bundle.mjs scripts/import-files/convert.mjs tests/import-files-bundle.test.mjs tests/import-files-convert.test.mjs
git commit -m "feat(import): bundle multi-file web pages and convert Office files to PDF

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task B3: `store.mjs` — new columns, delete, the two setters, the Uploads note

**Files:**

- Modify: `scripts/import-files/store.mjs:252-300`
- Test: `tests/import-files-store.test.mjs` (update two expectations, append tests)

**Interfaces:**

- Consumes: the RPC names `file_set_source(p_file, p_source, p_date)` and
  `file_set_preview(p_file, p_path)` (A1; the tests here use a fake `fetch`, so no database).
- Produces (methods of `restFileStore(...)`):
  - `listFiles(ws)` rows: `{ id, storage_path, name, size_bytes, note_id, source_path, file_date, preview_path, refs }`
  - `insertFile({ workspaceId, key, name, mime, size, homeId, sourcePath = null, fileDate = null })`
  - `deleteFile(id): Promise<void>` (throws `File row not deleted: <id>` when no row came back)
  - `setSource(id, sourcePath, fileDate): Promise<void>`
  - `setPreview(id, key | null): Promise<void>`
  - `ensureUploadsNote(ws): Promise<string>` (the id of `Uploads.md`, made private if missing)

- [ ] **Step 1: Write the failing tests** — in `tests/import-files-store.test.mjs`:
  - In "listFiles pages and flattens the references" the URL regex becomes
    `/\/rest\/v1\/files\?select=id,storage_path,name,size_bytes,note_id,source_path,file_date,preview_path,file_references\(note_id\)&workspace_id=eq\.w&member_id=eq\.m&order=storage_path&limit=200&offset=0$/`.
  - In "insertFile posts the row…" the expected body gains `source_path: null, file_date: null`.
  - Append:

```js
const plain = (answers) => {
  const { calls, fetchFn } = scripted(answers);
  const store = restFileStore({
    ...site,
    session: fixedSession,
    memberId: "m",
    hiveId: "h",
    fetchFn,
  });
  return { calls, store };
};

test("insertFile sends where the file came from and its date", async () => {
  const { calls, store } = plain([[201, [{ id: "f1" }]]]);
  await store.insertFile({
    workspaceId: "w",
    key: "m/w/o/a.html",
    name: "a.html",
    mime: "text/html",
    size: 4,
    homeId: "n1",
    sourcePath: "o/a.html",
    fileDate: "2024-05-01T10:00:00.000Z",
  });
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.source_path, "o/a.html");
  assert.equal(body.file_date, "2024-05-01T10:00:00.000Z");
});

test("deleteFile deletes the row by id and fails when none came back", async () => {
  const { calls, store } = plain([
    [200, [{ id: "f1" }]],
    [200, []],
  ]);
  await store.deleteFile("f1");
  assert.equal(calls[0].init.method, "DELETE");
  assert.match(calls[0].url, /\/rest\/v1\/files\?id=eq\.f1$/);
  assert.equal(calls[0].init.headers.Prefer, "return=representation");
  await assert.rejects(store.deleteFile("f2"), /File row not deleted: f2/);
});

test("setSource and setPreview call the person-only functions", async () => {
  const { calls, store } = plain([
    [204, ""],
    [204, ""],
    [204, ""],
  ]);
  await store.setSource("f1", "o/a.pdf", "2024-01-01T00:00:00.000Z");
  await store.setPreview("f1", "m/w/.previews/f1.pdf");
  await store.setPreview("f1", null);
  assert.match(calls[0].url, /\/rest\/v1\/rpc\/file_set_source$/);
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    p_file: "f1",
    p_source: "o/a.pdf",
    p_date: "2024-01-01T00:00:00.000Z",
  });
  assert.match(calls[1].url, /\/rest\/v1\/rpc\/file_set_preview$/);
  assert.deepEqual(JSON.parse(calls[1].init.body), {
    p_file: "f1",
    p_path: "m/w/.previews/f1.pdf",
  });
  assert.deepEqual(JSON.parse(calls[2].init.body), {
    p_file: "f1",
    p_path: null,
  });
});

test("a refused setter throws with the database's message", async () => {
  const { store } = plain([
    [400, { message: "only a person sets a file's preview" }],
  ]);
  await assert.rejects(store.setPreview("f1", "x"), /400 only a person/);
});

test("ensureUploadsNote finds the Uploads note, or makes it private", async () => {
  const found = plain([[200, [{ id: "u1" }]]]);
  assert.equal(await found.store.ensureUploadsNote("w"), "u1");
  assert.match(
    found.calls[0].url,
    /\/rest\/v1\/notes\?select=id&workspace_id=eq\.w&path=eq\.Uploads\.md&limit=1$/,
  );
  const made = plain([
    [200, []],
    [201, [{ id: "u2" }]],
  ]);
  assert.equal(await made.store.ensureUploadsNote("w"), "u2");
  assert.deepEqual(JSON.parse(made.calls[1].init.body), {
    hive_id: "h",
    member_id: "m",
    workspace_id: "w",
    path: "Uploads.md",
    title: "Uploads",
    visibility: "private",
    body: "Files you uploaded in the gallery.",
  });
});
```

Run: `node --test tests/import-files-store.test.mjs`
Expected: FAIL (`store.deleteFile is not a function`, URL and body mismatches).

- [ ] **Step 2: Implement** — in `scripts/import-files/store.mjs` change `listFiles`'s select to
      `files?select=id,storage_path,name,size_bytes,note_id,source_path,file_date,preview_path,file_references(note_id)&workspace_id=eq.${ws}&member_id=eq.${memberId}`;
      `insertFile` takes `sourcePath = null, fileDate = null` and adds
      `source_path: sourcePath, file_date: fileDate,` to the body after `size_bytes`; and add to the
      returned object:

```js
    async deleteFile(id) {
      const rows = await rest(`files?id=eq.${q(id)}`, {
        method: "DELETE",
        prefer: "return=representation",
      });
      if (!rows?.length) throw new Error(`File row not deleted: ${id}`);
    },
    async setSource(id, sourcePath, fileDate) {
      await rest("rpc/file_set_source", {
        method: "POST",
        body: { p_file: id, p_source: sourcePath, p_date: fileDate },
      });
    },
    async setPreview(id, key) {
      await rest("rpc/file_set_preview", {
        method: "POST",
        body: { p_file: id, p_path: key },
      });
    },
    // The private note a file without a better home lives in; the gallery's upload makes the
    // same one (web/src/app/gallery/upload.ts).
    async ensureUploadsNote(ws) {
      const found = await rest(
        `notes?select=id&workspace_id=eq.${ws}&path=eq.Uploads.md&limit=1`,
      );
      if (found?.[0]?.id) return found[0].id;
      const made = await rest("notes?select=id", {
        method: "POST",
        prefer: "return=representation",
        body: {
          hive_id: hiveId,
          member_id: memberId,
          workspace_id: ws,
          path: "Uploads.md",
          title: "Uploads",
          visibility: "private",
          body: "Files you uploaded in the gallery.",
        },
      });
      if (!made?.[0]?.id) throw new Error("Uploads note not returned");
      return made[0].id;
    },
```

- [ ] **Step 3: Run the tests**

Run: `node --test tests/import-files-store.test.mjs`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
pnpm exec prettier --write scripts/import-files/store.mjs tests/import-files-store.test.mjs
git status
git add scripts/import-files/store.mjs tests/import-files-store.test.mjs
git commit -m "feat(import): store reads and writes source, date and preview; deletes rows

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task B4: `import-files.mjs` — prune, backfill, deliverables, previews, report, flags

**Files:**

- Modify: `scripts/import-files.mjs` (whole `importFiles`, `parseArgs`, `main`)
- Modify: `tests/import-files.test.mjs:96-104` (its `run()` passes `previews: false`)
- Create: `tests/import-files-tidy.test.mjs`
- Modify: `docs/hosted-db-bringup.md` ("Import a vault's files")

**Interfaces:**

- Consumes: B1 (`walkVault`, `planFiles`, `planDeliverables`, `planBackfill`, `planPrune`,
  `previewFor`, `previewKey`, `storageKey`, `UPLOADS_PATH`), B2 (`bundleHtml`, `convertToPdf`),
  B3 (`listFiles`, `insertFile`, `deleteFile`, `setSource`, `setPreview`, `ensureUploadsNote`,
  `upload`, `removeObject`), A1 (the database functions, in the PGlite test).
- Produces:
  - `importFiles({ folder, workspace, store, memberId, include?, exclude?, dryRun?, concurrency?, maxBytes?, onProgress?, mode? = "import" | "prune" | "backfill", deliverables? = null | string, previews? = true, confirm? = async (report) => boolean, convert? = convertToPdf, bundle? = bundleHtml })`
    → report `{ uploaded, refsAdded, skipped, ambiguous, missing, failed, bytes, prune, pruned, backfilled, previewsMade, previewsFailed }`
    where `prune = null | { count, bytes, notes: string[], files: {name,size}[], cancelled }`.
  - `parseArgs(argv)` → adds `prune`, `backfill`, `deliverables`, `yesDelete`.
  - CLI: `pnpm import:files "<vault>" <workspace> [--prune [--yes-delete] | --backfill | --deliverables <folder>] [--dry-run] …`

- [ ] **Step 1: Keep the existing integration test off LibreOffice** — in
      `tests/import-files.test.mjs`, the `run` helper gains `previews: false,` before `...extra`.

- [ ] **Step 2: Write the failing tests** — `tests/import-files-tidy.test.mjs`:

```js
// The tidy modes of the files import against the real migrations, as the person: clutter is
// skipped, unmentioned deliverables come in with a home, files get their source and date,
// previews are made and retried, and prune deletes only after a yes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setupHive } from "./helpers/hive.mjs";
import { importFiles, parseArgs } from "../scripts/import-files.mjs";
import { storageKey } from "../scripts/import-files/plan.mjs";

const h = await setupHive();
const dani = () => h.person("dani");
const M = h.members.dani;
const W = h.ws.dani;
const folder = mkdtempSync(join(tmpdir(), "vault-tidy-"));
const put = (rel, data, when) => {
  mkdirSync(dirname(join(folder, rel)), { recursive: true });
  writeFileSync(join(folder, rel), data);
  if (when) utimesSync(join(folder, rel), when, when);
};
const note = async (path, body, created_at) => {
  put(path, body);
  const [r] = await h.as(
    dani(),
    `insert into public.notes (hive_id, member_id, workspace_id, path, title, body, created_at)
     values ($1, $2, $3, $4, $4, $5, $6) returning id`,
    [h.hive, M, W, path, body, created_at],
  );
  await h.db.query("update public.notes set created_at = $2 where id = $1", [
    r.id,
    created_at,
  ]);
  return r.id;
};
const rows = () =>
  h.as(
    dani(),
    `select id, name, kind, source_path, file_date, preview_path, note_id, storage_path
       from public.files where workspace_id = $1 order by name`,
    [W],
  );
const row = async (name) => (await rows()).find((r) => r.name === name);
const objects = async () =>
  (
    await h.as(
      dani(),
      `select name from storage.objects where bucket_id = 'files' and name like $1 order by name`,
      [`${M}/${W}/%`],
    )
  ).map((r) => r.name);

const pgStore = {
  findWorkspace: async () => W,
  listNotes: (ws) =>
    h.as(
      dani(),
      `select id, path, created_at::text from public.notes where workspace_id = $1`,
      [ws],
    ),
  async listFiles(ws) {
    const r = await h.as(
      dani(),
      `select f.id, f.storage_path, f.name, f.size_bytes, f.note_id, f.source_path,
              to_char(f.file_date at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as file_date,
              f.preview_path,
              coalesce(array_agg(r.note_id) filter (where r.note_id is not null), '{}') as refs
         from public.files f left join public.file_references r on r.file_id = f.id
        where f.workspace_id = $1 group by f.id`,
      [ws],
    );
    return r.map((x) => ({ ...x, refs: x.refs.map(String) }));
  },
  async upload({ key }) {
    await h.as(
      dani(),
      `insert into storage.objects (bucket_id, name) values ('files', $1)`,
      [key],
    );
  },
  async findFileByKey(key) {
    const [r] = await h.as(
      dani(),
      `select id, note_id from public.files where storage_path = $1`,
      [key],
    );
    return r ?? null;
  },
  removeObject: (key) =>
    h.as(
      dani(),
      `delete from storage.objects where bucket_id = 'files' and name = $1`,
      [key],
    ),
  async insertFile({
    workspaceId,
    key,
    name,
    mime,
    size,
    homeId,
    sourcePath = null,
    fileDate = null,
  }) {
    const [r] = await h.as(
      dani(),
      `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, mime, size_bytes, source_path, file_date)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [
        h.hive,
        M,
        workspaceId,
        homeId,
        key,
        name,
        mime,
        size,
        sourcePath,
        fileDate,
      ],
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
  async deleteFile(id) {
    const r = await h.as(
      dani(),
      `delete from public.files where id = $1 returning id`,
      [id],
    );
    if (!r.length) throw new Error(`File row not deleted: ${id}`);
  },
  setSource: (id, p, d) =>
    h.as(dani(), `select public.file_set_source($1, $2, $3)`, [id, p, d]),
  setPreview: (id, key) =>
    h.as(dani(), `select public.file_set_preview($1, $2)`, [id, key]),
  async ensureUploadsNote(ws) {
    const [found] = await h.as(
      dani(),
      `select id from public.notes where workspace_id = $1 and path = 'Uploads.md'`,
      [ws],
    );
    if (found) return found.id;
    const [made] = await h.as(
      dani(),
      `insert into public.notes (hive_id, member_id, workspace_id, path, title, body, visibility)
       values ($1, $2, $3, 'Uploads.md', 'Uploads', 'Files you uploaded in the gallery.', 'private') returning id`,
      [h.hive, M, ws],
    );
    return made.id;
  },
};

const converted = [];
const fakeConvert = async (input) => {
  converted.push(input);
  if (input.includes("broken"))
    throw new Error("conversion failed (exit 1): bad file");
  const dir = mkdtempSync(join(tmpdir(), "fake-pdf-"));
  writeFileSync(join(dir, "x.pdf"), "%PDF-1.4 fake");
  return { pdf: join(dir, "x.pdf"), cleanup: () => {} };
};
const run = (extra = {}) =>
  importFiles({
    folder,
    workspace: "Main",
    store: pgStore,
    memberId: M,
    concurrency: 1,
    convert: fakeConvert,
    ...extra,
  });

const MAY = new Date(Date.UTC(2024, 4, 1, 10));
let aldar, proposals;
test("setup", async () => {
  aldar = await note(
    "outputs/decks/Aldar/Aldar.md",
    "![[pitch.html]] ![[build.py]] ![[Aldar deck.pptx]]",
    "2024-01-01",
  );
  await note("outputs/decks/Aldar/later.md", "nothing", "2025-01-01");
  proposals = await note(
    "outputs/proposals/Proposals.md",
    "nothing",
    "2024-02-01",
  );
  put("outputs/decks/Aldar/pitch.html", "<h1>pitch</h1>", MAY);
  put("outputs/decks/Aldar/build.py", "print(1)");
  put("outputs/decks/Aldar/Aldar deck.pptx", "pptx");
  put("outputs/decks/Aldar/multi/index.html", `<img src="img/a.png">`);
  put("outputs/decks/Aldar/multi/img/a.png", "PNG");
  put("outputs/decks/Aldar/broken.pptx", "pptx");
  put("outputs/decks/Aldar/_source/raw.pdf", "%PDF");
  put("outputs/decks/Aldar/assets/logo.pdf", "%PDF");
  put("outputs/proposals/sub/Offer.pdf", "%PDF");
  put("outputs/loose.docx", "docx");
  put("outputs/data.json", "{}");
  put("sources/x.pdf", "%PDF");
});

test("a dry run of the import with deliverables writes nothing and says what it would do", async () => {
  const r = await run({ dryRun: true, deliverables: "outputs" });
  assert.deepEqual(
    r.uploaded.map((u) => u.path),
    [
      "outputs/decks/Aldar/Aldar deck.pptx",
      "outputs/decks/Aldar/broken.pptx",
      "outputs/decks/Aldar/multi/index.html",
      "outputs/decks/Aldar/pitch.html",
      "outputs/loose.docx",
      "outputs/proposals/sub/Offer.pdf",
    ],
  );
  assert.deepEqual(r.uploaded.filter((u) => u.deliverable).length, 4);
  assert.deepEqual(
    r.skipped.filter((s) => s.reason === "clutter").map((s) => s.path),
    ["outputs/decks/Aldar/build.py"],
  );
  assert.deepEqual(
    r.previewsMade.map((p) => [p.path, p.kind]),
    [
      ["outputs/decks/Aldar/Aldar deck.pptx", "pdf"],
      ["outputs/decks/Aldar/broken.pptx", "pdf"],
      ["outputs/decks/Aldar/multi/index.html", "html"],
      ["outputs/loose.docx", "pdf"],
    ],
  );
  assert.equal((await rows()).length, 0);
  assert.equal((await objects()).length, 0);
  assert.equal(converted.length, 0);
  // No Uploads note is made on a dry run.
  assert.equal(
    (
      await h.as(
        dani(),
        `select id from public.notes where path = 'Uploads.md' and workspace_id = $1`,
        [W],
      )
    ).length,
    0,
  );
});

test("the run brings in mentioned and unmentioned documents with source, date, kind and home", async () => {
  const r = await run({ deliverables: "outputs" });
  assert.deepEqual(r.failed, []);
  const all = await rows();
  assert.deepEqual(all.map((x) => x.name).sort(), [
    "Aldar deck.pptx",
    "Offer.pdf",
    "broken.pptx",
    "index.html",
    "loose.docx",
    "pitch.html",
  ]);
  const pitch = await row("pitch.html");
  assert.equal(pitch.kind, "web");
  assert.equal(pitch.source_path, "outputs/decks/Aldar/pitch.html");
  assert.equal(new Date(pitch.file_date).toISOString(), MAY.toISOString());
  assert.equal(pitch.note_id, aldar);
  assert.equal((await row("index.html")).note_id, aldar); // nearest folder with a note
  assert.equal((await row("Offer.pdf")).note_id, proposals); // an ancestor folder's note
  const [uploads] = await h.as(
    dani(),
    `select id, visibility from public.notes where path = 'Uploads.md' and workspace_id = $1`,
    [W],
  );
  assert.equal((await row("loose.docx")).note_id, uploads.id); // no note above it in outputs
});

test("previews: Office files get a PDF copy, a multi-file page a bundled copy, a self-contained page none", async () => {
  const deck = await row("Aldar deck.pptx");
  assert.equal(deck.preview_path, `${M}/${W}/.previews/${deck.id}.pdf`);
  const multi = await row("index.html");
  assert.equal(multi.preview_path, `${M}/${W}/.previews/${multi.id}.html`);
  assert.equal((await row("pitch.html")).preview_path, null);
  assert.equal((await row("broken.pptx")).preview_path, null);
  const objs = await objects();
  assert.ok(objs.includes(deck.preview_path));
  assert.ok(objs.includes(multi.preview_path));
});

test("a failed preview is reported and tried again on the next run; made ones are not", async () => {
  const before = converted.length;
  const r = await run({ deliverables: "outputs" });
  assert.deepEqual(r.uploaded, []);
  assert.deepEqual(r.previewsMade, []);
  assert.deepEqual(r.previewsFailed, [
    {
      path: "outputs/decks/Aldar/broken.pptx",
      reason: "conversion failed (exit 1): bad file",
    },
  ]);
  assert.deepEqual(
    converted.slice(before).map((p) => p.split("/").pop()),
    ["broken.pptx"],
  );
});

test("--backfill gives files imported before this change their source and date, once", async () => {
  put("outputs/old.pdf", "%PDF", MAY);
  const key = storageKey(M, W, "outputs/old.pdf");
  await pgStore.upload({ key });
  await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, mime, size_bytes)
     values ($1, $2, $3, $4, $5, 'old.pdf', 'application/pdf', 4)`,
    [h.hive, M, W, aldar, key],
  );
  const dry = await run({ mode: "backfill", dryRun: true });
  assert.deepEqual(
    dry.backfilled.map((b) => b.path),
    ["outputs/old.pdf"],
  );
  assert.equal((await row("old.pdf")).source_path, null);
  const real = await run({ mode: "backfill" });
  assert.deepEqual(
    real.backfilled.map((b) => b.path),
    ["outputs/old.pdf"],
  );
  const old = await row("old.pdf");
  assert.equal(old.source_path, "outputs/old.pdf");
  assert.equal(new Date(old.file_date).toISOString(), MAY.toISOString());
  const again = await run({ mode: "backfill" });
  assert.deepEqual(again.backfilled, []);
});

test("--prune lists the clutter, asks, and deletes rows, objects and previews only on yes", async () => {
  const key = storageKey(M, W, "outputs/tool.py");
  await pgStore.upload({ key });
  const [tool] = await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, size_bytes)
     values ($1, $2, $3, $4, $5, 'tool.py', 7) returning id`,
    [h.hive, M, W, aldar, key],
  );
  const later = (
    await h.as(
      dani(),
      `select id from public.notes where path = 'outputs/decks/Aldar/later.md'`,
    )
  )[0].id;
  await pgStore.insertReferences(tool.id, [later]);
  const copy = `${M}/${W}/.previews/${tool.id}.html`;
  await pgStore.upload({ key: copy });
  await pgStore.setPreview(tool.id, copy);
  const keep = await objects();

  let asked = 0;
  const dry = await run({
    mode: "prune",
    dryRun: true,
    confirm: async () => (asked++, true),
  });
  assert.equal(asked, 0);
  assert.deepEqual(
    { count: dry.prune.count, bytes: dry.prune.bytes, notes: dry.prune.notes },
    {
      count: 1,
      bytes: 7,
      notes: ["outputs/decks/Aldar/Aldar.md", "outputs/decks/Aldar/later.md"],
    },
  );
  const no = await run({ mode: "prune", confirm: async () => false });
  assert.equal(no.prune.cancelled, true);
  assert.ok(await row("tool.py"));
  let seen;
  const yes = await run({
    mode: "prune",
    confirm: async (s) => ((seen = s.prune), true),
  });
  assert.equal(seen.count, 1);
  assert.deepEqual(yes.pruned, [{ name: "tool.py", size: 7 }]);
  assert.equal(await row("tool.py"), undefined);
  const left = await objects();
  assert.equal(left.includes(key), false);
  assert.equal(left.includes(copy), false);
  assert.deepEqual(
    left,
    keep.filter((o) => o !== key && o !== copy),
  );
});

test("parseArgs reads the tidy flags and refuses mixed modes", () => {
  assert.deepEqual(
    (({ prune, backfill, deliverables, yesDelete }) => ({
      prune,
      backfill,
      deliverables,
      yesDelete,
    }))(parseArgs(["/v", "Main", "--prune", "--yes-delete"])),
    { prune: true, backfill: false, deliverables: null, yesDelete: true },
  );
  assert.equal(
    parseArgs(["/v", "Main", "--deliverables", "outputs"]).deliverables,
    "outputs",
  );
  assert.equal(
    parseArgs(["/v", "Main", "--backfill", "--dry-run"]).backfill,
    true,
  );
  for (const bad of [
    ["/v", "Main", "--prune", "--backfill"],
    ["/v", "Main", "--prune", "--deliverables", "outputs"],
    ["/v", "Main", "--backfill", "--deliverables", "outputs"],
    ["/v", "Main", "--yes-delete"],
    ["/v", "Main", "--deliverables"],
  ])
    assert.throws(() => parseArgs(bad), /usage/, bad.join(" "));
});
```

Run: `node --test tests/import-files-tidy.test.mjs`
Expected: FAIL (the dry run reports no deliverables, `previewsMade` is undefined).

- [ ] **Step 3: Implement** — in `scripts/import-files.mjs`, update the header comment's usage
      block to:

```js
//   node --env-file=.env scripts/import-files.mjs <folder> <workspace>
//        [--include <path>]... [--exclude <path>]... [--dry-run] [--json]
//        [--concurrency <n>] [--hive <name>]
//        [--deliverables <folder>]      also import the documents no note mentions under it
//        [--prune [--yes-delete]]       delete your clutter files (asks for the word "delete")
//        [--backfill]                   give imported files their vault path and date on disk
//
// Clutter (scripts, build files, archives, configs) is never imported. Every run also makes a
// preview copy where one is missing: a PDF of an Office file (LibreOffice), one self-contained
// page of a web page whose parts sit beside it. Spec of these modes:
// docs/superpowers/specs/2026-12-15-gallery-tidy-design.md
```

Replace the imports and `importFiles` with:

```js
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bundleHtml } from "./import-files/bundle.mjs";
import { convertToPdf } from "./import-files/convert.mjs";
import {
  collectMentions,
  fileIndex,
  MAX_FILE_BYTES,
  planBackfill,
  planDeliverables,
  planFiles,
  planPrune,
  previewFor,
  previewKey,
  storageKey,
  UPLOADS_PATH,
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
const byPath = (x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0);

const emptyReport = () => ({
  uploaded: [],
  refsAdded: [],
  skipped: [],
  ambiguous: [],
  missing: [],
  failed: [],
  bytes: 0,
  prune: null,
  pruned: [],
  backfilled: [],
  previewsMade: [],
  previewsFailed: [],
});

/** Lists the person's clutter files, asks, then deletes each object, its preview and its row. */
async function pruneFiles({ store, ws, dryRun, confirm, report }) {
  const doomed = planPrune(await store.listFiles(ws));
  const paths = new Map((await store.listNotes(ws)).map((n) => [n.id, n.path]));
  const noteIds = new Set(doomed.flatMap((r) => [r.note_id, ...(r.refs ?? [])]).filter(Boolean));
  report.prune = {
    count: doomed.length,
    bytes: doomed.reduce((t, r) => t + (Number(r.size_bytes) || 0), 0),
    notes: [...noteIds].map((id) => paths.get(id) ?? id).sort(),
    files: doomed.map((r) => ({ name: r.name, size: Number(r.size_bytes) || 0 })),
    cancelled: false,
  };
  if (dryRun || doomed.length === 0) return;
  if (!(await confirm(report))) {
    report.prune.cancelled = true;
    return;
  }
  for (const r of doomed) {
    try {
      // The content goes first, as in the gallery's own delete; the row can be deleted again.
      await store.removeObject(r.storage_path);
      if (r.preview_path) await store.removeObject(r.preview_path);
      await store.deleteFile(r.id);
      report.pruned.push({ name: r.name, size: Number(r.size_bytes) || 0 });
    } catch (e) {
      report.failed.push({ path: r.name, error: message(e) });
    }
  }
}

async function backfillFiles({ store, ws, files, memberId, dryRun, report }) {
  const existing = new Map((await store.listFiles(ws)).map((f) => [f.storage_path, f]));
  const todo = planBackfill({ files, existing, memberId, workspaceId: ws });
  for (const t of todo) {
    if (dryRun) {
      report.backfilled.push({ path: t.path });
      continue;
    }
    try {
      await store.setSource(t.fileId, t.sourcePath, t.fileDate);
      report.backfilled.push({ path: t.path });
    } catch (e) {
      report.failed.push({ path: t.path, error: message(e) });
    }
  }
}

/**
 * A preview copy for every Office file and every web page with parts beside it that has none
 * yet. One at a time: LibreOffice is heavy. A failure is reported and tried again next run.
 */
async function makePreviews({ store, ws, memberId, folder, files, dryRun, planned, report, convert, bundle }) {
  const local = new Map(files.map((f) => [storageKey(memberId, ws, f.path), f.path]));
  const todo = (await store.listFiles(ws))
    .filter((r) => !r.preview_path && previewFor(r.name ?? "") && local.has(r.storage_path))
    .map((r) => ({ id: r.id, path: local.get(r.storage_path) }));
  if (dryRun)
    for (const a of planned) if (previewFor(a.path)) todo.push({ id: null, path: a.path });
  todo.sort(byPath);
  for (const { id, path } of todo) {
    const kind = previewFor(path);
    const full = join(folder, path);
    let made = null;
    try {
      if (kind === "html") {
        const b = bundle(full);
        if (b.status === "self-contained") continue;
        if (b.status === "refused") {
          report.previewsFailed.push({ path, reason: b.reason });
          continue;
        }
        if (dryRun) {
          report.previewsMade.push({ path, kind });
          continue;
        }
        const dir = mkdtempSync(join(tmpdir(), "hive-bundle-"));
        writeFileSync(join(dir, "page.html"), b.html);
        made = { file: join(dir, "page.html"), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
      } else {
        if (dryRun) {
          report.previewsMade.push({ path, kind });
          continue;
        }
        const c = await convert(full);
        made = { file: c.pdf, cleanup: c.cleanup };
      }
      const key = previewKey(memberId, ws, id, kind);
      await store.upload({
        key,
        localPath: made.file,
        size: statSync(made.file).size,
        mime: kind === "pdf" ? "application/pdf" : "text/html",
      });
      await store.setPreview(id, key);
      report.previewsMade.push({ path, kind });
    } catch (e) {
      report.previewsFailed.push({ path, reason: message(e) });
    } finally {
      made?.cleanup();
    }
  }
}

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
  mode = "import",
  deliverables = null,
  previews = true,
  confirm = async () => false,
  convert = convertToPdf,
  bundle = bundleHtml,
}) {
  const ws = await store.findWorkspace(workspace);
  if (!ws) throw new Error(`No workspace "${workspace}" of yours in this hive`);
  const report = emptyReport();
  if (mode === "prune") {
    await pruneFiles({ store, ws, dryRun, confirm, report });
    return report;
  }
  const { notes, files } = walkVault(folder, { include, exclude });
  if (mode === "backfill") {
    await backfillFiles({ store, ws, files, memberId, dryRun, report });
    return report;
  }

  const { byFile, ambiguous, missing } = collectMentions(notes, fileIndex(files), {
    root: resolve(folder),
  });
  report.ambiguous = ambiguous;
  report.missing = missing;
  const hiveNotes = new Map(
    (await store.listNotes(ws)).map((n) => [n.path, { id: n.id, created_at: n.created_at }]),
  );
  const existing = new Map(
    (await store.listFiles(ws)).map((f) => [f.storage_path, { ...f, refs: new Set(f.refs) }]),
  );
  const actions = planFiles({ files, byFile, hiveNotes, existing, memberId, workspaceId: ws, maxBytes });
  if (deliverables) {
    let uploadsId = hiveNotes.get(UPLOADS_PATH)?.id ?? null;
    if (!uploadsId)
      uploadsId = dryRun ? "(the Uploads note, made by the real run)" : await store.ensureUploadsNote(ws);
    actions.push(
      ...planDeliverables({
        files,
        byFile,
        hiveNotes,
        existing,
        memberId,
        workspaceId: ws,
        folder: deliverables,
        uploadsId,
        maxBytes,
      }),
    );
    actions.sort(byPath);
  }
  report.skipped = actions
    .filter((a) => a.do === "skip")
    .map(({ path, reason, size }) => ({ path, reason, size }));
  const work = actions.filter((a) => a.do !== "skip");
  const uploadedEntry = (a) => ({ path: a.path, size: a.size, ...(a.deliverable ? { deliverable: true } : {}) });

  if (dryRun) {
    for (const a of work)
      if (a.do === "upload") {
        report.uploaded.push(uploadedEntry(a));
        report.bytes += a.size;
      } else report.refsAdded.push({ path: a.path, count: a.refIds.length });
    if (previews)
      await makePreviews({
        store, ws, memberId, folder, files, dryRun: true, report, convert, bundle,
        planned: work.filter((a) => a.do === "upload"),
      });
    return report;
  }

  // Here follow `one(a)`, the workers and the sort of uploaded/refsAdded/failed exactly as in
  // the current file (scripts/import-files.mjs lines 99-177), with the two changes below.
```

In `one(a)` (current lines 99-160) keep every line, but give `store.insertFile` the two new
fields and push the deliverable flag:

```js
id = await store.insertFile({
  workspaceId: ws,
  key: a.key,
  name: a.name,
  mime: a.mime,
  size: a.size,
  homeId: a.homeId,
  sourcePath: a.sourcePath,
  fileDate: a.fileDate,
});
```

```js
report.uploaded.push(uploadedEntry(a));
report.bytes += a.size;
```

After the workers and the sort of `uploaded`, `refsAdded`, `failed`, before `return report`:

```js
  if (previews)
    await makePreviews({ store, ws, memberId, folder, files, dryRun: false, planned: [], report, convert, bundle });
  for (const k of ["previewsMade", "previewsFailed"]) report[k].sort(byPath);
  return report;
}
```

Replace `USAGE` and `parseArgs` with:

```js
const USAGE =
  "usage: import-files.mjs <folder> <workspace> [--include p]... [--exclude p]... [--dry-run] [--json] [--concurrency n] [--hive name] [--deliverables folder | --prune [--yes-delete] | --backfill]";

export function parseArgs(argv) {
  const opts = {
    include: [],
    exclude: [],
    dryRun: false,
    json: false,
    concurrency: 3,
    prune: false,
    backfill: false,
    deliverables: null,
    yesDelete: false,
    rest: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(USAGE);
      return v;
    };
    if (a === "--include") opts.include.push(value());
    else if (a === "--exclude") opts.exclude.push(value());
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--hive") opts.hive = value();
    else if (a === "--concurrency") opts.concurrency = Number(value());
    else if (a === "--deliverables") opts.deliverables = value();
    else if (a === "--prune") opts.prune = true;
    else if (a === "--backfill") opts.backfill = true;
    else if (a === "--yes-delete") opts.yesDelete = true;
    else opts.rest.push(a);
  }
  const modes = [opts.prune, opts.backfill, opts.deliverables !== null].filter(
    Boolean,
  );
  if (
    opts.rest.length !== 2 ||
    !(opts.concurrency >= 1) ||
    modes.length > 1 ||
    (opts.yesDelete && !opts.prune)
  )
    throw new Error(USAGE);
  return opts;
}
```

In `main`, build the confirmation and pass the mode (replace the `importFiles({...})` call and
the report printing):

```js
  const confirm = async (r) => {
    console.error(
      `Prune: ${r.prune.count} files on the skip list (${mb(r.prune.bytes)}). Notes that lose a file: ${r.prune.notes.join(", ") || "none"}.`,
    );
    for (const f of r.prune.files) console.error(`  ${f.name} (${mb(f.size)})`);
    if (opts.yesDelete) return true;
    if (!process.stdin.isTTY)
      throw new Error("--prune needs a terminal to confirm, or --yes-delete");
    const ask = terminalPrompts();
    try {
      return (await ask.ask('Type "delete" to delete them: ')).trim() === "delete";
    } finally {
      ask.close();
    }
  };
  const report = await importFiles({
    folder,
    workspace,
    include: opts.include,
    exclude: opts.exclude,
    dryRun: opts.dryRun,
    concurrency: opts.concurrency,
    store,
    memberId,
    mode: opts.prune ? "prune" : opts.backfill ? "backfill" : "import",
    deliverables: opts.deliverables,
    confirm,
    onProgress: (i, n, p) => process.stderr.write(`\r${i}/${n} ${p.slice(-60).padEnd(60)}`),
  });
  process.stderr.write("\n");

  const dry = opts.dryRun ? "Dry run, nothing written. Would have: " : "";
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else if (opts.prune) {
    const p = report.prune;
    console.log(
      p.cancelled
        ? "Prune cancelled: nothing deleted."
        : `${dry}${opts.dryRun ? p.count : report.pruned.length} clutter files deleted (${mb(p.bytes)}), ${report.failed.length} failed.`,
    );
    if (opts.dryRun) for (const f of p.files) console.log(`  ${f.name} (${mb(f.size)})`);
  } else if (opts.backfill) {
    console.log(`${dry}${report.backfilled.length} files given their vault path and date, ${report.failed.length} failed.`);
  } else {
    const by = (r) => report.skipped.filter((s) => s.reason === r);
    const unmentioned = report.uploaded.filter((u) => u.deliverable).length;
    console.log(
      `${dry}${report.uploaded.length} uploaded (${mb(report.bytes)}${unmentioned ? `, ${unmentioned} of them unmentioned deliverables` : ""}), ` +
        `${report.refsAdded.length} given new references, ` +
        `${by("already there").length} already there, ${by("changed on disk").length} changed on disk, ` +
        `${by("too big").length} too big, ${by("no note in the hive").length} with no note in the hive, ` +
        `${by("clutter").length} skipped as clutter, ` +
        `${report.ambiguous.length} ambiguous mentions, ${report.missing.length} missing, ` +
        `${report.previewsMade.length} previews made, ${report.previewsFailed.length} previews failed, ` +
        `${report.failed.length} failed.`,
    );
    for (const s of report.skipped.filter((x) => x.reason !== "already there"))
      console.log(`  ${s.reason === "clutter" ? "skipped (clutter)" : s.reason}: ${s.path} (${mb(s.size)})`);
    for (const a of report.ambiguous)
      console.log(`  ambiguous in ${a.note}: ${a.target} -> ${a.candidates.join(" | ")}`);
    for (const m of report.missing) console.log(`  missing in ${m.note}: ${m.target}`);
    for (const p of report.previewsFailed) console.log(`  PREVIEW FAILED ${p.path}: ${p.reason}`);
  }
  for (const f of report.failed) console.log(`  FAILED ${f.path}: ${f.error}`);
  if (report.failed.length) process.exitCode = 1;
}
```

- [ ] **Step 4: Run the tests**

Run: `node --test tests/import-files-tidy.test.mjs tests/import-files.test.mjs tests/import-files-plan.test.mjs tests/import-files-store.test.mjs`
Expected: PASS.

- [ ] **Step 5: The runbook** — in `docs/hosted-db-bringup.md`, at the end of "Import a vault's
      files" (before "## Hosting and the connector"), add:

````markdown
### Tidy: clutter, dates, deliverables, previews

Needs the `gallery_tidy` migration on the project. LibreOffice (`/opt/homebrew/bin/soffice`, or
`SOFFICE=<path>`) makes the PDF copies of Office files. Each command first with `--dry-run`:

1. `pnpm import:files "<vault folder>" Main --prune` lists your files whose type is on the skip
   list (scripts, build files, archives, configs), their size and the notes that lose a
   reference, then asks you to type `delete`. `--yes-delete` skips the question (no terminal).
2. `pnpm import:files "<vault folder>" Main --backfill` gives files imported before this change
   their vault path and modified date.
3. `pnpm import:files "<vault folder>" Main --deliverables outputs` also imports the documents
   under `outputs/` that no note mentions (`html htm pdf pptx ppt docx doc xlsx xls csv`,
   leaving out `_source`, `_superseded`, `node_modules`, `dist`, `build`, `assets`), and makes
   preview copies (an Office file's PDF, one self-contained page of a multi-file deck) under
   `<member>/<workspace>/.previews/`. A failed preview is listed with its reason and tried again
   on the next run.

After a run, the checks above still hold, with `.previews/` left out of the second one, plus:

```sql
-- every preview_path has its object (expect 0 rows)
select f.id, f.preview_path from public.files f
 where f.workspace_id = '<workspace>' and f.preview_path is not null
   and not exists (select 1 from storage.objects o
                    where o.bucket_id = 'files' and o.name = f.preview_path);
```
````

- [ ] **Step 6: Commit**

```bash
pnpm exec prettier --write scripts/import-files.mjs tests/import-files.test.mjs tests/import-files-tidy.test.mjs docs/hosted-db-bringup.md
git status
git add scripts/import-files.mjs tests/import-files.test.mjs tests/import-files-tidy.test.mjs docs/hosted-db-bringup.md
git commit -m "feat(import): prune, backfill, deliverables and preview copies

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task C: Gallery browse — Vault tree, folder filter, dates, sort, default view

Runs in parallel with D. Touches only the files listed here (see the partition rule).

**Files:**

- Modify: `web/src/gallery/filters.ts` (vault folder in the address, filter and server filter;
  default view; `byVaultFolder`)
- Create: `web/src/gallery/vault-tree.ts`, `web/src/gallery/vault-tree.test.ts`
- Create: `web/src/gallery/VaultTree.tsx`, `web/src/gallery/VaultTree.test.tsx`
- Modify: `web/src/gallery/Sidebar.tsx:23-35,141-310`
- Modify: `web/src/gallery/Gallery.tsx:28-40,95-96,126,158-199,472-478,504-519,586-592`
- Modify: `web/src/gallery/useGalleryUrl.ts`
- Modify: `web/src/gallery/text.ts:42-51` (+ `VAULT_HEAD`, `sectionTitle`), `text.test.ts`
- Modify: `web/src/gallery/gallery.module.css` (append)
- Modify: `web/src/app/gallery/load-gallery.ts` (`page()`), `load-gallery.test.ts`
- Modify: `web/src/app/gallery/validate.ts` (`cleanServerFilter`), `validate.test.ts`
- Modify: `web/src/app/dev/gallery/answer-page.ts`
- Create: `web/e2e/gallery-vault.spec.ts`
- Test: `web/src/gallery/filters.test.ts`

**Interfaces:**

- Consumes (A2): `GalleryFile.vaultDir`, `GalleryFile.date`, `dateOf`, `ServerFilter.vault`,
  `GalleryData.vaultFolders`, `VaultFolderCount`, `fixtureVault`, `answerPage`, the `?vault=1`
  dev page; (A1) `gallery_vault_folders(p_hive)`, `files_source_path_idx`.
- Produces:
  - `filters.ts`: `VAULT_PREFIX = "vault:"`; `cleanVaultFolder(v: unknown): string | null`;
    `vaultOf(folder: string | null): string | null`; `inVault(f, folder): boolean`;
    `fromQuery(p, defaultView: View = "session")`; `toQuery(f, defaultView: View = "session")`;
    `byVaultFolder(files): { folder: string | null; files: GalleryFile[] }[]`
  - `vault-tree.ts`: `type VaultNode = { path; name; n; children: VaultNode[] }`;
    `vaultTree(rows: VaultFolderCount[]): VaultNode[]`; `OPEN_ON_LOAD = ["outputs"]`;
    `ancestors(path): string[]`
  - `VaultTree` component `{ nodes, current, onFolder(path) }`
  - The URL carries a vault folder as `folder=vault:<path>`.

- [ ] **Step 1: Look first and load the design skill** — load `frontend-design`, read
      `docs/ui-concept.md` and the prototypes in `docs/ui/`. Run `pnpm dev:web`, screenshot
      `/dev/gallery?vault=1` (sidebar and grid) and list what the sidebar needs before writing
      CSS.

- [ ] **Step 2: Write the failing filter tests** — append to `web/src/gallery/filters.test.ts`
      (import `byVaultFolder, cleanVaultFolder, inVault, vaultOf` too):

```ts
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
```

Run: `pnpm --filter @hive-mind/web test src/gallery/filters.test.ts`
Expected: FAIL — `cleanVaultFolder` is not exported.

- [ ] **Step 3: Implement in `filters.ts`** — add after `realDay`:

```ts
/** A vault folder in the gallery's folder filter: `vault:outputs/decks`. */
export const VAULT_PREFIX = "vault:";
const VAULT_MAX = 1024;

/** A vault folder as the address and the server take it: relative, no "." or ".." part, no
 * empty part, no "*" (PostgREST's wildcard) or backslash, at most 1,024 characters. */
export function cleanVaultFolder(v: unknown): string | null {
  if (typeof v !== "string" || v.length === 0 || v.length > VAULT_MAX)
    return null;
  if (/[*\\\u0000-\u001f]/.test(v)) return null;
  if (v.split("/").some((s) => s === "" || s === "." || s === ".."))
    return null;
  return v;
}

/** The vault folder a folder filter names, or null for one of the person's own folders. */
export function vaultOf(folder: string | null): string | null {
  return folder !== null && folder.startsWith(VAULT_PREFIX)
    ? cleanVaultFolder(folder.slice(VAULT_PREFIX.length))
    : null;
}

/** The file came from that vault folder or one below it. */
export function inVault(f: GalleryFile, folder: string): boolean {
  const d = f.vaultDir;
  return d != null && (d === folder || d.startsWith(`${folder}/`));
}

const folderParam = (v: string | null): string | null => {
  const vault = vaultOf(v);
  return vault !== null ? `${VAULT_PREFIX}${vault}` : id(v);
};
```

`fromQuery(p: URLSearchParams, defaultView: View = "session")`: `view: pick(p.get("view"),
VIEWS, defaultView)`, `folder: folderParam(p.get("folder"))`.
`toQuery(f: Filters, defaultView: View = "session")`: `if (f.view !== defaultView)
p.set("view", f.view);`.
In `applyFilters`:

```ts
const vault = vaultOf(f.folder);
const inFolder = f.folder && vault === null ? folderFiles(f.folder) : null;
```

and inside the filter, after the `inFolder` line:
`if (vault !== null && !inVault(x, vault)) return false;`.
In `toServerFilter`:

```ts
const vault = vaultOf(f.folder);
return {
  kinds: f.kinds,
  session: f.session,
  owner: f.owner,
  agent: f.agent,
  folder: vault === null ? f.folder : null,
  vault,
  from: b ? new Date(b.from).toISOString() : null,
  to: b ? new Date(b.to).toISOString() : null,
};
```

Append:

```ts
export type FolderSection = { folder: string | null; files: GalleryFile[] };
const topRank = (t: string | null) =>
  t === "outputs" ? 0 : t === "sources" ? 1 : t === null ? 4 : t === "" ? 3 : 2;

/**
 * The grid by vault folder: the deliverables in outputs first, then sources, then the other
 * top folders by name, then files at the vault's top (""), then files from no vault (null).
 * Files keep the order they come in.
 */
export function byVaultFolder(files: GalleryFile[]): FolderSection[] {
  const groups = new Map<string | null, GalleryFile[]>();
  for (const x of files) {
    const top = x.vaultDir == null ? null : x.vaultDir.split("/")[0]!;
    (groups.get(top) ?? groups.set(top, []).get(top)!).push(x);
  }
  return [...groups]
    .map(([folder, list]) => ({ folder, files: list }))
    .sort(
      (a, b) =>
        topRank(a.folder) - topRank(b.folder) ||
        (a.folder ?? "").localeCompare(b.folder ?? "", undefined, {
          sensitivity: "base",
        }),
    );
}
```

Run: `pnpm --filter @hive-mind/web test src/gallery/filters.test.ts`
Expected: PASS.

- [ ] **Step 4: Write the failing tree tests** — `web/src/gallery/vault-tree.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { ancestors, OPEN_ON_LOAD, vaultTree } from "./vault-tree";

const rows = [
  { folder: "admin", n: 1 },
  { folder: "outputs", n: 6 },
  { folder: "outputs/decks", n: 2 },
  { folder: "outputs/decks/Aldar", n: 2 },
  { folder: "outputs/proposals", n: 2 },
  { folder: "sources", n: 2 },
  { folder: "sources/zain", n: 1 },
  { folder: "sources/e&", n: 1 },
  { folder: "Zeta", n: 4 },
];

describe("vaultTree", () => {
  it("nests folders by path with their counts: outputs, sources, then the rest by name", () => {
    const tree = vaultTree(rows);
    expect(tree.map((t) => [t.name, t.n])).toEqual([
      ["outputs", 6],
      ["sources", 2],
      ["admin", 1],
      ["Zeta", 4],
    ]);
    expect(tree[0]!.children.map((c) => c.path)).toEqual([
      "outputs/decks",
      "outputs/proposals",
    ]);
    expect(tree[0]!.children[0]!.children).toEqual([
      { path: "outputs/decks/Aldar", name: "Aldar", n: 2, children: [] },
    ]);
    expect(tree[1]!.children.map((c) => c.name)).toEqual(["e&", "zain"]);
  });

  it("leaves out a folder whose parent is missing or whose path is not clean", () => {
    expect(
      vaultTree([
        { folder: "a/b", n: 1 },
        { folder: "../x", n: 1 },
        { folder: "", n: 9 },
      ]),
    ).toEqual([]);
  });

  it("opens outputs on load and every folder above a chosen one", () => {
    expect(OPEN_ON_LOAD).toEqual(["outputs"]);
    expect(ancestors("outputs/decks/Aldar")).toEqual([
      "outputs",
      "outputs/decks",
    ]);
    expect(ancestors("admin")).toEqual([]);
  });
});
```

`web/src/gallery/VaultTree.test.tsx`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { vaultTree } from "./vault-tree";
import { VaultTree } from "./VaultTree";

const nodes = vaultTree([
  { folder: "outputs", n: 6 },
  { folder: "outputs/decks", n: 2 },
  { folder: "sources", n: 2 },
  { folder: "sources/zain", n: 1 },
]);
const html = (current: string | null) =>
  renderToStaticMarkup(
    <VaultTree nodes={nodes} current={current} onFolder={() => {}} />,
  );

describe("VaultTree", () => {
  it("shows the Vault heading, each folder with its count, outputs open and sources closed", () => {
    const out = html(null);
    expect(out).toContain(">Vault</h2>");
    expect(out).toMatch(/outputs<\/span> <span[^>]*>6</);
    expect(out).toMatch(/decks<\/span> <span[^>]*>2</);
    expect(out).not.toContain("zain");
    expect(out).toContain('aria-expanded="true"');
    expect(out).toContain('aria-expanded="false"');
  });

  it("opens the branch of the chosen folder and marks it pressed", () => {
    const out = html("sources/zain");
    expect(out).toMatch(/aria-pressed="true"[^>]*><span[^>]*>zain</);
  });

  it("draws nothing without vault folders", () => {
    expect(
      renderToStaticMarkup(
        <VaultTree nodes={[]} current={null} onFolder={() => {}} />,
      ),
    ).toBe("");
  });
});
```

Run: `pnpm --filter @hive-mind/web test src/gallery/vault-tree.test.ts src/gallery/VaultTree.test.tsx`
Expected: FAIL — modules not found.

- [ ] **Step 5: Implement the tree** — `web/src/gallery/vault-tree.ts`:

```ts
// The vault's folders as a tree, from the database's counts (gallery_vault_folders): each row is
// a folder path and how many readable files sit at or below it. Pure.
import { cleanVaultFolder } from "./filters";
import type { VaultFolderCount } from "./types";

export type VaultNode = {
  path: string;
  name: string;
  n: number;
  children: VaultNode[];
};

/** Open when the gallery loads: the deliverables. */
export const OPEN_ON_LOAD = ["outputs"];

const rank = (name: string) =>
  name === "outputs" ? 0 : name === "sources" ? 1 : 2;
const byName = (a: VaultNode, b: VaultNode) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export function vaultTree(rows: VaultFolderCount[]): VaultNode[] {
  const byPath = new Map<string, VaultNode>();
  const roots: VaultNode[] = [];
  const depth = (p: string) => p.split("/").length;
  const clean = rows
    .filter((r) => cleanVaultFolder(r.folder) === r.folder)
    .sort((a, b) => depth(a.folder) - depth(b.folder));
  for (const r of clean) {
    const cut = r.folder.lastIndexOf("/");
    const node: VaultNode = {
      path: r.folder,
      name: cut === -1 ? r.folder : r.folder.slice(cut + 1),
      n: r.n,
      children: [],
    };
    if (cut === -1) roots.push(node);
    else {
      const parent = byPath.get(r.folder.slice(0, cut));
      if (!parent) continue;
      parent.children.push(node);
    }
    byPath.set(r.folder, node);
  }
  const order = (list: VaultNode[]) => {
    list.sort(byName);
    for (const x of list) order(x.children);
  };
  order(roots);
  return roots.sort((a, b) => rank(a.name) - rank(b.name) || byName(a, b));
}

/** Every folder above `path`, outermost first. */
export function ancestors(path: string): string[] {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}
```

`web/src/gallery/VaultTree.tsx`:

```tsx
"use client";

// The vault's own folders in the sidebar, above the person's folders: a tree with a count
// beside each folder. Choosing one is a filter on its vault path (one request when the loaded
// files cannot answer); opening and closing a branch is the tree's own state and asks nothing.
import { useState } from "react";
import { Chevron } from "./icons";
import { VAULT_HEAD } from "./text";
import { ancestors, OPEN_ON_LOAD, type VaultNode } from "./vault-tree";
import s from "./gallery.module.css";

export function VaultTree({
  nodes,
  current,
  onFolder,
}: {
  nodes: VaultNode[];
  /** The chosen vault folder's path, or null. */
  current: string | null;
  onFolder(path: string): void;
}) {
  const [open, setOpen] = useState<Set<string>>(
    () => new Set([...OPEN_ON_LOAD, ...(current ? ancestors(current) : [])]),
  );
  if (nodes.length === 0) return null;
  const toggle = (path: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const row = (node: VaultNode, depth: number) => {
    const isOpen = open.has(node.path);
    return (
      <li key={node.path} className={s.folderItem}>
        <div
          className={s.vaultRow}
          style={{ paddingInlineStart: `${depth * 0.75}rem` }}
        >
          {node.children.length > 0 ? (
            <button
              type="button"
              className={s.twisty}
              aria-label={`${isOpen ? "Close" : "Open"} ${node.name}`}
              aria-expanded={isOpen}
              onClick={() => toggle(node.path)}
            >
              <Chevron />
            </button>
          ) : (
            <span className={s.twisty} aria-hidden="true" />
          )}
          <button
            type="button"
            className={s.rowButton}
            aria-pressed={current === node.path}
            onClick={() => onFolder(node.path)}
          >
            <span className={s.rowName}>{node.name}</span>{" "}
            <span className={s.count}>{node.n}</span>
          </button>
        </div>
        {isOpen && node.children.length > 0 && (
          <ul role="list" className={s.folderList}>
            {node.children.map((c) => row(c, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div role="group" aria-labelledby="gallery-vault" className={s.folders}>
      <h2 id="gallery-vault" className={s.sideHead}>
        {VAULT_HEAD}
      </h2>
      <ul role="list" className={s.folderList}>
        {nodes.map((n) => row(n, 0))}
      </ul>
    </div>
  );
}
```

In `web/src/gallery/text.ts` add `import { dateOf } from "./filters";`, change `metaLine` to use
`shortDate(dateOf(f), now)`, and add:

```ts
export const VAULT_HEAD = "Vault";

/** The heading of a section of the grid by vault folder. */
export function sectionTitle(folder: string | null): string {
  if (folder === null) return "Not from the vault";
  return folder === "" ? "Top of the vault" : folder;
}
```

Add to `text.test.ts`:

```ts
describe("vault text", () => {
  it("dates a vault file by its date on disk", () => {
    expect(
      metaLine(
        file({
          created_at: "2026-11-03T09:00:00.000Z",
          date: "2025-12-31T23:59:59.000Z",
        }),
        NOW,
      ),
    ).toContain("2025");
  });
  it("names the grid's sections", () => {
    expect(sectionTitle("outputs")).toBe("outputs");
    expect(sectionTitle("")).toBe("Top of the vault");
    expect(sectionTitle(null)).toBe("Not from the vault");
    expect(VAULT_HEAD).toBe("Vault");
  });
});
```

(import `sectionTitle`, `VAULT_HEAD`; `file` and `NOW` are the test file's own helpers; if
`shortDate` writes a year differently for that date, assert on what `shortDate` gives for
`"2025-12-31T23:59:59.000Z"` instead, the point being the `date`, not `created_at`, is used.)

Append to `web/src/gallery/gallery.module.css` (no colour values: colours come from the classes
already used, and tokens):

```css
/* The Vault tree: a disclosure button, then the row's button, indented per level. */
.vaultRow {
  display: flex;
  align-items: center;
  gap: 0.125rem;
}
.twisty {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}
.twisty svg {
  transition: transform 0.15s ease;
}
.twisty[aria-expanded="true"] svg {
  transform: rotate(90deg);
}
.vaultRow .rowButton {
  flex: 1;
  min-inline-size: 0;
}
/* The grid by vault folder. */
.sections {
  display: grid;
  gap: 1.5rem;
}
.sectionHead {
  margin: 0 0 0.5rem;
  font: inherit;
  font-weight: 600;
}
```

Run: `pnpm --filter @hive-mind/web test src/gallery`
Expected: PASS (including `no-literals.test.ts`).

- [ ] **Step 6: The sidebar** — in `web/src/gallery/Sidebar.tsx` import
      `{ VaultTree } from "./VaultTree"` and `type { VaultNode } from "./vault-tree"`; add to
      `SidebarProps`:

```ts
  /** The vault's folders, from the database's counts; empty without vault files. */
  vault: VaultNode[];
  /** The chosen vault folder's path, or null. */
  vaultFolder: string | null;
  onVaultFolder(path: string): void;
```

and render `<VaultTree nodes={props.vault} current={props.vaultFolder}
onFolder={props.onVaultFolder} />` between the Scope group and the "My folders" group. Update
the file's header comment: "…the three scopes with their counts, the vault's own folders, then
the person's own folders…".

- [ ] **Step 7: The loader asks for the counts and filters a vault folder** — write the failing
      tests first, in `web/src/app/gallery/load-gallery.test.ts`:
  - In `stub()`: add `"like"` to the chain methods; add `rpc?: (name: string) => Res` to its
    options; add

```ts
const rpcCalls: { name: string; params: unknown }[] = [];
const rpc = vi.fn((name: string, params: unknown) => {
  rpcCalls.push({ name, params });
  made.push({ name: `rpc:${name}`, at: answered });
  return Promise.resolve(opts.rpc ? opts.rpc(name) : ok([])).then((r) => {
    answered += 1;
    return r;
  });
});
```

    and return `db: { from, auth, storage, rpc } as never`, plus `rpc` in the returned object.

- In "reads files, folders and memberships in the second wave…" the second wave becomes
  `["files", "gallery_folder_files", "gallery_folders", "members", "rpc:gallery_vault_folders"]`;
  in "answers an empty first page…" the expected data gains `vaultFolders: []`.
- Append:

```ts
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
    expect(t.rpc).toHaveBeenCalledTimes(1);
    expect(t.rpc).toHaveBeenCalledWith("gallery_vault_folders", {
      p_hive: HIVE,
    });
    expect(data.vaultFolders).toEqual([
      { folder: "outputs", n: 3 },
      { folder: "outputs/decks", n: 2 },
    ]);
  });

  it("a failed count costs the tree, not the page", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = stub(world({ files: [file(1)] }), {
      rpc: () => ({
        data: null,
        error: { message: "boom", code: "XX000", details: "Secret" },
      }),
    });
    const data = await loaded(t);
    expect(data.files).toHaveLength(1);
    expect(data.vaultFolders).toEqual([]);
    expect(JSON.stringify(log.mock.calls)).not.toContain("Secret");
  });

  it("loadPage asks no counts and filters a vault folder by its escaped source_path prefix", async () => {
    const t = stub(world({ files: [file(1)] }));
    await loadPage(t.db, { ...NO_FILTER, vault: "sources/e&/a_b%c" }, null);
    const [q] = table(t, "files");
    expect(op(q!, "like").map(([, a]) => a)).toEqual([
      ["source_path", "sources/e&/a\\_b\\%c/%"],
    ]);
    expect(op(q!, "eq").map(([, a]) => a)).toEqual([["hive_id", HIVE]]);
    expect(t.rpc).not.toHaveBeenCalled();
  });
});
```

Run: `pnpm --filter @hive-mind/web test src/app/gallery/load-gallery.test.ts`
Expected: FAIL (no rpc call, no `like`).

Then in `web/src/app/gallery/load-gallery.ts`:

```ts
/** The page loader also reads the vault's folder counts, through the database's function. */
type PageDb = Db & Pick<SupabaseClient, "rpc">;
const VAULT_FOLDERS = "gallery_vault_folders";

/** A vault folder as a LIKE prefix: its own % _ \ escaped, then everything below it. */
const likePrefix = (folder: string) => `${folder.replace(/[\\%_]/g, "\\$&")}/%`;
```

`page(db: PageDb, …)`, `loadGallery(db: PageDb)`, `loadPage(db: PageDb, …)`. In `page()` after
the folder filter: `if (filter.vault) index = index.like("source_path", likePrefix(filter.vault));`.
Add a sixth read to the second wave's `Promise.all` and name it `vault`:

```ts
    first
      ? (db.rpc(VAULT_FOLDERS, { p_hive: hiveId }) as unknown as Promise<Res>)
      : none,
```

After the failure checks (it is not one of them):

```ts
// A failure costs the Vault tree, not the page.
const vaultFolders = failed("vault folders query", vault)
  ? []
  : rows(vault)
      .map((r) => ({ folder: text(r.folder), n: Number(r.n) || 0 }))
      .filter((r) => r.folder !== "");
```

and `vaultFolders,` in the returned `data` (after `memberships`). Update the wave comment above
`page()`: wave 2 also holds "for the first page, the vault's folder counts".

Run: `pnpm --filter @hive-mind/web test src/app/gallery/load-gallery.test.ts`
Expected: PASS.

- [ ] **Step 8: The server action accepts a clean vault folder** — in
      `web/src/app/gallery/validate.ts` import `{ cleanVaultFolder } from "../../gallery/filters"`
      and replace A2's temporary refusal with:

```ts
// A vault folder goes to the database as a LIKE prefix with its wildcards escaped
// (load-gallery.ts); `*`, PostgREST's own wildcard, is refused here.
const vf =
  vault === undefined || vault === null ? null : cleanVaultFolder(vault);
if (vault != null && vf === null) return null;
if (vf !== null && d !== null) return null; // one folder at a time
```

returning `vault: vf`. Replace A2's validate test with:

```ts
it("takes a clean vault folder, refuses a dirty one or one beside a gallery folder", () => {
  const base = {
    kinds: [],
    session: null,
    owner: null,
    agent: null,
    folder: null,
    from: null,
    to: null,
  };
  expect(cleanServerFilter({ ...base, vault: "outputs/decks" })).toMatchObject({
    vault: "outputs/decks",
  });
  expect(cleanServerFilter(base)).toMatchObject({ vault: null });
  for (const bad of ["../x", "/x", "a/*", "", 7, ["a"]])
    expect(cleanServerFilter({ ...base, vault: bad })).toBeNull();
  expect(
    cleanServerFilter({
      ...base,
      vault: "outputs",
      folder: "00000000-0000-4000-8000-000000000001",
    }),
  ).toBeNull();
});
```

In `web/src/app/dev/gallery/answer-page.ts` import `inVault` and add to the `.filter((f) => …)`
condition: `&& (!filter.vault || inVault(f, filter.vault))`.

Run: `pnpm --filter @hive-mind/web test src/app/gallery`
Expected: PASS.

- [ ] **Step 9: The screen** — `web/src/gallery/useGalleryUrl.ts`:

```ts
export function useGalleryUrl(
  defaultView: View = "session",
): [Filters, (next: Filters) => void] {
  const params = useSearchParams();
  const [filters, setFilters] = useState<Filters>(() =>
    fromQuery(new URLSearchParams(params?.toString() ?? ""), defaultView),
  );
  const update = useCallback(
    (next: Filters) => {
      setFilters(next);
      const p = new URLSearchParams(window.location.search);
      for (const key of KEYS) p.delete(key);
      for (const [key, value] of new URLSearchParams(
        toQuery(next, defaultView),
      ))
        p.set(key, value);
      const query = p.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}`,
      );
    },
    [defaultView],
  );
  return [filters, update];
}
```

(import `type { Filters, View }`).

`web/src/gallery/Gallery.tsx`:

- Imports: add `byVaultFolder, dateOf, VAULT_PREFIX, vaultOf` from `./filters`;
  `sectionTitle` from `./text`; `vaultTree` from `./vault-tree`.
- `newestFirst` becomes
  `(a, b) => dateOf(b).localeCompare(dateOf(a)) || b.id.localeCompare(a.id)`.
- Replace `const [filters, setFilters] = useGalleryUrl();` with:

```ts
const vaultNodes = useMemo(
  () => vaultTree(data.vaultFolders ?? []),
  [data.vaultFolders],
);
// With vault files the gallery opens as the grid by folder, the deliverables first.
const [filters, setFilters] = useGalleryUrl(
  vaultNodes.length > 0 ? "grid" : "session",
);
```

- Replace the `serverKey` computation (lines 158-161) with:

```ts
// The server is asked only when the loaded files cannot answer. A vault folder whose whole
// answer is in (asked without kinds or dates, no next page) answers its kind, date and name
// narrowing here, with no request.
const asServer = toServerFilter(filters, now);
const wideKey = JSON.stringify({
  ...asServer,
  kinds: [],
  from: null,
  to: null,
});
const settled =
  asServer.vault !== null &&
  serverResult?.key === wideKey &&
  serverResult.next === null
    ? serverResult
    : null;
const serverKey =
  settled === null && needsServer(filters, next === null)
    ? JSON.stringify(asServer)
    : null;
```

- `pool` becomes:

```ts
const pool = settled
  ? settled.files
  : serverKey !== null && serverResult?.key === serverKey
    ? serverResult.files
    : files;
```

- Replace `groups`/`inOrder` with:

```ts
const vaultFolder = vaultOf(filters.folder);
const groups =
  filters.view === "session" ? groupBySession(shown, sessions) : null;
const sorted = groups ? null : [...shown].sort(newestFirst);
const sections =
  sorted && vaultFolder === null && sorted.some((f) => f.vaultDir != null)
    ? byVaultFolder(sorted)
    : null;
const inOrder = groups
  ? groups.flatMap((g) => g.files)
  : sections
    ? sections.flatMap((x) => x.files)
    : sorted!;
```

- `moreAfter` becomes
  `settled ? null : serverKey === null ? next : serverResult?.key === serverKey ? serverResult.next : null`.
- Pass to `<Sidebar>`: `vault={vaultNodes}`, `vaultFolder={vaultFolder}`,
  `onVaultFolder={(path) => change({ folder: `${VAULT_PREFIX}${path}` })}`.
- Render the grid branch as sections when there are any:

```tsx
              ) : sections ? (
                <div className={s.sections}>
                  {sections.map((sec) => (
                    <section
                      key={sec.folder ?? "-"}
                      aria-label={sectionTitle(sec.folder)}
                    >
                      <h3 className={s.sectionHead}>{sectionTitle(sec.folder)}</h3>
                      <ul role="list" aria-label="Files" className={s.grid}>
                        {sec.files.map(card)}
                      </ul>
                    </section>
                  ))}
                </div>
              ) : (
```

- Update the header comment: chips, search and sort over a fully loaded vault folder make no
  request; the first view is the grid by folder when the hive has vault files.

Run: `pnpm typecheck && pnpm --filter @hive-mind/web test`
Expected: PASS.

- [ ] **Step 10: Write the browser test** — `web/e2e/gallery-vault.spec.ts`:

```ts
import { expect, test, type Page } from "@playwright/test";

// The Vault tree over the dev gallery's vault fixture (?vault=1). With ?more=1 the first page is
// not the whole gallery, so a folder asks the server once; its answer is then complete.
type Call = { name: string; args: unknown[] };
const loads = async (page: Page) =>
  (
    await page.evaluate(
      () =>
        (window as unknown as { __galleryCalls?: Call[] }).__galleryCalls ?? [],
    )
  ).filter((c) => c.name === "loadPage");
const main = (page: Page) => page.getByRole("main", { name: "Gallery" });
const vault = (page: Page) => page.getByRole("group", { name: "Vault" });

async function open(page: Page) {
  await page.goto("/dev/gallery?vault=1&more=1", { waitUntil: "networkidle" });
  await expect(main(page)).toBeVisible();
}

test("the Vault tree mirrors the vault: outputs open first, counts beside each folder", async ({
  page,
}) => {
  await open(page);
  const tree = vault(page);
  await expect(tree.getByRole("button", { name: "outputs 6" })).toBeVisible();
  await expect(tree.getByRole("button", { name: "decks 2" })).toBeVisible();
  await expect(tree.getByRole("button", { name: "zain 1" })).toHaveCount(0);
  await tree.getByRole("button", { name: "Open sources" }).click();
  await expect(tree.getByRole("button", { name: "zain 1" })).toBeVisible();
  const tops = await tree
    .locator(":scope > ul > li > div [aria-pressed]")
    .allTextContents();
  expect(tops.map((t) => t.split(" ")[0])).toEqual([
    "outputs",
    "sources",
    "admin",
  ]);
});

test("with vault files the gallery opens as the grid by folder, outputs first", async ({
  page,
}) => {
  await open(page);
  await expect(
    page
      .getByRole("group", { name: "View" })
      .getByRole("button", { name: "Grid" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(main(page).locator("section h3").first()).toHaveText("outputs");
  expect(new URL(page.url()).searchParams.get("view")).toBeNull();
});

test("a vault folder loads with one request; kind and name then narrow it with none", async ({
  page,
}) => {
  await open(page);
  await vault(page).getByRole("button", { name: "decks 2" }).click();
  await expect.poll(async () => (await loads(page)).length).toBe(1);
  const [first] = await loads(page);
  expect(first!.args[0]).toMatchObject({
    vault: "outputs/decks",
    folder: null,
  });
  expect(new URL(page.url()).searchParams.get("folder")).toBe(
    "vault:outputs/decks",
  );
  await expect(main(page).locator("[data-file]")).toHaveCount(2);

  await page
    .getByRole("group", { name: "Filters" })
    .getByRole("button", { name: /^Type\b/ })
    .click();
  await page
    .getByRole("group", { name: "Type" })
    .getByRole("checkbox", { name: "Web" })
    .check();
  await page.keyboard.press("Escape");
  await page.getByRole("searchbox", { name: "Filter by name" }).fill("pitch");
  await expect(main(page).locator("[data-file]")).toHaveCount(1);
  await page.waitForTimeout(600); // longer than the 250 ms pause before a request
  expect(await loads(page)).toHaveLength(1);
});
```

Run: `pnpm --filter @hive-mind/web test:e2e e2e/gallery-vault.spec.ts e2e/gallery.spec.ts`
Expected: PASS. Then screenshot `/dev/gallery?vault=1` again and compare with Step 1's: the tree
sits above "My folders", counts line up with the existing rows, nothing else moved.

- [ ] **Step 11: Commit**

```bash
pnpm exec prettier --write web/src/gallery/filters.ts web/src/gallery/filters.test.ts web/src/gallery/vault-tree.ts web/src/gallery/vault-tree.test.ts web/src/gallery/VaultTree.tsx web/src/gallery/VaultTree.test.tsx web/src/gallery/Sidebar.tsx web/src/gallery/Gallery.tsx web/src/gallery/useGalleryUrl.ts web/src/gallery/text.ts web/src/gallery/text.test.ts web/src/gallery/gallery.module.css web/src/app/gallery/load-gallery.ts web/src/app/gallery/load-gallery.test.ts web/src/app/gallery/validate.ts web/src/app/gallery/validate.test.ts web/src/app/dev/gallery/answer-page.ts web/e2e/gallery-vault.spec.ts
git status
git add web/src/gallery/filters.ts web/src/gallery/filters.test.ts web/src/gallery/vault-tree.ts web/src/gallery/vault-tree.test.ts web/src/gallery/VaultTree.tsx web/src/gallery/VaultTree.test.tsx web/src/gallery/Sidebar.tsx web/src/gallery/Gallery.tsx web/src/gallery/useGalleryUrl.ts web/src/gallery/text.ts web/src/gallery/text.test.ts web/src/gallery/gallery.module.css web/src/app/gallery/load-gallery.ts web/src/app/gallery/load-gallery.test.ts web/src/app/gallery/validate.ts web/src/app/gallery/validate.test.ts web/src/app/dev/gallery/answer-page.ts web/e2e/gallery-vault.spec.ts
git commit -m "feat(gallery): browse by the vault's folders, newest file date first

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

(`git status` must show no change under `web/src/gallery/preview/`, `Viewer.tsx`,
`FileCard.tsx`, `write.ts`, `actions.ts` or `open-sample.ts`: those are D's.)

---

### Task D: Viewer — web frame, video, audio, preview copies, delete removes the copy

Runs in parallel with C. Touches only the files listed here (see the partition rule).

**Files:**

- Create: `web/src/gallery/preview/plan.ts`, `web/src/gallery/preview/plan.test.ts`
- Create: `web/src/gallery/preview/WebView.tsx`, `web/src/gallery/preview/MediaView.tsx`,
  `web/src/gallery/preview/views.test.tsx`
- Modify: `web/src/gallery/preview/fetchChecked.ts`, `fetchChecked.test.ts`,
  `web/src/gallery/preview/preview.module.css` (append)
- Modify: `web/src/gallery/Viewer.tsx:1-177`
- Modify: `web/src/gallery/FileCard.tsx:25-40`
- Modify: `web/src/app/gallery/write.ts:36-141`, `write.test.ts`
- Modify: `web/src/app/gallery/actions.ts:7-19,44-50`
- Modify: `web/src/app/dev/gallery/open-sample.ts`, `web/src/app/dev/gallery/samples.ts`
- Create: `web/public/dev/sample-page.html`, `web/public/dev/sample.webm`,
  `web/public/dev/sample.ogg`
- Modify: `web/src/next-config.test.ts` (append)
- Create: `web/e2e/gallery-preview.spec.ts`

**Interfaces:**

- Consumes (A2): `OpenLink`, `GalleryFile.preview`, `viewable`, `OFFICE`, `WEB_VIEW_MAX`,
  `PDF_VIEW_MAX`, `TEXT_VIEW_MAX`, `thumbPath` (the loader already signs an Office copy as
  `thumb`), `openSample`, `fixtureVault`, `/dev/gallery?vault=1`; (A1) `files.preview_path`.
- Produces:
  - `preview/plan.ts`: `CSV_VIEW_MAX = 2 MB`;
    `fetchPlan(file, link): { as: "pdf" | "text" | "csv" | "web"; max: number } | "too-big" | null`;
    `pdfThumbOf(file): boolean`
  - `preview/WebView.tsx`: `FRAME_SANDBOX = "allow-scripts"`; `WebView({ html, name })`
  - `preview/MediaView.tsx`: `MediaView({ url, kind: "video" | "audio", name, onFail })`
  - `fetchChecked(url, "web", max)`: accepts `text/html` only, refuses over `max` (`size`)
  - `openIn(db, id): Promise<OpenLink | null>`: web (original or copy, with the download
    disposition), video and audio (plain signed link), Office only with a PDF copy (`copy: "pdf"`)
  - `deleteIn`: removes `[storage_path, preview_path]`, then the row

- [ ] **Step 1: Look first and load the design skill** — load `frontend-design`, read
      `docs/ui-concept.md` and `docs/ui/`. Screenshot the viewer on `/dev/gallery?every=1` with a
      PDF open, and the card grid, before changing them.

- [ ] **Step 2: Write the failing pure tests** — `web/src/gallery/preview/plan.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { GalleryFile, OpenLink } from "../types";
import { CSV_VIEW_MAX, fetchPlan, pdfThumbOf } from "./plan";

const MB = 1024 * 1024;
const file = (over: Partial<GalleryFile>): GalleryFile => ({
  id: "f",
  name: "x",
  kind: "pdf",
  size: 1,
  created_at: "2026-11-20T10:00:00.000Z",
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
const link = (over: Partial<OpenLink>): OpenLink => ({
  url: "u",
  kind: "pdf",
  ...over,
});

describe("fetchPlan", () => {
  it("reads the copy over the original: an Office file opens as its PDF, under the 25 MB cap", () => {
    const deck = file({ kind: "slides", size: 300 * MB, preview: "pdf" });
    expect(fetchPlan(deck, link({ kind: "slides", copy: "pdf" }))).toEqual({
      as: "pdf",
      max: 25 * MB,
    });
    expect(
      fetchPlan(file({ kind: "slides" }), link({ kind: "slides" })),
    ).toBeNull();
    expect(
      fetchPlan(file({ kind: "pdf" }), link({ kind: "pdf", copy: "pdf" })),
    ).toBeNull();
  });

  it("shows a web page up to 60 MB; over that it is too big unless there is a copy", () => {
    expect(
      fetchPlan(file({ kind: "web", size: 60 * MB }), link({ kind: "web" })),
    ).toEqual({ as: "web", max: 60 * MB });
    expect(
      fetchPlan(
        file({ kind: "web", size: 60 * MB + 1 }),
        link({ kind: "web" }),
      ),
    ).toBe("too-big");
    expect(
      fetchPlan(
        file({ kind: "web", size: 500 * MB, preview: "html" }),
        link({ kind: "web", copy: "html" }),
      ),
    ).toEqual({ as: "web", max: 60 * MB });
  });

  it("keeps the old caps and refuses a link for another kind", () => {
    expect(fetchPlan(file({ kind: "pdf" }), link({ kind: "pdf" }))).toEqual({
      as: "pdf",
      max: 25 * MB,
    });
    expect(fetchPlan(file({ kind: "text" }), link({ kind: "text" }))).toEqual({
      as: "text",
      max: 512 * 1024,
    });
    expect(fetchPlan(file({ kind: "csv" }), link({ kind: "csv" }))).toEqual({
      as: "csv",
      max: CSV_VIEW_MAX,
    });
    expect(CSV_VIEW_MAX).toBe(2 * MB);
    expect(fetchPlan(file({ kind: "web" }), link({ kind: "pdf" }))).toBeNull();
    expect(
      fetchPlan(file({ kind: "video" }), link({ kind: "video" })),
    ).toBeNull();
  });
});

describe("pdfThumbOf", () => {
  it("draws page 1 for a PDF or an Office file's PDF copy that has a link", () => {
    expect(pdfThumbOf(file({ kind: "pdf", thumb: "t" }))).toBe(true);
    expect(
      pdfThumbOf(file({ kind: "slides", preview: "pdf", thumb: "t" })),
    ).toBe(true);
    expect(
      pdfThumbOf(file({ kind: "slides", preview: "pdf", thumb: null })),
    ).toBe(false);
    expect(pdfThumbOf(file({ kind: "web", preview: "html", thumb: "t" }))).toBe(
      false,
    );
    expect(pdfThumbOf(file({ kind: "image", thumb: "t" }))).toBe(false);
  });
});
```

`web/src/gallery/preview/views.test.tsx`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MediaView } from "./MediaView";
import { FRAME_SANDBOX, WebView } from "./WebView";

describe("WebView", () => {
  it("frames the page as text with sandbox exactly allow-scripts", () => {
    expect(FRAME_SANDBOX).toBe("allow-scripts");
    const html = renderToStaticMarkup(
      <WebView html={'<p id="x">hi</p>'} name="Deck.html" />,
    );
    const frame = /<iframe[^>]*>/.exec(html)![0];
    expect(frame).toContain('sandbox="allow-scripts"');
    // HTML attribute names are case-blind; React may write srcDoc or srcdoc.
    expect(frame.toLowerCase()).toContain(
      'srcdoc="&lt;p id=&quot;x&quot;&gt;hi&lt;/p&gt;"',
    );
    expect(frame).toContain('title="Deck.html"');
    expect(frame).not.toMatch(/\ssrc=/);
    for (const power of [
      "allow-same-origin",
      "allow-top-navigation",
      "allow-popups",
      "allow-forms",
    ])
      expect(html).not.toContain(power);
    expect(html).toContain(">Full screen</button>");
  });
});

describe("MediaView", () => {
  it("plays video and audio with the browser's own controls", () => {
    const video = renderToStaticMarkup(
      <MediaView
        url="https://s/v"
        kind="video"
        name="Walk.mp4"
        onFail={() => {}}
      />,
    );
    expect(video).toMatch(/^<video[^>]*\scontrols=""/);
    expect(video).toContain('src="https://s/v"');
    const audio = renderToStaticMarkup(
      <MediaView
        url="https://s/a"
        kind="audio"
        name="Call.m4a"
        onFail={() => {}}
      />,
    );
    expect(audio).toMatch(/^<audio[^>]*\scontrols=""/);
  });
});
```

Run: `pnpm --filter @hive-mind/web test src/gallery/preview`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement the pure plan and the two views** — `web/src/gallery/preview/plan.ts`:

```ts
// What the viewer fetches for a file and its link, and which cards draw a PDF's first page.
// Pure. The link says whether it is the file itself or the import's preview copy; the copy
// wins (an Office file has no other view; a multi-file deck works only as its copy).
import { OFFICE, PDF_VIEW_MAX, TEXT_VIEW_MAX, WEB_VIEW_MAX } from "../kind";
import type { GalleryFile, OpenLink } from "../types";

export const CSV_VIEW_MAX = 2 * 1024 * 1024;

export type FetchPlan =
  { as: "pdf" | "text" | "csv" | "web"; max: number } | "too-big" | null;

export function fetchPlan(file: GalleryFile, link: OpenLink): FetchPlan {
  if (link.kind !== file.kind) return null;
  if (link.copy === "pdf")
    return OFFICE.has(file.kind) ? { as: "pdf", max: PDF_VIEW_MAX } : null;
  switch (file.kind) {
    case "pdf":
      return { as: "pdf", max: PDF_VIEW_MAX };
    case "text":
      return { as: "text", max: TEXT_VIEW_MAX };
    case "csv":
      return { as: "csv", max: CSV_VIEW_MAX };
    case "web":
      return link.copy === "html" || file.size <= WEB_VIEW_MAX
        ? { as: "web", max: WEB_VIEW_MAX }
        : "too-big";
    default:
      return null;
  }
}

/** A PDF, or an Office file's PDF copy, with a link: its card draws page 1. */
export function pdfThumbOf(file: GalleryFile): boolean {
  return (
    !!file.thumb &&
    (file.kind === "pdf" || (OFFICE.has(file.kind) && file.preview === "pdf"))
  );
}
```

`web/src/gallery/preview/WebView.tsx`:

```tsx
"use client";

// A web page from the hive, in a frame whose sandbox is exactly "allow-scripts": its scripts run,
// in an opaque origin, so it cannot read this app's cookies, storage, session or page, and it
// cannot navigate the app, open windows or send forms (no allow-same-origin,
// allow-top-navigation, allow-popups or allow-forms). The page arrives as text (srcdoc), checked
// by fetchChecked, so the frame loads nothing from our origin and needs no frame-src.
import { useRef } from "react";
import s from "../gallery.module.css";
import p from "./preview.module.css";

export const FRAME_SANDBOX = "allow-scripts";

export function WebView({ html, name }: { html: string; name: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <div className={p.web}>
      <div className={p.webBar}>
        <button
          type="button"
          className={s.secondary}
          onClick={() =>
            void frame.current?.requestFullscreen?.().catch(() => {})
          }
        >
          Full screen
        </button>
      </div>
      <iframe
        ref={frame}
        title={name}
        sandbox={FRAME_SANDBOX}
        srcDoc={html}
        referrerPolicy="no-referrer"
        className={p.webFrame}
      />
    </div>
  );
}
```

`web/src/gallery/preview/MediaView.tsx`:

```tsx
"use client";

// Video and audio on a short-lived signed link; the browser reads it in ranges as it plays.
// A media element draws frames and plays sound; it runs nothing.
import p from "./preview.module.css";

export function MediaView({
  url,
  kind,
  name,
  onFail,
}: {
  url: string;
  kind: "video" | "audio";
  name: string;
  /** The link failed (expired, refused, a format the browser cannot play). */
  onFail(): void;
}) {
  return kind === "video" ? (
    <video
      src={url}
      controls
      preload="metadata"
      aria-label={name}
      className={p.video}
      onError={onFail}
    />
  ) : (
    <audio
      src={url}
      controls
      preload="metadata"
      aria-label={name}
      className={p.audio}
      onError={onFail}
    />
  );
}
```

Append to `web/src/gallery/preview/preview.module.css` (no colour values):

```css
/* A web page from the hive: a bar with Full screen, then the frame filling the stage. */
.web {
  align-self: stretch;
  justify-self: stretch;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}
.webBar {
  display: flex;
  justify-content: flex-end;
}
.webFrame {
  flex: 1 1 0;
  min-height: 0;
  width: 100%;
  border: 0;
  border-radius: 8px;
  box-shadow: var(--lift);
}
.video {
  display: block;
  max-width: 100%;
  max-height: 100%;
  border-radius: 8px;
}
.audio {
  width: min(480px, 100%);
}
```

Run: `pnpm --filter @hive-mind/web test src/gallery/preview`
Expected: PASS for `plan.test.ts` and `views.test.tsx`.

- [ ] **Step 4: `fetchChecked` takes web pages** — add to `fetchChecked.test.ts`:

```ts
describe("fetchChecked: web pages", () => {
  it("accepts text/html and hands it back as HTML", async () => {
    globalThis.fetch = answer("<h1>deck</h1>", "text/html; charset=utf-8");
    const r = await fetchChecked("u", "web", 1000);
    expect(r.ok).toBe(true);
    expect(r.ok && r.blob.type).toBe("text/html");
    expect(r.ok && (await r.blob.text())).toBe("<h1>deck</h1>");
  });
  it("refuses a page served as anything else", async () => {
    globalThis.fetch = answer("<h1>deck</h1>", "application/octet-stream");
    expect(await fetchChecked("u", "web", 1000)).toEqual({
      ok: false,
      reason: "type",
    });
  });
  it("refuses a page over the cap, by its stated length or its bytes", async () => {
    globalThis.fetch = answer("x".repeat(2000), "text/html");
    expect(await fetchChecked("u", "web", 1000)).toEqual({
      ok: false,
      reason: "size",
    });
  });
});
```

In `fetchChecked.ts`: add `web: ["text/html"],` to `ALLOWED`; change the length pre-check to
`if ((kind === "pdf" || kind === "web") && Number.isFinite(length) && length > maxBytes)`; and
before the final text return add:

```ts
if (kind === "web") {
  if (blob.size > maxBytes) return { ok: false, reason: "size" };
  return { ok: true, blob: new Blob([blob], { type: "text/html" }) };
}
```

Update the header comment: "…a web page must come back as text/html and is refused past its cap
(it is shown in a sandboxed frame, never as a page of ours)…".

Run: `pnpm --filter @hive-mind/web test src/gallery/preview/fetchChecked.test.ts`
Expected: PASS.

- [ ] **Step 5: The viewer** — in `web/src/gallery/Viewer.tsx`:
  - Header comment: add "a web page is fetched through `fetchChecked` and shown in a frame
    sandboxed to `allow-scripts` from text (srcdoc); video and audio play from their signed link;
    an Office file shows its PDF copy, drawn as any PDF".
  - Imports: drop `PDF_VIEW_MAX`, `TEXT_VIEW_MAX` from `./kind` (keep `kindLabel`, add nothing);
    add `import { viewable } from "./filters";`, `import { MediaView } from "./preview/MediaView";`,
    `import { fetchPlan } from "./preview/plan";`, `import { WebView } from "./preview/WebView";`,
    and `OpenLink` to the type import. Delete `CSV_VIEW_MAX` and `previewable` (use `viewable`).
  - `Shown` gains `| { phase: "web"; html: string } | { phase: "media"; url: string } | { phase: "big" }`.
  - In `Stage`, `const shows = viewable(file);` and replace the body of the async function after
    `if (!link) return setShown({ phase: "refused" });` with:

```ts
// The link must be for the kind the file is listed as; anything else is not drawn.
if (link.kind !== file.kind) return setShown({ phase: "tile" });
if (link.kind === "image") return setShown({ phase: "image", url: link.url });
if (link.kind === "video" || link.kind === "audio")
  return setShown({ phase: "media", url: link.url });
const plan = fetchPlan(file, link);
if (plan === null) return setShown({ phase: "tile" });
if (plan === "too-big") return setShown({ phase: "big" });
const got = await fetchChecked(link.url, plan.as, plan.max, abort.signal);
if (!live) return;
if (!got.ok)
  return setShown(
    got.reason === "size" && plan.as === "web"
      ? { phase: "big" }
      : { phase: "tile" },
  );
if (plan.as === "web") {
  const html = await got.blob.text();
  if (live) setShown({ phase: "web", html });
  return;
}
setShown({ phase: plan.as, blob: got.blob });
```

    (the `link` variable is typed `OpenLink | null`).

- Add to the `switch`:

```tsx
    case "big":
      return (
        <Tile
          file={file}
          text="Too big to preview. Download to open it."
          download={download}
        />
      );
    case "web":
      return <WebView html={shown.html} name={file.name} />;
    case "media":
      return (
        <MediaView
          url={shown.url}
          kind={file.kind === "audio" ? "audio" : "video"}
          name={file.name}
          onFail={() => setShown({ phase: "tile" })}
        />
      );
```

- [ ] **Step 6: The card draws an Office copy's first page** — in
      `web/src/gallery/FileCard.tsx` import `{ pdfThumbOf } from "./preview/plan"` and replace
      `const isPdf = file.kind === "pdf" && !!file.thumb;` with `const isPdf = pdfThumbOf(file);`
      (and the comment above it: "A PDF's thumbnail link is the PDF itself, an Office file's is
      its PDF copy: page 1 is drawn over the type tile.").

Run: `pnpm typecheck && pnpm --filter @hive-mind/web test src/gallery`
Expected: PASS.

- [ ] **Step 7: Write the failing server tests** — in `web/src/app/gallery/write.test.ts`:
  - `row()` gains `preview_path: null`.
  - "reads the stored kind, not the name" expects the select
    `"id,member_id,storage_path,name,kind,preview_path"`.
  - "removes the stored object first, then the row" still expects `remove` with `[PATH]` (no copy).
  - Append:

```ts
const COPY_PDF = `${ME}/${W1}/.previews/${FILE}.pdf`;
const COPY_HTML = `${ME}/${W1}/.previews/${FILE}.html`;

describe("openIn: web pages, video, audio and preview copies", () => {
  it("opens a web page through a link that saves if opened on its own", async () => {
    const t = stub({
      file: ok([row({ name: "deck.html", mime: "text/html", kind: "web" })]),
    });
    expect(await openIn(t.db, FILE)).toEqual({
      url: "https://signed/one&download=deck.html",
      kind: "web",
    });
    expect(t.createSignedUrl.mock.calls[0]).toEqual([PATH, 600]);
  });

  it("opens a web page's bundled copy in its place", async () => {
    const t = stub({
      file: ok([
        row({
          name: "deck.html",
          mime: "text/html",
          kind: "web",
          preview_path: COPY_HTML,
        }),
      ]),
    });
    expect(await openIn(t.db, FILE)).toEqual({
      url: "https://signed/one&download=deck.html",
      kind: "web",
      copy: "html",
    });
    expect(t.createSignedUrl.mock.calls[0]).toEqual([COPY_HTML, 600]);
  });

  it("opens video and audio on a plain short-lived link", async () => {
    for (const kind of ["video", "audio"] as const) {
      const t = stub({
        file: ok([row({ name: "walk.mp4", mime: "video/mp4", kind })]),
      });
      expect(await openIn(t.db, FILE)).toEqual({
        url: "https://signed/one",
        kind,
      });
      expect(t.createSignedUrl.mock.calls[0]).toEqual([PATH, 600]);
    }
  });

  it("opens an Office file only through its PDF copy", async () => {
    for (const kind of ["slides", "doc", "sheet"] as const) {
      const t = stub({
        file: ok([
          row({ name: "x.pptx", mime: null, kind, preview_path: COPY_PDF }),
        ]),
      });
      expect(await openIn(t.db, FILE)).toEqual({
        url: "https://signed/one",
        kind,
        copy: "pdf",
      });
      expect(t.createSignedUrl.mock.calls[0]).toEqual([COPY_PDF, 600]);
      const bare = stub({
        file: ok([row({ name: "x.pptx", mime: null, kind })]),
      });
      expect(await openIn(bare.db, FILE)).toBeNull();
      expect(bare.createSignedUrl).not.toHaveBeenCalled();
    }
  });

  it("never says where the copy is", async () => {
    const t = stub({
      file: ok([row({ kind: "slides", preview_path: COPY_PDF })]),
    });
    const out = await openIn(t.db, FILE);
    expect(Object.keys(out!).sort()).toEqual(["copy", "kind", "url"]);
  });
});

describe("deleteIn: preview copies", () => {
  it("removes the file's object and its copy in one call, then the row", async () => {
    const t = stub({ file: ok([row({ preview_path: COPY_PDF })]) });
    expect(await deleteIn(t.db, FILE)).toEqual({ ok: true });
    expect(t.remove).toHaveBeenCalledWith([PATH, COPY_PDF]);
    expect(t.log.indexOf("remove")).toBeLessThan(t.log.indexOf("delete files"));
  });
});
```

Run: `pnpm --filter @hive-mind/web test src/app/gallery/write.test.ts`
Expected: FAIL.

- [ ] **Step 8: Implement in `write.ts`** — replace `FileRow`, `readable`, `INLINE`, `openIn`
      and the `remove` line of `deleteIn`:

```ts
type FileRow = {
  member_id: string;
  path: string;
  name: string;
  kind: Kind;
  /** The import's preview copy, when there is one. Never returned. */
  copy: { path: string; as: "pdf" | "html" } | null;
};

/** The row as the caller's session may read it, or null: missing and unreadable look the same. */
async function readable(db: Db, id: string): Promise<FileRow | null> {
  const res = (await db
    .from("files")
    .select("id,member_id,storage_path,name,kind,preview_path")
    .eq("id", id)
    .limit(1)) as Res;
  if (failed("file query", res)) return null;
  const r = Array.isArray(res.data) ? (res.data[0] as Row | undefined) : null;
  if (!r) return null;
  const path = text(r.storage_path);
  if (!path) return null;
  const preview = text(r.preview_path);
  const as = preview.endsWith(".pdf")
    ? "pdf"
    : preview.endsWith(".html")
      ? "html"
      : null;
  return {
    member_id: text(r.member_id),
    path,
    name: text(r.name),
    // Stored on insert from the name and the declared type (public.file_kind).
    kind: kindOf(r),
    copy: as ? { path: preview, as } : null,
  };
}

/** Shown by the viewer from a plain link: drawn as pixels, or fetched and checked as text or PDF. */
const INLINE = new Set<Kind>(["image", "pdf", "text", "csv"]);
const NOTE_CHOICES = 20;

/** A link that saves the file under its name if someone opens it on its own. */
const saving = (url: string, name: string) =>
  `${url}&download=${encodeURIComponent(name)}`;
```

```ts
/** A link to show the file, what it is, and whether it is the import's preview copy. */
export async function openIn(db: Db, id: unknown): Promise<OpenLink | null> {
  if (!isUuid(id)) return null;
  const file = await readable(db, id);
  if (!file) return null;
  // An Office file is shown only as its PDF copy, drawn like any PDF.
  if (OFFICE.has(file.kind)) {
    if (file.copy?.as !== "pdf") return null;
    const url = await sign(db, file.copy.path);
    return url ? { url, kind: file.kind, copy: "pdf" } : null;
  }
  // A web page (or its bundled copy) is fetched by the viewer and shown in a sandboxed frame.
  // Its link carries the download disposition, so opened on its own it is saved, never shown
  // as a page; fetch() ignores the disposition.
  if (file.kind === "web") {
    const copy = file.copy?.as === "html" ? file.copy : null;
    const url = await sign(db, copy ? copy.path : file.path);
    if (!url) return null;
    return copy
      ? { url: saving(url, file.name), kind: "web", copy: "html" }
      : { url: saving(url, file.name), kind: "web" };
  }
  // Video and audio play from the link itself; a media type is never rendered as a page.
  if (file.kind === "video" || file.kind === "audio") {
    const url = await sign(db, file.path);
    return url ? { url, kind: file.kind } : null;
  }
  // Only what the viewer shows gets a link without the download disposition: anything else
  // (a page, a drawing, a mislabelled file) could be rendered by the browser if opened inline.
  if (!INLINE.has(file.kind)) return null;
  const url = await sign(db, file.path);
  return url ? { url, kind: file.kind } : null;
}
```

Imports: `import { OFFICE } from "../../gallery/kind";` and `OpenLink` from the types. In
`deleteIn` replace the remove with:

```ts
// The copy goes with the file, in the same call.
const objects = file.copy ? [file.path, file.copy.path] : [file.path];
const removed = await db.storage.from(BUCKET).remove(objects);
```

and update its doc comment: "…The stored object and its preview copy go first…".
In `web/src/app/gallery/actions.ts` import `OpenLink` and type `openFile` as
`Promise<OpenLink | null>` (both the signature and the `withSession<OpenLink | null>` call).

Run: `pnpm --filter @hive-mind/web test src/app/gallery/write.test.ts && pnpm typecheck`
Expected: PASS.

- [ ] **Step 9: The dev page opens the new kinds** — make the samples:

```bash
ffmpeg -y -f lavfi -i testsrc=duration=2:size=160x120:rate=10 -c:v libvpx -b:v 50k -an web/public/dev/sample.webm
ffmpeg -y -f lavfi -i sine=frequency=440:duration=1 -c:a libvorbis web/public/dev/sample.ogg
ls -l web/public/dev/sample.webm web/public/dev/sample.ogg
```

Expected: two files, each under 100 KB. (WebM and Ogg, not MP4: the browser the tests drive
has no H.264.)

Create `web/public/dev/sample-page.html` (a probe: it says what it could reach):

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Sample deck</title>
  </head>
  <body data-result="pending">
    <h1>Sample deck</h1>
    <p id="slide">Slide 1</p>
    <script>
      const out = [];
      try {
        void parent.document.title;
        out.push("parent:read");
      } catch {
        out.push("parent:blocked");
      }
      try {
        void document.cookie;
        out.push("cookie:read");
      } catch {
        out.push("cookie:blocked");
      }
      try {
        void localStorage.length;
        out.push("storage:read");
      } catch {
        out.push("storage:blocked");
      }
      document.getElementById("slide").textContent = "Slide 2";
      document.body.dataset.result = out.join(",");
    </script>
  </body>
</html>
```

In `web/src/app/dev/gallery/samples.ts` add `page: "/dev/sample-page.html", video:
"/dev/sample.webm", audio: "/dev/sample.ogg",` to `SAMPLES` and update its comment. In
`open-sample.ts` import `OFFICE` from the gallery's `kind` and add before the final `return null;`:

```ts
if (file.kind === "web")
  return file.preview === "html"
    ? { url: SAMPLES.page, kind: "web", copy: "html" }
    : { url: SAMPLES.page, kind: "web" };
if (file.kind === "video") return { url: SAMPLES.video, kind: "video" };
if (file.kind === "audio") return { url: SAMPLES.audio, kind: "audio" };
if (OFFICE.has(file.kind) && file.preview === "pdf")
  return { url: SAMPLES.pdf, kind: file.kind, copy: "pdf" };
```

- [ ] **Step 10: The CSP leaves the frame alone** — check what the app sends:
      `web/next.config.ts` sets only `frame-ancestors 'none'` (and `X-Frame-Options: DENY`) on
      every route. A `srcdoc` frame inherits the page's policy; `frame-ancestors` restricts who may
      frame _our_ pages and has no `frame-src`/`child-src`/`default-src` to block the frame or its
      scripts, so **no change is needed**. Pin that with a test appended to
      `web/src/next-config.test.ts`:

```ts
describe("next.config: a web page from the hive can be shown in a frame made from text", () => {
  it("sets no frame-src, child-src, default-src or script-src that would block a srcdoc frame", async () => {
    const rules = await nextConfig.headers!();
    const policy = rules
      .flatMap((r) => r.headers)
      .filter((h) => h.key.toLowerCase() === "content-security-policy")
      .map((h) => h.value)
      .join("; ");
    expect(policy).toBe("frame-ancestors 'none'");
    expect(policy).not.toMatch(/frame-src|child-src|default-src|script-src/);
  });
});
```

The browser test in Step 11 is the real proof: if the frame does not render there because of
the inherited policy, stop and report it (the fix would be a CSP decision for Danijel, not a
silent header change).

- [ ] **Step 11: Write the browser test** — `web/e2e/gallery-preview.spec.ts`:

```ts
import { expect, test, type Page } from "@playwright/test";

// The viewer over the dev gallery's vault files (?vault=1): a web page in a sandboxed frame, a
// video, and an Office file with and without a PDF copy. The samples are web/public/dev.
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const card = (page: Page, name: string) =>
  page
    .getByRole("main", { name: "Gallery" })
    .getByRole("button", { name: new RegExp(`^${escaped(name)}`) });

async function open(page: Page) {
  page.on("dialog", (d) => {
    throw new Error(`unexpected dialog: ${d.message()}`);
  });
  await page.goto("/dev/gallery?vault=1", { waitUntil: "networkidle" });
  await expect(page.getByRole("main", { name: "Gallery" })).toBeVisible();
}
async function view(page: Page, name: string) {
  await card(page, name).click();
  await card(page, name).press("Enter");
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("a web page runs its scripts in a frame that cannot reach the app", async ({
  page,
  context,
  baseURL,
}) => {
  await context.addCookies([
    { name: "probe", value: "app-secret", url: baseURL! },
  ]);
  await open(page);
  const title = await page.title();
  const dialog = await view(page, "Aldar pitch.html");
  const frame = dialog.locator("iframe");
  await expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  await expect(frame).not.toHaveAttribute("src", /.+/);
  const inside = dialog.frameLocator("iframe");
  await expect(inside.locator("#slide")).toHaveText("Slide 2"); // its script ran
  await expect(inside.locator("body")).toHaveAttribute(
    "data-result",
    "parent:blocked,cookie:blocked,storage:blocked",
  );
  expect(await page.title()).toBe(title);
  await expect(
    dialog.getByRole("button", { name: "Full screen" }),
  ).toBeVisible();
});

test("a deck with a bundled copy opens the copy in the same frame", async ({
  page,
}) => {
  await open(page);
  const dialog = await view(page, "Aldar deck.html");
  await expect(dialog.locator("iframe")).toHaveAttribute(
    "sandbox",
    "allow-scripts",
  );
  const calls = await page.evaluate(
    () =>
      (window as unknown as { __galleryCalls?: { name: string }[] })
        .__galleryCalls ?? [],
  );
  expect(calls.filter((c) => c.name === "openFile")).toHaveLength(1);
});

test("a video plays from its link", async ({ page }) => {
  await open(page);
  const dialog = await view(page, "Site walk.mp4");
  const video = dialog.locator("video");
  await expect(video).toHaveAttribute("controls", "");
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    await v.play();
  });
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
});

test("an Office file with a PDF copy opens as that PDF; one without opens no viewer", async ({
  page,
}) => {
  await open(page);
  const dialog = await view(page, "Aldar proposal.pptx");
  await expect(
    dialog.getByRole("navigation", { name: "Pages" }),
  ).toHaveAttribute("data-pages", "2");
  await expect(dialog.locator("iframe, embed, object")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await card(page, "Scope of work.docx").click();
  await card(page, "Scope of work.docx").press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
```

Run: `pnpm --filter @hive-mind/web test:e2e e2e/gallery-preview.spec.ts e2e/gallery-viewer.spec.ts`
Expected: PASS. Screenshot the viewer with "Aldar pitch.html" and "Site walk.mp4" open and compare
with Step 1's.

- [ ] **Step 12: Commit**

```bash
pnpm exec prettier --write web/src/gallery/preview/plan.ts web/src/gallery/preview/plan.test.ts web/src/gallery/preview/WebView.tsx web/src/gallery/preview/MediaView.tsx web/src/gallery/preview/views.test.tsx web/src/gallery/preview/fetchChecked.ts web/src/gallery/preview/fetchChecked.test.ts web/src/gallery/preview/preview.module.css web/src/gallery/Viewer.tsx web/src/gallery/FileCard.tsx web/src/app/gallery/write.ts web/src/app/gallery/write.test.ts web/src/app/gallery/actions.ts web/src/app/dev/gallery/open-sample.ts web/src/app/dev/gallery/samples.ts web/public/dev/sample-page.html web/src/next-config.test.ts web/e2e/gallery-preview.spec.ts
git status
git add web/src/gallery/preview/plan.ts web/src/gallery/preview/plan.test.ts web/src/gallery/preview/WebView.tsx web/src/gallery/preview/MediaView.tsx web/src/gallery/preview/views.test.tsx web/src/gallery/preview/fetchChecked.ts web/src/gallery/preview/fetchChecked.test.ts web/src/gallery/preview/preview.module.css web/src/gallery/Viewer.tsx web/src/gallery/FileCard.tsx web/src/app/gallery/write.ts web/src/app/gallery/write.test.ts web/src/app/gallery/actions.ts web/src/app/dev/gallery/open-sample.ts web/src/app/dev/gallery/samples.ts web/public/dev/sample-page.html web/public/dev/sample.webm web/public/dev/sample.ogg web/src/next-config.test.ts web/e2e/gallery-preview.spec.ts
git commit -m "feat(gallery): open web pages, video, audio and Office copies in the viewer

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

(`git status` must show no change in C's files: `filters.ts`, `Gallery.tsx`, `Sidebar.tsx`,
`text.ts`, `gallery.module.css`, `load-gallery.ts`, `validate.ts`, `answer-page.ts`.)

---

### Task E: Live run — hosted migration, prune, backfill, deliverables, checks

Done by the orchestrator with Danijel, not by a subagent. No code. The vault is
`/Users/danijeljovanovic/Dev/DRA Vault/DRA (Drones, Robotics, AI)`, the workspace `Main`, the
hosted project the one the `supabase-dev` MCP is bound to (`tokyttkztrkjvkaksdnh`).

**Order matters:** Step 1 runs **before** `scripts/finish-task.sh` merges to `develop`: the
`develop` site deploys on merge and the new loader reads `dated_at`, `source_path` and
`preview_path`. Step 1 may run as soon as A1 is reviewed.

- [ ] **Step 1: Apply the migration on the hosted project.** Through the Supabase MCP:
      `apply_migration` with name `gallery_tidy` and the exact contents of
      `supabase/migrations/<stamp>_gallery_tidy.sql`. Then re-stamp it (gotcha 04,
      `vault/decisions/2026-11-22-gotcha-04-supabase-mcp-stamps-its-own-migration-version.md`):

```sql
select version, name from supabase_migrations.schema_migrations order by version desc limit 3;
-- <mcp stamp> is the version the MCP just wrote, <file stamp> the file name's prefix
update supabase_migrations.schema_migrations
   set version = '<file stamp>'
 where name = 'gallery_tidy' and version = '<mcp stamp>';
select version, name, md5(array_to_string(statements, '')) as recorded
  from supabase_migrations.schema_migrations where name = 'gallery_tidy';
```

Compare `recorded` with `md5 -q supabase/migrations/<stamp>_gallery_tidy.sql`; if they differ,
read `statements` against the file and go on only if the difference is whitespace. Then check:

```sql
select kind, count(*) from public.files group by kind order by kind;
-- expect web ~118 and video ~10 out of the old 358 "other"; doc up by the 7 .doc files
select count(*) from public.files where dated_at is null;                         -- 0
select count(*) from public.files where source_path is not null;                  -- 0 (yet)
select proname from pg_proc
 where proname in ('file_set_source', 'file_set_preview', 'gallery_vault_folders', 'files_set_dated');
select indexname from pg_indexes where tablename = 'files'
 and indexname in ('files_hive_dated_idx', 'files_hive_kind_dated_idx', 'files_source_path_idx', 'files_preview_path_idx');
```

- [ ] **Step 2: Note the ids** used in the checks below:

```sql
select w.id as workspace, w.member_id as member, m.display_name, h.name as hive
  from public.workspaces w
  join public.members m on m.id = w.member_id
  join public.hives h on h.id = w.hive_id
 where w.name = 'Main'
 order by h.name, m.display_name;
```

- [ ] **Step 3: Prune — dry run, then only with Danijel's typed confirmation.** Danijel runs
      `pnpm import:files "/Users/danijeljovanovic/Dev/DRA Vault/DRA (Drones, Robotics, AI)" Main --prune --dry-run`
      and reads the list with the orchestrator (expect about 109 `.py`, 24 `.json`, 13 `.js`, 12
      `.tgz`, 10 `.zip` and smaller groups, and the notes that lose a reference). Only if he says
      go: he runs the same command without `--dry-run` **in his own terminal** and types `delete`
      himself (never `--yes-delete` on his behalf). Check:

```sql
select count(*) from public.files
 where workspace_id = '<workspace>'
   and lower(substring(name from '\.([^./]+)$')) = any (array['py','sh','bat','command','service','conf','yaml','yml','json','js','mjs','css','wasm','map','ttf','otf','woff','woff2','tgz','gz','zip','rar','7z','skill','canvas']);
-- 0
```

- [ ] **Step 4: Backfill.** `… Main --backfill --dry-run` (expect about every remaining imported
      file), then `… Main --backfill`. Re-run the real one: it must report
      `0 files given their vault path and date`. Check:

```sql
select count(*) filter (where source_path is null) as without_source,
       count(*) filter (where file_date is null) as without_date,
       count(*) as all_files
  from public.files where workspace_id = '<workspace>';
-- without_source and without_date are only browser uploads (if any); list them:
select name, created_at from public.files
 where workspace_id = '<workspace>' and source_path is null order by created_at;
```

- [ ] **Step 5: Deliverables dry run, reviewed with Danijel.**
      `… Main --deliverables outputs --dry-run`. Read together: how many uploads and how many of
      them unmentioned deliverables, total MB, `skipped (clutter)` lines, `previews made` (Office
      and multi-file decks of rows already in the gallery plus the planned uploads) and every
      `PREVIEW FAILED` reason (bundler refusals: missing asset, module imports, outside the
      folder, too big). Go on only when Danijel agrees.

- [ ] **Step 6: The real run.** `… Main --deliverables outputs` (LibreOffice converts about 200
      Office files one at a time, up to 5 minutes each in the worst case). Re-run until `0 failed`;
      a remaining `PREVIEW FAILED` is acceptable only with a reason Danijel has read.

- [ ] **Step 7: SQL checks (the spec's list).**

```sql
-- every row has its object (expect 0)
select count(*) from public.files f
 where f.workspace_id = '<workspace>'
   and not exists (select 1 from storage.objects o
                    where o.bucket_id = 'files' and o.name = f.storage_path);

-- every preview_path has its object (expect 0)
select count(*) from public.files f
 where f.workspace_id = '<workspace>' and f.preview_path is not null
   and not exists (select 1 from storage.objects o
                    where o.bucket_id = 'files' and o.name = f.preview_path);

-- no orphan objects outside .previews/ (expect 0)
select count(*) from storage.objects o
 where o.bucket_id = 'files'
   and o.name like '<member>/<workspace>/%'
   and o.name not like '<member>/<workspace>/.previews/%'
   and not exists (select 1 from public.files f where f.storage_path = o.name);

-- and no copy without its file (expect 0)
select count(*) from storage.objects o
 where o.bucket_id = 'files' and o.name like '<member>/<workspace>/.previews/%'
   and not exists (select 1 from public.files f where f.preview_path = o.name);

-- every file has a home note (expect 0)
select count(*) from public.files where workspace_id = '<workspace>' and note_id is null;

-- the tree the gallery will show
select * from public.gallery_vault_folders('<hive id>') where folder not like '%/%/%';
```

Any non-zero count is investigated before going on (an orphan copy: delete it in the dashboard
only after Danijel agrees; the next run makes a missing one again).

- [ ] **Step 8: A look in the gallery.** `pnpm dev:web` with `.env` on the hosted project, open
      `http://localhost:3000/gallery` as Danijel: the Vault tree with `outputs` open and counts, the
      grid by folder with `outputs` first and dates from disk, a click on `outputs/decks` (one
      request), an HTML deck opening in the frame, a multi-file deck through its copy, an `.mp4`
      playing, a `.pptx` opening as its PDF, a `.docx` without a copy offering Download.

- [ ] **Step 9: Finish.** `scripts/finish-task.sh` (gates, rebase, merge to `develop`, worktree
      removed), then `/wrapup` with a "How to test" section (the walk of Step 8 against the
      `develop` site) and an ADR if anything in Steps 1-7 surprised us.

---

## Execution DAG

**Dependency graph** (from the Interfaces blocks):

- **A1** depends on nothing.
- **B1** depends on nothing (pure; new exports in `plan.mjs`).
- **B2** depends on nothing (two new modules).
- **B3** depends on nothing at build time (it names A1's RPCs; its tests use a fake `fetch`).
- **A2** depends on **A1** (`Kind` union, `kind-cases.json`, the columns it selects).
- **B4** depends on **A1** (its PGlite test calls `file_set_source`/`file_set_preview` and
  inserts `source_path`), **B1**, **B2**, **B3**.
- **C** depends on **A2** (types, `dateOf`, `fixtureVault`, `answer-page.ts`, `?vault=1`) and
  **A1** (`gallery_vault_folders`).
- **D** depends on **A2** (types, `viewable`, `OFFICE`, `WEB_VIEW_MAX`, `open-sample.ts`,
  `thumbPath`) and **A1** (`preview_path`).
- **E** depends on **A1** (Step 1), **B4**, **C**, **D**.

**Parallel batches** (one worktree, `task/gallery-tidy`; agents in a batch touch disjoint files
and commit only their own paths; the orchestrator serializes the commits and runs
`pnpm typecheck && pnpm lint && pnpm test` after each batch):

1. **Batch 1: A1, B1, B2, B3** — four agents. Files: A1 = migration, `tests/gallery-tidy`,
   `tests/sharing-rules`, `tests/fixtures/kind-cases.json`, `web/src/gallery/{types,kind}.ts`;
   B1 = `plan.mjs` + its test; B2 = `bundle.mjs`, `convert.mjs` + their tests; B3 = `store.mjs`
   - its test.
2. **Batch 2: A2, B4** — two agents. A2 is all under `web/` (and `web/e2e/gallery.spec.ts`); B4
   is `scripts/import-files.mjs`, two `tests/` files and `docs/hosted-db-bringup.md`. E Step 1
   (hosted migration) can run alongside.
3. **Batch 3: C, D** — two agents, partitioned as stated under "File structure": C owns the
   sidebar, filters, loader, validation, `answer-page.ts`, `gallery.module.css`; D owns the
   viewer, card, `preview/`, `write.ts`, `actions.ts`, `open-sample.ts`, `public/dev/`. Shared
   needs were settled in A2.
4. **Batch 4: E** — with Danijel.

**Critical path:** A1 → A2 → C (or D, about the same size) → E. The import chain
(B1 ∥ B2 ∥ B3 → B4) runs beside A1 → A2 and is off the critical path; it gates only E.

## Spec coverage notes (where this plan differs from the spec, and why)

1. **Folder counts and the folder index are per hive, not per workspace.** The gallery reads
   the whole hive (`load-gallery.ts` filters `files` by `hive_id`), so
   `gallery_vault_folders(p_hive uuid)` and `files_source_path_idx (hive_id, source_path
text_pattern_ops)`; a workspace-keyed index would not serve the gallery's query.
2. **The setters are `security definer`, not invoker.** `files` has no update policy (by
   design, `file-links.test.mjs` "files cannot be updated directly"), so an invoker function
   could not write. They check the owner themselves, like `file_set_home`.
3. **`can_read_file` is widened for preview objects** — a sharing-rule change, so a migration
   line plus a test in `tests/sharing-rules.test.mjs`. Today it matches only `storage_path`, so
   a colleague who may read a shared Office file could not read its PDF copy; the spec's "a
   preview copy is read through the same file row" needs this line to be true.
4. **`preview_path` is pinned to `.previews/<the file's own id>.pdf|html`**, stricter than "starts
   with `.previews/`": otherwise one file's row could make another file's copy readable through
   rule 3.
5. **`dated_at` is a stored column** (`coalesce(file_date, created_at)`, kept by a trigger), so
   the gallery orders and pages on an index; PostgREST cannot order by an expression.
6. **"Grid by folder"** is read as the grid split into sections by top vault folder (`outputs`,
   `sources`, the rest by name), with no folder pre-selected: that keeps first paint at one page
   plus one count call.
7. **A multi-file deck without a copy** (bundling refused) opens as its original in the frame
   (parts may be missing); Download is always in the viewer bar. The import reports the refusal
   and retries next run.
8. **Nearest home** never searches the vault's top folder: a top-level note is about the whole
   vault; the Uploads note is the fallback instead.
9. **The browser gets a file's vault folder** (`vaultDir`, the folder part of `source_path`, for
   files it may read) — needed to narrow a loaded folder with no request. `vault_path` (the
   sync's column) still never leaves the server.
10. **Prune removes the object(s) first, then the row**, as the gallery's own delete does (the
    content is certainly gone if the row delete fails, and that row can be deleted again).
11. **Modes are exclusive**: `--prune`, `--backfill`, `--deliverables` one at a time; previews
    are made on every import run (with or without `--deliverables`), not on prune or backfill runs.
12. **Web, copy links carry the download disposition** (opened on their own they save, never
    render); the viewer's `fetch()` ignores it. Video/audio links stay plain.
13. **B1-B3 start alongside A1** (they share no file with it); the spec's DAG had B after A.
14. **`files_hive_kind_idx` is replaced** by `files_hive_kind_dated_idx`, since the kind filter
    now orders by `dated_at`.

## Self-review

**Spec coverage** — every requirement and the task that implements it:

| Spec item                                                                       | Task                  |
| ------------------------------------------------------------------------------- | --------------------- |
| `source_path` (+ checks), `file_date`, `preview_path` (+ check)                 | A1                    |
| New kinds web/video/audio, doc/rtf, ppt, xls; recompute existing kinds          | A1                    |
| `file_set_source`, `file_set_preview` (owner, person only)                      | A1                    |
| Index on `source_path text_pattern_ops`                                         | A1                    |
| `gallery_vault_folders` under RLS                                               | A1                    |
| Preview read exactly when the original is                                       | A1 (+ note 3)         |
| DB tests: kinds, setters, refusals, preview prefix, folder counts               | A1                    |
| Sidebar Vault tree, `outputs` open, then `sources`, counts                      | C                     |
| Folder click = one indexed request, `folder=vault:<path>` in URL                | C                     |
| Kind/date/search narrow on the client when the folder is loaded                 | C                     |
| Sort newest by `coalesce(file_date, created_at)`; dates shown                   | A2, C                 |
| Default view grid-by-folder with vault files, session otherwise                 | C                     |
| Kind chips Web, Video, Audio                                                    | A1 (labels), C (test) |
| Web frame `sandbox="allow-scripts"` `srcdoc`, copy used, 60 MB, Full screen     | D                     |
| Video/audio on a short-lived signed URL                                         | D                     |
| Office: PDF viewer + first-page thumbnail via copy; 25 MB; else Download        | A2 (thumb), D         |
| No screenshot thumbnails for web                                                | D (kind tile)         |
| Delete removes preview object                                                   | D                     |
| CSP confirmed, changed only if needed                                           | D Step 10             |
| Skip list; mentions reported as skipped                                         | B1, B4                |
| `--prune` (list, ask `delete` / `--yes-delete`, rows+objects+previews)          | B1, B4                |
| `--backfill` via `file_set_source`, by storage key                              | B1, B3, B4            |
| `--deliverables outputs`: extensions, skip segments, home rule                  | B1, B4                |
| Office conversion: soffice, 150 dpi, temp folder, 5-minute timeout              | B2                    |
| Bundler: asset types, inside the folder, no network, refusals, 60 MB            | B2                    |
| Upload to `.previews/<id>.pdf` or `.html`, then `file_set_preview`; retry       | B4                    |
| New files inserted with `source_path`, `file_date`, kind                        | B1, B3, B4            |
| Report: skipped (clutter), pruned, backfilled, previews made/failed             | B4                    |
| `--dry-run` covers every mode                                                   | B4 (tests)            |
| Web unit tests: chips, tree, URL round-trip, copy over original, sizes, sandbox | A2, C, D              |
| Browser: frame cannot read parent/cookies; video plays; Office copy PDF         | D                     |
| Live: prune (confirmed), backfill, dry run reviewed, real run, SQL, look        | E                     |
| Performance budget                                                              | top of plan, C        |

**Placeholder scan:** every code step carries its code; the only "as today" references point
at exact current line ranges of `scripts/import-files.mjs` (B4) that stay unchanged. Task E is a
checklist by design (live work with Danijel); its `<workspace>`, `<member>`, `<hive id>` and
stamps are values read in its own Steps 1-2.

**Type consistency:** `OpenLink {url, kind, copy?}` (A2) is what `openIn` (D), `openSample`
(A2/D) and `fetchPlan` (D) use; `Cursor {at, id}` (A2) is used by `load-gallery.ts`,
`validate.ts`, `answer-page.ts`, `fixture.ts` and `e2e/gallery.spec.ts`; `ServerFilter.vault`
(A2) is set by `toServerFilter` (C), checked by `cleanServerFilter` (A2 null-only, C clean
path), applied by `page()` (C) and `answerPage` (C); `VaultFolderCount {folder, n}` (A2) feeds
`vaultTree` (C); `previewFor`/`previewKey` (B1) are used by `makePreviews` (B4); store methods
`setSource`/`setPreview`/`deleteFile`/`ensureUploadsNote` (B3) match the PGlite stand-in (B4).
