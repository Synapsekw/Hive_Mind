---
type: session
date: 2026-12-16-0757
branch: task/unified-shell
trigger: wrapup
status: complete
tags: [session]
related:
  - "[[2026-12-16-decision-19-shared-floating-navigation]]"
  - "[[2026-12-16-0729-wheel-files-and-rim]]"
---

# One floating workspace across Hive Mind

## What changed

- Shared the compact rail, remembered expansion, hover labels and moving marker across the map, document pages, loading and recovery screens. The marker respects reduced motion.
- Gave Vault and Gallery separate browsing and reading surfaces with shared controls. Opening a note on a small screen brings it into view. Back to notes restores focus to its row.
- Separated Inbox decisions from the queue and fitted Settings tabs, sections and dialogs to the available space.
- Added a lightweight drawing of the ring to sign-in, invitations, password and consent. Long app names and addresses wrap on phones.
- Updated the UI reference and added browser coverage for the integrated layout. The presentation changes add no server reads.

## Why

Leaving the map used to expand the sidebar and move every link. Each destination now uses the same navigation geometry as the wheel. See [[2026-12-16-decision-19-shared-floating-navigation]].

## How to test (for the user)

1. On develop, run `pnpm dev:web` if needed and open the [live map](http://localhost:3000/dev/map?live=1). Visit Vault, Gallery, Inbox and Settings. The same icons stay under the pointer. Press `[` on desktop to expand the rail and switch pages to confirm it stays expanded.
2. Narrow the window to phone width. Open a note near the end of [Vault](http://localhost:3000/dev/vault?live=1). Back to notes returns to that row. In [Gallery](http://localhost:3000/dev/gallery?live=1), choose a file and check its details and preview.
3. Open a proposal in [Inbox](http://localhost:3000/dev/inbox?live=1) and use the arrow keys on the [Settings](http://localhost:3000/dev/settings?live=1) tabs. The active content changes in place. Open [the invitation example](http://localhost:3000/dev/join) to see the ring around the form.

## Open threads

- Verification uses local fixtures. Confirm signed-in flows before a hosted release. The separate Gallery tidy task is still independent.
- Obsidian was closed. The new project links were checked against the tracked files.

## Next session entry point

See `web/src/shell/Shell.tsx` for the shared navigation and `web/e2e/workspace.spec.ts` for the route and motion checks.
