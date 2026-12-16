---
type: adr
date: 2026-12-16
status: accepted
tags: [decision, sync, gallery]
related:
  - "[[2026-12-16-1435-gallery-tidy-merged]]"
  - "[[2026-12-15-1405-vault-files-in-the-gallery]]"
  - "[[2026-11-30-2105-vault-sync-live-and-mac-app]]"
---

# Vault sync adopts the files the importer put in the gallery

## Context

`pnpm import:files` put about 1,040 of the DRA vault's files in the gallery (workspace `Main`), each
with its vault path (`files.source_path`), its date on disk (`file_date`), its home note and
references, and for Office files and multi-file pages a preview copy. Vault sync keys the files it
keeps by `vault_path` and `sync_sha256`, which only the sync may set. Those are null on imported
rows, so turning sync on for the DRA vault would upload every imported file again (several GB) as a
second row with no preview, no date and no references.

## Decision

The sync adopts an imported file rather than uploading it: when its run finds a local file at path
P that it does not keep yet, and the workspace has a row of the same member with
`source_path = P`, `synced_by` null, the same size and `file_date` equal to the file's modified
time, a sync-only database function records `vault_path`, `synced_by` and the client's
`sync_sha256` on that row and uploads nothing. Any mismatch falls back to a normal upload. The
alternative, deleting the imported files and letting sync upload them, was rejected: it re-sends
the bytes and loses previews, dates, references and the folder tree, which sync rows do not carry.

## Consequences

- One new sync function plus a test that a person, an agent or another member's key cannot adopt,
  and that a size or date mismatch is not adopted. The folder review before activation lists adopted
  files like any other kept file.
- The importer stays for the deliverables and previews. After adoption, a file changed on disk is
  updated by sync, which must also clear its now stale preview copy so the next importer run makes
  a new one.
- Until this ships, file sync stays off for the DRA vault.
