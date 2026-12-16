---
type: spec
status: draft
last-updated: 2026-12-15
tags: [project/hive-mind, spec, gallery, db, scripts]
---

# Gallery tidy: vault folders, deliverables first, previews for every document — design

Follows [vault files import](2026-11-26-vault-files-import-design.md) (merged `180114d`) and
[gallery v2](2026-11-24-gallery-v2-design.md). The import put 1,074 of the DRA vault's files into
the gallery; the gallery now reads as one undated pile, hides the vault's folders, mixes scripts
and build output with deliverables, and cannot show HTML decks, video or Office files. This slice
makes the deliverables in `outputs/` the first thing seen and lets every document open in place.

## Intent

- Browse the gallery by the vault's own folders, with `outputs/` (the deliverables) open first.
- Date each vault file by its modified date on disk, newest first.
- Remove clutter (scripts, build files, archives, configs) from the gallery for good, and never
  import it again.
- Preview HTML decks, video, audio, and Office files (through a stored PDF copy).
- Import the documents in `outputs/` that no note mentions, so all deliverables are there.

## Facts it is built on (measured 2026-12-15)

- Gallery: 1,074 files (8.9 GB), all `created_at` 2026-11-26, none in a session, none synced
  (`vault_path` null). Kinds: other 358, pdf 325, doc 163, sheet 109, slides 84, image 25, text 5,
  csv 5. "Other" holds 118 HTML (503 MB), 109 `.py`, 24 json, 13 js, 12 tgz, 10 zip, 10 mp4,
  7 `.doc`, and smaller groups.
- By folder: `sources/zain` 341 files from 8 notes; `outputs/decks` 171; `outputs/proposals` 158;
  `sources/e&` 99; the rest under 31 each.
- `outputs/` on disk: 15,116 non-markdown files (16 GB), mostly deck parts (4,417 jpg, 4,225 js,
  781 woff2, 718 wasm, 451 mp4). Documents: 615 HTML, 156 PDF, 93 docx, 68 pptx, 35 xlsx.
  92 of the 615 HTML files load scripts, styles or images from files beside them.
- `files.kind` is set on insert by `files_set_kind` from `file_kind(name, mime)`
  (`20261124184944_file_links.sql`); images and PDF need a matching mime. There is no update
  policy on `files`; a home note moves only through `file_set_home` (owner, not an agent, audited).
- LibreOffice is installed on the Mac (`/opt/homebrew/bin/soffice`).

## Decisions

| Question               | Decision                                                                |
| ---------------------- | ----------------------------------------------------------------------- |
| What "important" means | Deliverables: files under `outputs/`, shown first                       |
| Clutter                | Deleted from the gallery (rows and objects), skipped by future imports  |
| Browsing by place      | A Vault folder tree in the sidebar, mirroring the vault, `outputs` open |
| Office previews        | A PDF copy made by LibreOffice at import, shown by the existing viewer  |
| Multi-file HTML decks  | Bundled into one self-contained HTML copy at import; fallback: download |
| Unmentioned files      | Documents under `outputs/` are imported; other folders are not          |
| Dates                  | The file's modified date on disk                                        |
| Vault sync overlap     | Out of scope; `source_path` is the key sync can later adopt files by    |

## Database (one migration, minted with `scripts/new-migration.sh gallery_tidy`)

- `files.source_path text`: the vault-relative path (`outputs/decks/Aldar/x.html`), exact,
  unlike `storage_path`, whose unsafe segments are folded. Null for uploads. Checked: relative, no
  `..` segment, no leading `/`, at most 1,024 characters.
- `files.file_date timestamptz`: modified date on disk. Null for uploads; readers use
  `coalesce(file_date, created_at)`.
- `files.preview_path text`: storage key of the preview copy. Checked to start with
  `<member_id>/<workspace_id>/.previews/` of the file's own member and workspace.
