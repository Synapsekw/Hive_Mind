---
type: session
date: 2026-12-15-1821
branch: develop
trigger: wrapup
status: complete
tags: [session]
related:
  - "[[2026-12-15-decision-17-one-glass-look-with-accent-themes]]"
  - "[[2026-11-24-decision-16-eight-hand-tuned-themes-replace-keystone-glass]]"
  - "[[2026-11-24-1928-eight-hand-tuned-themes]]"
---

# The glass look and the instrument ring

## What changed

- Danijel brought a reference (a monochrome dashboard round one ring, colour only where something
  happens). Three mockups, then one he approved: `docs/ui/instrument-ring.mock.html`. Spec
  `docs/superpowers/specs/2026-12-15-instrument-ring-glass-look-design.md`, plan of the same date,
  built by subagents in four task branches with a review after every task and a whole-branch review
  before each merge. On `develop` as `41ed67e`.
- **Look, every page:** one fixed grey gradient, frosted glass rail and cards, Geist. Fixed colours
  are in `web/src/theme/base.json`; a theme decides only its accent. Seven themes; Paper is gone.
- **Map:** Rings is the instrument ring (a band with a tick or title per note, a spike per note for
  its writes in 24 hours, a web of links). At 180% zoom and above the rail folds and seven panels
  rise; the Today button zooms in on the group being written to now. The side panel shows only the
  selected note. In windows of 1100 x 560 and up the canvas runs under the glass.
- **Data:** migration `20261215105840_map_writes` adds `map_writes(hive)` over the existing
  `note_versions` history, for readable notes only, with nine sharing tests. No new table.
- **Records:** [[2026-12-15-decision-17-one-glass-look-with-accent-themes]] replaces decision 16;
  `docs/ui-concept.md` rewritten against the code.

## Why

Danijel wanted the map to read like an instrument: quiet at rest, with colour only where agents are
writing now, and the day's activity beside it without leaving the map. Decision 16 had removed glass
three weeks earlier; it returns on purpose, measured by a GPU frame check.

## How to test (for the user)

1. Pull `develop`, run `pnpm install` and `pnpm dev:web`, open `http://localhost:3000/dev/map?inbox=2`.
   Expected: a grey gradient page, a glass rail, Geist text, Rings as a ring with one gold group.
2. Press Today. Expected: the map zooms to about 240% on the gold group, the rail folds to icons,
   seven panels rise from the bottom.
3. Click a row in Recent writes. Expected: that note is selected, the side panel shows only that
   note, the zoom does not jump.
4. Press Fit. Expected: 100%, panels gone, rail back.
5. Account menu, Appearance. Expected: seven swatches; choosing one changes only the accent.
6. Open Vault, Inbox, Gallery and Settings. Expected: the same layouts as before, on glass.
7. The real map (`/`, hosted data) shows stub spikes and "No write history yet." until the
   migration is applied to the hosted project.

## Open threads

- The hosted project does not have `20261215105840_map_writes` yet: `supabase db push --include-all`,
  with Danijel's yes. `develop` is not deployed to Netlify.
- Follow-ups not built: the web of links ignores the filter; "Agent writes" counts notes whose last
  change was by an agent; a selected note can leave the view after a refresh when zoomed in;
  `foldAware` accepts a `flex-basis` transition end from any element; a pick during Today's pending
  switch does not cancel the zoom; no unit test for the inset measure; the page exposes no camera
  position for browser tests; `join.spec.ts` "Save and Skip are disabled" is flaky in full runs.
- Moonstone's accent is nearly white, so "busy" reads as brightness there. No light theme.
- Parallel subagents in one worktree share the git index: one commit swept in another agent's staged
  file (`64d9ece` holds `FoldProvider.tsx`). Give parallel agents their own worktrees next time.

## Next session entry point

Have Danijel try the look and the ring on `/dev/map`, then apply the migration to the hosted project
and deploy `develop`. Tuning requests start from `web/src/theme/base.json` (look) and
`web/src/map/rim.ts` and `instrument.ts` (ring).
