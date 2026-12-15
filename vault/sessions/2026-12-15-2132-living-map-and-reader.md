---
type: session
date: 2026-12-15-2132
branch: task/living-map
trigger: wrapup
status: complete
tags: [session]
related: ["[[2026-12-15-decision-18-a-single-map-and-reading-wheel]]"]
---

# Living map and reading wheel

## What changed

- Integrated Timeline (`7d6650b`), agent activity (`9b31636`) and the approved design (`65e6c3e`). Removed Orbit, the counter header and motion picker.
- Added floating navigation, a reversible zoom, a wheel that steps by note or folder, and an on-demand Markdown reader.
- Deferred Vault import and Markdown code, reused Gallery and Vault lists and kept camera frames off the React render path in the overview.
- Reused native keyboard buttons (`49b3f90`). All seven dense-map checks passed. At 5,000 items, full-map zoom measured 16.7 ms p95 both ways and the longest regroup frame fell from about 600 ms to 150 ms.

## Why

The map should stay legible while idle and keep a reader's place as agents work. See [[2026-12-15-decision-18-a-single-map-and-reading-wheel]].

## How to test (for the user)

1. On `develop`, run `pnpm dev:web` if needed. Open [the live demo](http://localhost:3000/dev/map?live=1). The core and web move together and simulated agents update the ring.
2. Scroll up or click a note. Turn the wheel, switch to By folder and choose Read note. Escape closes the text. Fit reverses zoom.
3. Open Search, Timeline and the floating navigation. Filters stay on the map, dates lead to notes and the sidebar reaches Vault, Gallery, Inbox and Settings.
4. Sign in at [the local app](http://localhost:3000/) to read a real note. Reduced motion should show a still wheel and immediate zoom.

## Open threads

- The live demo uses sample data. Hosted write history depends on the pending `map_writes` migration and deployment. A signed Mac release is separate.

## Next session entry point

Start at `web/src/map/MapCanvas.tsx` and `web/e2e/living-map.spec.ts`. Compare the live demo with a signed-in hive after deployment.