- New kinds in `file_kind`: `web` (`html`, `htm`, mime `text/html`), `video` (`mp4`, `mov`, `webm`,
  `m4v`), `audio` (`mp3`, `m4a`, `wav`, `ogg`); `doc` also for `doc`, `rtf`; `slides` for `ppt`;
  `sheet` for `xls`. The migration recomputes `kind` for existing rows (freeze trigger off for the
  backfill, as in `file_links`).
- Two person-only functions, same shape as `file_set_home` (owner of the file, refused for an
  identity with an `agent_id` claim, `security invoker` checks through RLS on the read):
  - `file_set_source(p_file uuid, p_source text, p_date timestamptz)`, for the backfill.
  - `file_set_preview(p_file uuid, p_path text)`: sets or clears `preview_path`.
    Inserts by the person may set all three columns directly (the insert policy already binds
    member, workspace and home note).
- Index `files_source_path_idx on files (workspace_id, source_path text_pattern_ops)
where source_path is not null`.
- `gallery_vault_folders(p_workspace uuid)`: returns `(folder text, n bigint)` for every folder
  prefix of the visible files' `source_path`, counted under RLS (only what the caller may read).
- Sharing does not change: a preview copy is read through the same file row, so it is readable
  exactly when the original is. Storage policies already confine objects to the owner's prefix.

Tests (`tests/sharing-rules.test.mjs` or `tests/files-bucket.test.mjs`): new kinds; an owner sets
source and preview; another member and an agent are refused; a preview path outside the owner's
`.previews/` prefix is refused; folder counts include only files the caller may read.

## Gallery (web)

- Sidebar: a **Vault** tree above the person's own folders, built from
  `gallery_vault_folders`; `outputs` expanded on load, then `sources`, then the rest by name; a
  count beside each folder.
- Clicking a folder loads the files whose `source_path` starts with that folder (one indexed
  request, the existing server-filter path, a `folder:vault:<path>` filter in the URL). Kind, date
  and search then narrow on the client when the folder is fully loaded.
- Sort: `coalesce(file_date, created_at)` newest first. Default view: the grid by folder when the
  workspace has vault files, the session view otherwise.
- Kind chips gain Web, Video, Audio.

**Performance budget.** First paint: one page of files (as today) plus one folder-count call,
both over indexed columns and bounded by the workspace. A folder click: one indexed request. Kind
chips, search and sort inside a loaded folder: zero requests.

## Viewer (web)

- **Web:** fetch through the existing checked download (`fetchChecked`), render in
  `<iframe sandbox="allow-scripts" srcdoc=…>`: no `allow-same-origin`, `allow-top-navigation`,
  `allow-popups` or `allow-forms`. The page runs scripts in an opaque origin and cannot read the
  app's cookies, storage, session or DOM. The preview copy is used when `preview_path` is set.
  Over 60 MB: "Too big to preview" with Download. A Full screen button on the frame.
- **Video, audio:** `<video controls>` / `<audio controls>` on a short-lived signed URL (Storage
  serves byte ranges).
- **Office:** with `preview_path`, the PDF viewer and the first-page thumbnail on the card, as for
  PDF today; the 25 MB PDF limit applies to the copy. Without a copy: the kind icon and Download.
- No screenshot thumbnails for web files (kind icon plus name).
- Deleting a file also removes its preview object (the existing delete action).
- Content-Security-Policy: the frame needs no `frame-src` origin (srcdoc); confirm the app's CSP
  allows it and change only what is needed.

## Import (`scripts/import-files.mjs`)

New flags on the same script; plan stays pure (`plan.mjs`), network in `store.mjs`.

- **Skip list** (always): `py sh bat command service conf yaml yml json js mjs css wasm map ttf
otf woff woff2 tgz gz zip rar 7z skill canvas`. Mentions of these are reported as "skipped".
- **`--prune`:** lists the person's files in the workspace whose extension is on the skip list:
  count, total size, the notes that lose a reference. Asks for the word `delete` (or
  `--yes-delete` for a non-interactive run), then deletes each row (references cascade; the
  delete is audited) and its object, and its preview object.
