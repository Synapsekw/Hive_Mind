---
type: adr
date: 2026-12-15
status: accepted
tags: [decision]
related:
  - "[[2026-12-15-decision-17-one-glass-look-with-accent-themes]]"
  - "[[2026-12-15-2132-living-map-and-reader]]"
---

# A single map and reading wheel

## Context

Danijel wanted the map to feel alive while quiet and to make individual notes legible at high density. The earlier camera moved beneath an independently mounted reader. A second glide followed the panel resize and made Fit appear unresponsive.

## Decision

Keep the theme and single canvas from decisions 14 and 17. Replace the former navigation and stillness rules. The map has Rings and Timeline, floating navigation and tools that open in place. The overview keeps stable hit targets. The neutral core and real link curves move together while visible, subject to reduced motion. Distinct markers show recent agent sessions. A trail requires a newly observed, visible note and explicit attribution to the member's own agent.

The reading wheel keeps a note key at a fixed reading point. A reversible 420 ms transition interpolates centre, radius and bearing. During travel the renderer reuses the overview and draws the visible dial slots. A current note body is requested through the existing Vault action only when the reader asks.

## Rationale

Stable geometry makes hover reliable. Separating decorative motion from attributed activity keeps a quiet hive honest. A single transition avoids simultaneous changes to the camera and the visible wheel. The 14-day chart needs only totals and can skip the monthly archive sort.

## Consequences

The rail can expand without changing the map screen. Opening filters keeps the wheel available. Readable links sit on the dial. With no write history the timeline can still show creation dates. The local live fixture exercises fresh snapshots without external writes.

## Related

- [[2026-11-23-decision-14-the-map-is-drawn-on-one-canvas]]
- [[2026-12-15-2132-living-map-and-reader]]
