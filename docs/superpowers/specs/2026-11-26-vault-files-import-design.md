---
type: spec
status: approved
last-updated: 2026-11-26
tags: [project/hive-mind, spec, db, scripts]
---

# Vault files import: the vault's binaries in the gallery, tied to their notes — design

Follows [gallery v2](2026-11-24-gallery-v2-design.md) (shipped) and the folder import of notes
(`scripts/import-vault.mjs`). The notes of the DRA vault are in the hive (workspace "Main" of
hive "Synapse"); its decks, PDFs, spreadsheets, images and videos are not. This slice puts the
files the notes talk about into the gallery, each with a home note and references, so a note
in the hive shows the files it mentions.

## Intent

- Import, from a local vault folder, every non-markdown file that at least one note mentions.
- Give each file one **home note** (decides who can read it) and a **reference** from every
  other note that mentions it, exactly as gallery v2 defines them.
- Be safe to run again: a second run uploads only what is new and changes nothing else.
- Nothing becomes readable by anyone else. Sharing stays the person's decision in the app.

## Facts it is built on (measured 2026-11-26)

- Local vault `~/Dev/DRA Vault/DRA (Drones, Robotics, AI)`: 1,644 notes, 12,826 other files
  (25 GB). About 4,900 are documents, images or media (20 GB); the rest are build output (JS,
  wasm, fonts, HTML bundles).
- Notes in the hive match the local notes byte for byte (1,643 of 1,644; `file-index.md` is
  over the importer's 1 MB limit). Two missing session notes were written in on 2026-11-26.
- About 1,218 files are mentioned by a note (13 GB); 68 files are over 50 MB, the largest is
  1.5 GB (`sources/e&/client-presentations/Railway use cases.pptx`). 600 file names are used
  by more than one file.
- Bucket `files`: private, `file_size_limit` 52,428,800 (50 MB). The project is on the Pro
  plan (100 GB storage included).
- Storage paths must start `<member_id>/<workspace_id>/` (trigger in
  `20261122063919_file_storage.sql`); `files.kind` is set by a trigger (gallery v2).

## Decisions

| Question                 | Decision                                                                |
| ------------------------ | ----------------------------------------------------------------------- |
| Which files              | Only files a note mentions; all kinds except `.md`                      |
| Per-file cap             | 2 GB (bucket limit raised by migration); larger files are reported      |
| Home note                | Oldest note (by date written) naming the full path, else oldest mention |
| How it runs              | A CLI script signed in as the person, not the browser, not an agent     |
| Changed file on a re-run | Reported, not overwritten (file versions are out of scope)              |
| Browser upload limit     | Unchanged at 50 MB                                                      |

## What counts as a mention

A note mentions a file when its body (frontmatter excluded) contains one of:

1. An Obsidian embed or wiki link to a non-`.md` target: `![[x.pdf]]`, `[[x.pdf]]`,
   `[[x.pdf|label]]`, `[[folder/x.pdf#page=3]]` (the `#…` and `|…` parts are dropped).
2. A markdown link or image: `[label](path/x.pdf)`, `![](path/x.png)`, with `%20` and other
   percent escapes decoded and `<…>` angle brackets removed. `http(s):` and `mailto:` targets are
   ignored.
3. A vault path written out, in backticks or plain text: `` `outputs/decks/Aldar/x.pptx` ``. A
   path counts when it names an existing file exactly (vault-relative, case-sensitive first,
   then case-insensitive). A path may start after a space, a quote (straight or curly), a
   colon, a comma, a semicolon, `=` or any bracket.
4. An absolute link into the vault: `[label](computer:///Users/…/<vault>/outputs/x.pdf)` or a
   `file://` link. Percent escapes are decoded; when the path lies inside the vault folder it is
   read as that vault-relative path (a full-path mention). Links outside the vault are ignored.
5. A bare file name in backticks: `` `Aldar PSF V3.xlsx` `` (no `/`), resolved by the bare-name
   rules below. Bare names in plain text outside backticks do not count.

A wiki or markdown link counts as a file mention only when its extension is one some file in
the vault has; `[[Squad strategy v2.0]]` is a link to a note, not a missing file.

Resolution of a target to one file:

- A target containing `/` is tried as vault-relative, then relative to the note's folder; if
  neither names a file it is **missing** (no fuzzy matching on folders). An exact-case match is
  preferred over a case-insensitive one; two files differing only in case are both kept.
- A bare file name resolves when exactly one file in the vault has that name (case-insensitive).
  When several do, Obsidian's rule applies: the candidate in the note's own folder, else the one
  with the shortest path. If two candidates still tie, the mention is **ambiguous** and goes on
  the report; nothing is linked for it.
- A target that resolves to no file goes on the report as **missing** (useful to find broken
  embeds), and nothing else happens.

Files are walked with the same rules as notes: dot-folders and dot-files are skipped. Notes over
1 MB are not read (they are not in the hive).

## Home note and references

For each file, the mentioning notes are sorted by the hive note's written date (`created_at`,
which carries the real date since `20261124153504_note_dates.sql`), then by path:

- **Home note:** the first note whose mention named the file by a full vault path (rules 1–4 with
  a `/`); if none did, the first mentioning note. It becomes `files.note_id`.
- **References:** every other mentioning note, one `file_references` row each.

A mentioning note that is not in the hive (for example `file-index.md`) is left out; a file
whose only mentions are such notes is reported as **no note in the hive** and not uploaded.

## Storage key and name

