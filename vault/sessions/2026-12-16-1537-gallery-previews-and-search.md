---
type: session
date: 2026-12-16-1537
branch: task/gallery-experience
trigger: wrapup
status: complete
tags: [session, gallery]
related:
  - "[[2026-12-16-1608-live-gallery-search-release]]"
  - "[[2026-12-16-decision-22-gallery-text-follows-file-access]]"
  - "[[2026-12-16-gallery-previews-and-search-design]]"
---

# Browse, preview and search files in Gallery

## What changed

- Built the approved Grid, Focus and List alongside the existing session grouping. Layout changes keep the selection and use loaded metadata. Opening a cover goes directly to the viewer or file details. The separate details control keeps download, file management, note and sharing information accessible.
- Added extension, local file date, folder, owner, session, agent, category and scope filters with four sort orders and shareable URLs. The query can search names, indexed file words or all fields. Plain-text excerpts highlight matching terms.
- Added bounded preview rendering, shared work for visible covers, automatic extraction from browser uploads and an owner-controlled backlog action with progress and Stop. No external document conversion.
- Added `20261216111725_gallery_search.sql`, tests and release guidance. See [[2026-12-16-decision-22-gallery-text-follows-file-access]] for replacement and sharing behavior.
- Verified the integration in Chromium using synthetic files, including the phone sheet, a hit beyond file 200 and a local-day boundary. Database tests cover revocation, isolation, pagination, revision changes and restricted identities.

## Why

Large libraries were hard to scan and local filename filtering could miss older files. The preview, search and layout changes make it possible to recognize a file, narrow the library and open the right result without losing one's place.

## How to test (for the user)

1. On `develop` run `pnpm install --frozen-lockfile` and `pnpm dev:web`. Open `http://localhost:3000/dev/gallery?vault=1&more=1&many=1&index=1`. These are synthetic files. Grid opens first on a fresh browser.
2. Choose **File contents** in the search menu. Search for `breakwater`. Expect a highlighted excerpt in `Archive 247.pdf`. Choose PDF and DOCX in **Type**. Removing PDF should hide the result. Use **Clear all**.
3. Open **Focus**, move with the wheel or arrows, then choose **List**. The same file should stay selected. Open a PDF, press Escape and use its details button to inspect its access and download action.
4. Choose **Index my files** in the search menu, then **Start indexing**. In this demo the owner example is one Markdown file. Search file contents for `takeoff` and expect `meeting-notes.md`. Reload to reset the in-memory demo.

## Open threads

- Production remains on PR #13. Apply the new migration before the web release. Run signed-in checks with separate members using `docs/release-checks.md`. No hosted content was processed.
- Owners can then index existing files. Scans without text and recordings remain searchable by metadata. ZIP search is limited to entry names.

## Next session entry point

Start with the Gallery section of `docs/release-checks.md` and confirm the linked project's migration history before a hosted rollout.
