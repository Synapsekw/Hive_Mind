---
type: session
date: 2026-12-15-1405
branch: develop
trigger: wrapup
status: complete
tags: [session]
related:
  [
    "[[2026-11-25-1616-gallery-v2-merged-and-deployed]]",
    "[[2026-11-30-2105-vault-sync-live-and-mac-app]]",
  ]
---

# The vault's files are in the gallery, tied to their notes

## What changed

- Note parity checked between the app and the local DRA vault: 1,641 notes identical, two missing
  Aldar session notes written in, `file-index.md` (over 1 MB) skipped by design.
- New `scripts/import-files.mjs` (`pnpm import:files`) with `scripts/import-files/plan.mjs` (pure:
  mentions, resolution, home note, storage key) and `store.mjs` (REST plus resumable TUS upload).
  It imports every non-markdown file that a note mentions, homes it on the oldest note naming its
  full path, and adds a reference from every other mentioning note. `--hive` chooses among hives.
- Migration `20261126090032_files_bucket_2gb` raises the `files` bucket limit to 2 GB.
- Spec `docs/superpowers/specs/2026-11-26-vault-files-import-design.md`, plan of the same date,
  built by subagents with task and final reviews. Merged as `180114d`.
- The real run is done on the hosted project: 1,074 files (8.9 GB), 675 references, 215 home notes;
  SQL checks clean (no row without its object, no object without a row, no file without a home
  note, no size mismatch).
- The gallery error `column files.vault_path does not exist` was a page loaded just before the
  vault-sync migration landed; nothing to fix.

## Why

Danijel wanted the decks, PDFs and sheets the vault's notes talk about in the gallery, each shown on
the notes that mention it, not only the notes' text.

## How to test (for the user)

1. Pull `develop`; run `pnpm dev:web` (hosted project) and sign in.
2. Open `/gallery`: about 1,074 files dated 2026-11-26, of kinds PDF, slides, doc, sheet and other.
3. Open a proposal note in `/vault` (for example one under `outputs/proposals/Aldar/`): its Files
   list shows the PDF or deck it mentions; open it from there.
4. Re-run the import with `--dry-run` from the repo root:
   `pnpm import:files "<vault folder>" Main --hive "Synapse" --dry-run`. Expect 0 new, the rest
   "already there".

## Open threads

- Vault sync and this importer overlap: the imported files carry no `vault_path`, so turning on file
  sync for the DRA vault would upload all 1,074 again (about 9 GB). Decide first: sync adopts the
  existing files (a migration), or the imported files are removed and sync takes over.
- Gallery clean-up, findings only (no design yet): every imported file has the same date and no
  session, so the default session view is one pile; the vault folder structure is not shown;
  `sources/zain` (341 files from 8 notes) crowds out `outputs/`; "other" holds 358 files (118 HTML,
  109 `.py`, json, js, zip, mp4) and old `.doc` files land there instead of "doc"; no preview for
  HTML, video or Office files; no way to mark important files. Open question to Danijel: what
  "important" means (deliverables in `outputs/`, pinned by hand, or most-mentioned).
- 35 ambiguous and 99 missing mentions were reported by the dry run and not linked.

## Next session entry point

Start the gallery clean-up brainstorm from the findings above (look first, per the interface
rework rule), and settle the sync-versus-import decision before file sync is turned on for the DRA
vault.