- `storage_path = <member_id>/<workspace_id>/<vault-relative path>`.
- Supabase Storage refuses some characters in object keys. A path segment that is not plain
  safe ASCII (`A–Z a–z 0–9 space ! - . * ' ( ) _ & $ @ = ; : + , ?` and `/`) is replaced by an
  ASCII form: Unicode NFKD, accents dropped, other characters replaced by `_`, plus a short hash
  of the original segment so two different names never collide. The rule is a pure function, so
  a re-run computes the same key.
- `files.name` keeps the real file name; `files.mime` from an extension table (the MCP
  server's, plus video, audio, webp and gif; none when unknown); `files.size_bytes` from disk.

## The run

```
node --env-file=.env scripts/import-files.mjs <vault folder> <workspace>
     [--include <path>]... [--exclude <path>]... [--dry-run] [--concurrency 3]
```

Also as `pnpm import:files`. Steps:

1. Sign in as the person (email and password prompted, or `HIVE_PERSON_EMAIL` /
   `HIVE_PERSON_PASSWORD`), read the own membership: the same functions `import-vault.mjs`
   exports, reused, not copied.
2. Walk the vault, read notes, find mentions, resolve them (pure, no network).
3. Read the workspace's notes (`id, path, created_at`) and the member's existing files in it
   (`id, storage_path, size_bytes`) and references, paged, as in `import-vault`.
4. Plan per file: **new**, **already there** (same key and size), **changed on disk** (same key,
   other size: reported only), **too big** (over 2 GB), **no note in the hive**.
5. Unless `--dry-run`: for each new file, upload by TUS (resumable, 6 MB chunks) to bucket
   `files` at its key, then insert the `files` row with its home note, then insert its
   references. Missing references of files already there are added too (a note written since the
   last run). A few files at a time (`--concurrency`, default 3).
6. Print the report: counts per outcome, total bytes uploaded, and the lists for too big,
   changed, ambiguous, missing and failed; with `--json` the report is printed as JSON instead.

An upload that fails leaves no `files` row; the next run retries it. An object uploaded whose row
insert fails is removed again (the person may delete their own objects) and reported as failed.
Interrupted runs are safe to repeat: an object already in Storage without a row is removed and
uploaded again (the bucket has no update policy, so nothing is ever overwritten in place). A
run longer than the one-hour session refreshes it with the refresh token.

## Database change

One migration, minted with `scripts/new-migration.sh files_bucket_2gb`:

- `update storage.buckets set file_size_limit = 2147483648 where id = 'files';`

The MCP server (50 MB) and the browser upload (50 MB) keep their own limits. Runbook note in
`docs/hosted-db-bringup.md`: the project-wide Storage upload limit (dashboard, Storage →
Settings) must be at least 2 GB; it is a project setting, not schema.

No sharing rule changes. Every insert goes through the existing policies as the person:
`files` (own member, own workspace, own path prefix, home note one's own), `file_references`
(both sides readable, file one's own), `storage.objects` (own prefix). The plan's first task
verifies these accept a person's insert with a test; if one does not, that is a new migration
plus a sharing-rules test, not a workaround in the script.

## Performance budget

No new screen and no new read path. The gallery already pages over indexed
`files (hive_id, created_at desc, id)`; about 1,200 new rows and their references do not change a
hot path. The script's reads are paged (200 rows) over indexed `workspace_id` / `member_id`.

## Testing

- Unit (node:test, `tests/import-files.test.mjs`), against fixtures and a fake store as
  `import-vault` is tested:
  - mention finding: each syntax above, `#`/`|` suffixes, percent escapes, angle brackets,
    URLs ignored, frontmatter ignored, code fences included (paths in code are mentions);
  - resolution: path, note-relative path, unique bare name, same-folder preference, shortest
    path, ambiguous, missing, case-insensitive fallback;
  - home note selection: full-path mention wins over an older bare-name mention; date then path
    order; mentions from notes not in the hive dropped;
  - storage key: safe paths unchanged, unsafe segments made ASCII and stable, no collision for
    two names that fold to the same ASCII;
  - plan: new, already there, changed, too big, no note; missing references added on a re-run;
  - run: failed upload leaves no row; failed row removes the object; dry run writes nothing.
- Database (`tests/sharing-rules.test.mjs` or a new file run by `pnpm test`): bucket limit is
  2 GB after the migration; a person can insert a `files` row on their own note and a reference
  from their own note; an agent identity still cannot insert a reference it is not allowed.
- Live: dry run on the real vault (counts compared to the facts above), then the real run, then
  counts checked by SQL (files per kind, references, every file with a home note) and a look in
  the gallery and a note's "Files".

## Execution DAG

Independent units: the migration (A), the pure mention/resolve/home/key module (B), the Storage
and REST layer with TUS (C). The CLI and report (D) joins B and C.

| Task | What                                                 | Depends on |
| ---- | ---------------------------------------------------- | ---------- |
| A    | Migration `files_bucket_2gb` + database tests        | —          |
| B    | `scripts/import-files/plan.mjs` (pure) + unit tests  | —          |
| C    | `scripts/import-files/store.mjs` (REST, TUS) + tests | —          |
| D    | `scripts/import-files.mjs` CLI, report, run + tests  | B, C       |
| E    | Apply migration on hosted project, dry run, real run | A, D       |

Batches: {A, B, C} in parallel, then {D}, then {E}. Critical path: B or C → D → E.

## Out of scope

- Files no note mentions (about 3,600); a later run can add them under the Uploads note.
- Overwriting a changed file, or file versions.
- Build output folders as browsable sites (HTML bundles with their JS and wasm).
- Turning the mentions in note text into clickable gallery links in the vault reader.
- Raising the browser or MCP upload limits.
