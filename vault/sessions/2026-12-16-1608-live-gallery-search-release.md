---
type: session
date: 2026-12-16-1608
branch: develop
trigger: wrapup
status: complete
tags: [session, gallery, release]
related:
  - "[[2026-12-16-1537-gallery-previews-and-search]]"
  - "[[2026-12-16-decision-22-gallery-text-follows-file-access]]"
---

# Live Gallery search release

## What changed

- Applied only `20261216111725_gallery_search` to the existing hosted project. All 34 versions match. Confirmed row-level security, no anonymous reads and no direct client inserts.
- Merged [PR 14](https://github.com/Synapsekw/Hive_Mind/pull/14) as `6f75199`. [Main CI](https://github.com/Synapsekw/Hive_Mind/actions/runs/49791291397) passed. The release excludes later desktop capture work.
- Published the checked Netlify build `6b227c423d1644c202c115a5` at 11:59 UTC. The preview and live site matched on 12 asset references. Sign-in, protected redirects and three connector discovery checks passed.
- Started indexing through the signed-in owner's Gallery. A content-only search returned five real matches early in the run. Cleared the query and confirmed that resuming kept earlier results.

## Why

The app reads file revisions on the first Gallery request. The migration had to precede publication. Each owner separately authorizes extraction of existing files.

## How to test (for the user)

1. Sign in at [Gallery](https://hive-mind-synapse.netlify.app/gallery). Choose **Grid** to browse covers, then **Focus** to move between files with the arrow keys.
2. Choose **File contents** from the left side of the search box. Search for a word in an indexed document and look for the matching excerpt.
3. Filter by **Type** and **Date**. Expect only files satisfying both. **Clear all** restores the library.

## Open threads

- At 13:41 UTC there were 126 saved results and 931 pending. The Chrome window became unavailable. The deployment is complete and the owner backfill is incomplete. Keep the Gallery open during a run. Retry missing files after an interruption or expired links.
- Verify sharing and revocation with separate test accounts. No access changes were made on real files.

## Next session entry point

Check the signed-in Gallery for a running job. If idle, use **Search in → Index my files → Start indexing**. Compare the owner's saved and pending counts before reporting completion.
