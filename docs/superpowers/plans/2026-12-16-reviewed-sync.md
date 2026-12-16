# Reviewed folder sync implementation plan

**Goal** — H08, H21, H22, H23 and H26. A member reviews a folder against a specific workspace before a Mac takes over. Cloud copies survive missing local paths.

**Architecture** — Postgres owns adoption consent, retention and key rotation. A shared TypeScript scanner produces a local manifest. The Mac app and CLI compare it with a paged cloud inventory, then run the same transfer and retry code.

## Global constraints

Keep the source read-only. Keep secrets out of logs, state, browser storage and command arguments. Use the signed-in member for Settings and a dedicated sync identity for transfers. Keep the Mac download unavailable until a signed release has been verified. Exercise the suite with PGlite, temporary folders and simulated device storage.

## Execution DAG

This is the sync branch of the readiness plan. It can run independently of the map, library and revision work. Internally the critical path is database contracts → shared scanner and transfer state → setup and presentation → integrated checks. Batches follow those edges because each step consumes the preceding contract. Run the independent database, engine, device and browser checks together once the code is integrated.

### 1. Database boundary

**Interfaces** — Consumes the workspace, expected live key ID and optional approved note revisions. Produces a disabled setup key, `sync_inventory`, `sync_activate`, guarded note writes and retained rows.

- [x] In `tests/sync.test.mjs`, cover preview without adoption, a stale device, interrupted setup, one missing item, attachment retention, restore and a changed revision. Exercise the API role matrix in `tests/sharing-rules.test.mjs`.
- [x] In the new `sync_review_and_activation` migration, bind approval to note ID, version, path and incoming digest. Confirm only the held set. Preserve the cloud record, permissions, links and object for later recovery.

### 2. Local comparison and progress

**Interfaces** — Consumes inventory pages and local fingerprints. Produces `reviewChanges`, per-path issues, a stable source identity, retryable links and a separate last-success timestamp.

- [x] Test `scanFolder`, `runOnce` and `now` against a second source, missing directory, partial run, failed state write and a late link target.
- [x] Keep one digest of successful resolutions per source in the private cache. Re-resolve locally, batch pairs and save only after successful submission. On failure the next run retries.

### 3. Device setup and Settings

**Interfaces** — Consumes the comparison and current key ID. Produces a confirmed source, an encrypted credential slot and an active connection, or leaves the working device alone.

- [x] In `desktop/src`, `sync/src/cli.ts` and `web/src/settings`, require review before switching sources. Bind Stop to the exact connection. Offer Vault import in the browser.
- [x] Check cancellation, storage failure and stopping an older Mac in `web/e2e/settings.spec.ts`. Test launch after a partial or stopped run in `desktop/test/status.test.ts`.

## Request budget

Settings loads active keys by membership separately from the 20 most recent inactive records and up to 20 recent runs using the membership and key indexes. Tab switches, disclosure controls and checkboxes require zero requests. An explicit comparison reads 501 path records per page, using the workspace path indexes. No note bodies are fetched. Opening a section renders at most 100 more rows per local increment. Confirmation stages one key, verifies local storage and activates it before resuming transfers. Only changes and newly resolved links are sent, in batches of up to 50 notes, 200 file rows or 2,000 links. Recent runs retain up to 200 path reasons.

## Verification

Run `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, then the sync cases in `web/e2e/settings.spec.ts`. Use disposable accounts and a separate installation for the clean-Mac release checklist in `desktop/README.md`.
