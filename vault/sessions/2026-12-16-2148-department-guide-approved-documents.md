---
type: session
date: 2026-12-16-2148
branch: develop
trigger: wrapup
status: complete
tags: [session, onboarding, documents, mcp]
related:
  - "[[2026-12-16-2111-department-memory-product-review]]"
  - "[[2026-12-16-decision-24-approval-follows-the-current-file]]"
---

# Department guide and approved documents

## What changed

- Merged and pushed `0e2c09c` to develop and cleaned all four task worktrees. [Develop CI passed](https://github.com/Synapsekw/Hive_Mind/actions/runs/49863107354). Opened [draft PR 15](https://github.com/Synapsekw/Hive_Mind/pull/15).
- Added email-first joining, Guide on the brain map, private browser notes, wider search and guided Claude and ChatGPT setup. Prepared a two-page colleague guide using synthetic screenshots.
- Added Library previews, owner review and replacement, explicit withdrawal and two approved-document tools. See [[2026-12-16-decision-24-approval-follows-the-current-file]].
- Typecheck, lint, 3,311 automated tests and build passed. The integrated local Chrome run passed 142 checks. A second run passed all 11 setup and approval checks including the new prompt and download checks.

## Why

A colleague needs current evidence for reports from a browser or their own AI. Sharing and approving the indexed text are separate human decisions.

## How to test (for the user)

1. On develop, run `pnpm dev:web` and open [the demo](http://localhost:3000/dev/map?live=1&welcome=1). The Guide opens over the brain map. Try New note and confirm it starts private.
2. Open [the sample Library](http://localhost:3000/dev/gallery). Check a deck, spreadsheet and ZIP. An unreadable file shows details and Download.
3. Open [the sample approval](http://localhost:3000/dev/approved). Choose Review for AI, replace River 2025 and approve version 2. Verify withdrawal. [An expired citation](http://localhost:3000/dev/approved?stale=1) requires an explicit choice to open the latest version.
4. Try [the setup guide](http://localhost:3000/dev/settings?tab=agents&connect=1&member=1). Choose Claude or ChatGPT. Expect provider instructions and a copyable check. The demo makes no live connection.

## Open threads

- Live activation awaits the owner. The linked dry run listed only `20261216172552_approved_documents.sql`. No live schema, connector, file, membership or sharing changes were made. ChatGPT needs the owner to register the callback for each account.

## Next session entry point

Follow the department workflow in `docs/release-checks.md` before production. Verify two members, actual email and both providers with sample data. Refresh the tools and test replacement plus withdrawal in fresh chats.