- **`--backfill`:** for files already imported (matched by storage key), sets `source_path` and
  `file_date` through `file_set_source`.
- **`--deliverables <folder>`** (used as `--deliverables outputs`): also imports files under that
  folder no note mentions, extensions `html htm pdf pptx ppt docx doc xlsx xls csv` only, skipping
  any path with a segment `_source`, `_superseded`, `node_modules`, `dist`, `build` or `assets`.
  Home note: the oldest note (by `created_at`, then path) in the file's folder, else the nearest
  ancestor folder with a note, else the `Uploads` note. Mentioned files keep the existing rules.
- **Previews** (every run, added on re-runs where missing):
  - Office (`pptx ppt docx doc xlsx xls`): `soffice --headless --convert-to pdf` with images
    reduced to 150 dpi, in a temporary folder, 5-minute timeout per file.
  - HTML with relative assets: a local bundler inlines `<script src>`, `<link rel=stylesheet>`,
    `<img src>`, `srcset`, `<source src>` and CSS `url()` as data URIs, resolved relative to the
    referring file (page or stylesheet) and must stay inside the vault, never in a hidden (dot) file
    or folder, never over the network. No copy when an asset is missing, a
    script is a module that imports others, or the result is over 60 MB. Self-contained HTML needs
    no copy.
  - Upload to `<member>/<workspace>/.previews/<file id>.pdf|html` (TUS, as files), then
    `file_set_preview`. A failure is reported with its reason and retried next run.
- New files are inserted with `source_path`, `file_date` (mtime) and the right kind.
- The report adds: skipped (clutter), pruned, backfilled, previews made, previews failed (with
  reasons). `--dry-run` covers every mode and writes nothing.

## Testing

- Unit (node:test): skip list; deliverables walk and skip segments; nearest-folder home note;
  bundler (inlines each asset type, refuses `..` escapes, refuses module imports, size cap,
  missing asset); converter command line and timeout (fake process); prune asks before deleting
  and deletes row, object and preview; backfill idempotent; dry run writes nothing.
- Database: as listed under Database.
- Web unit: kind chips; folder tree from counts; vault-folder filter round-trip in the URL; viewer
  chooses copy over original; size limits; iframe has exactly `allow-scripts`.
- Browser (Playwright): a script inside the frame cannot read `parent.document` or the app's
  cookies; a video plays; an Office file with a copy shows the PDF.
- Live: prune (confirmed by Danijel), backfill, deliverables dry run reviewed with Danijel, real
  run, SQL checks (every row has its object; every `preview_path` has its object; no orphan
  objects outside `.previews/`; every file has a home note), then a look in the gallery.

## Execution DAG

| Task | What                                                               | Depends on |
| ---- | ------------------------------------------------------------------ | ---------- |
| A    | Migration `gallery_tidy` + database tests                          | —          |
| B    | Import: skip list, prune, backfill, deliverables, bundler, convert | A          |
| C    | Gallery: Vault tree, folder filter, dates, sort, kind chips        | A          |
| D    | Viewer: web frame, video, audio, preview copies, delete preview    | A          |
| E    | Apply migration on hosted project; prune, backfill, real run       | A, B, C, D |

Batches: {A}, then {B, C, D} in parallel (B touches `scripts/`, C and D touch `web/src/gallery`
in different files: C the sidebar, filters and loader; D the viewer, card and delete action), then
{E}. Critical path: A, B, E (B is the largest).

## Out of scope

- How vault sync meets the imported files (adopt by `source_path`, or replace).
- Screenshot thumbnails for HTML.
- Serving multi-file decks as sites.
- Importing unmentioned files outside `outputs/`.
- Previews for CAD files (`stl`, `step`, `dxf`).
