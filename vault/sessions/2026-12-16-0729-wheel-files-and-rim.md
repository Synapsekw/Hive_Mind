---
type: session
date: 2026-12-16-0729
branch: task/wheel-actions
trigger: wrapup
status: complete
tags: [session]
related:
  [
    "[[2026-12-15-2132-living-map-and-reader]]",
    "[[2026-12-15-decision-18-a-single-map-and-reading-wheel]]",
  ]
---

# Files and write pulses on the wheel

## What changed

- WheelReader opens readable files in place with the Gallery viewer and signed actions. PDFs fit the panel and support independent zoom. Unsupported formats offer a download in the signed-in app.
- The overview and reader draw a thin themed edge. When an attributed agent trail arrives at a visible note, light spreads both ways and fades. Reduced motion keeps the outline still.
- Added renderer, selection and browser coverage for idle and live maps, locked files, Escape and PDF sizing.

## Why

Files and notes share the wheel. An item without an action looked broken, and the previous rim could lose all colour between writes.

## How to test (for the user)

1. On develop, run `pnpm dev:web` if needed. Open [the idle map](http://localhost:3000/dev/map?nowrites=1). Look for a fine line outside the groups.
2. Open [the live demo](http://localhost:3000/dev/map?live=1). Wait for a simulated write and follow the trail to a wave on the rim.
3. Zoom in, choose Survey.pdf in DMT and click Open file. Zoom the PDF, reset to fit and press Escape. The same file stays selected. Notes offer Read note.

## Open threads

No private files were opened. Check signed-in files and agent writes before deployment. The linked project lists map_writes as applied and also lists remote-only version 20261215112035.

## Next session entry point

Start in web/src/map/WheelReader.tsx and web/src/map/ringMotion.ts.
