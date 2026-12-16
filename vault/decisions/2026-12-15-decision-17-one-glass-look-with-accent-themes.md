---
type: adr
date: 2026-12-15
status: accepted
tags: [decision, ui, design, map]
related:
  - "[[2026-11-24-decision-16-eight-hand-tuned-themes-replace-keystone-glass]]"
  - "[[2026-11-20-decision-07-brain-dashboard-is-the-map]]"
  - "[[2026-11-23-decision-14-the-map-is-drawn-on-one-canvas]]"
  - "[[2026-12-15-instrument-ring-glass-look-design]]"
---

# Decision 17: one glass look with accent themes, and Rings as the instrument ring

## Context

Danijel brought a reference on 2026-12-15: a monochrome operations dashboard built around one
large ring, where colour appears only where something is happening. He approved a mockup of it
(`docs/ui/instrument-ring.mock.html`) the same day. The design is in
[[2026-12-15-instrument-ring-glass-look-design]]. Decision 16 had made every surface flat and
given each of eight themes its own page, card and text colours.

## Decision

- **One look for every page.** A fixed page gradient of dark greys, lighter at the top left;
  frosted glass for the rail, bars, cards and panels; Geist as the font. The fixed colours are in
  `web/src/theme/base.json`.
- **Themes change only the accent.** A theme record in `web/src/theme/themes.json` holds the
  accent, the text on it, the glow, the hub colour and the text of an active row. There are seven:
  Honey (default), Abyss, Ember, Aurora, Moonstone, Ultraviolet and Blueprint. Paper, and with it
  the light mode and `data-mode`, is gone; a stored "paper" falls back to Honey. Blueprint lost its
  grid. The freshness ramp is the same grey in every theme.
- **Rings is the instrument ring.** The map's first view is a band cut into one sector per group,
  a tick or a title for each note on the rim, a spike outside it for each note's writes in the
  last 24 hours, and a web of links inside. It is grey at rest; the accent marks what was written
  to in the last hour and what needs the person.
- **The map has two levels.** Zoomed out, the ring is the only thing on screen, with a counter
  strip along the top. From 180% zoom, in Rings, the rail folds and seven glass panels rise from
  the bottom: Recent writes, Agent writes (14 days), By person, Agents, Today, Needs you and
  Freshness. The side panel keeps only the selected note.
- **Write history comes from the existing `note_versions` table**, through the read-only function
  `public.map_writes(hive)`. It adds no table and no sharing rule.

## What it replaces and what it amends

It replaces decision 16's flat eight themes. Glass returns on purpose, with its cost named: backdrop
blur is paid by the GPU on every frame, and the headless Chrome of earlier checks hid that cost
([[2026-11-24-gotcha-10-headless-chrome-hides-gpu-shadow-blur-cost]]). It is measured by `web/e2e/zoom-map-perf.spec.ts`, which runs
with the GPU on at `deviceScaleFactor` 2 on one worker. Popovers and menus use a 99% opaque fill
with no blur, because text showed through a 90% one, and a browser without backdrop blur gets
solid fills.

It amends the UI concept's "no dashboards of widgets" ([[2026-11-20-decision-07-brain-dashboard-is-the-map]]):
the map is the only thing on screen when zoomed out, and panels appear only when the person zooms
in. It keeps decision 7 (the map is the brain dashboard) and decision 14 (one canvas): the ring is
drawn on the same canvas, and zooming, the panels, Group by, filter and search cost no request.

## Departures from the design, decided while building

- The ring does not rotate. Positions, the hit grid and the hidden button list stay in ring
  coordinates; "turning toward a group" is the camera framing that group.
- Hubs and agents stay on the map as small marks (a hub on the inner edge of its sector, agents on
  a small circle round the index), so choosing a group and the hidden list keep working.
- Link pulses are not drawn in Rings; a hovered or selected note's links are drawn bright.
- A refresh or a change of Group by applies at once in Rings. Switching into Rings from Timeline
  or Orbit still glides, and the ring appears when the dots land.
- The grey ramp is the same in every theme, so a theme no longer has a ramp, a tint or page and
  text colours.
- The counter strip's first cell shows the view and the grouping, not the hive's name, which is at
  the top of the rail.
- The canvas runs under the glass (full bleed) only in windows of 1100 x 560 and up. Smaller
  windows keep the map in a card with the panels below it.
- The Today button frames the busiest group at no less than 180% and no more than about 240%. In
  Rings, a click on a note while zoomed out frames it at no more than 160%, so a click never opens the zoomed-in level.
- Contrast is checked on glass over the lightest and the darkest point of the page gradient, and in
  a menu.

## Consequences

- Seven themes, no light theme. Anyone who had Paper lands on Honey.
- Moonstone's accent is nearly white, so "busy" reads as brightness there, not as hue.
- The ring does not rotate, and link pulses are gone in Rings.
- The web of links ignores the filter. "Agent writes" counts notes whose last change was by an
  agent. A selected note can leave the view after a refresh when zoomed in.
- Without write history (an older database, or the call failed) spikes are stubs, and Recent writes
  and Freshness say "No write history yet."
- The feed is as fresh as the last refresh (window focus, at most once a minute). Live streaming
  is not built.
- The hosted database gets migration `20261215105840_map_writes.sql` by hand (`supabase db push`),
  with Danijel's yes.
- Supersedes [[2026-11-24-decision-16-eight-hand-tuned-themes-replace-keystone-glass]].
