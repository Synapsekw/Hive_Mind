---
type: spec
status: shipped
last-updated: 2026-12-15
tags: [project/hive-mind, spec, ui, map, themes]
related:
  - "[[2026-11-24-decision-16-eight-hand-tuned-themes-replace-keystone-glass]]"
  - "[[2026-11-20-decision-07-brain-dashboard-is-the-map]]"
  - "[[2026-11-23-decision-14-the-map-is-drawn-on-one-canvas]]"
---

# The instrument ring and the glass look — design

Danijel brought a reference: a monochrome operations dashboard built around one large ring, where
colour appears only where something is happening. This spec brings that idea to Hive Mind. The map
stays the one idea on the screen. Rings is redrawn as an "instrument ring", zooming in turns the
map into a console with panels, and the whole app moves to a dark grey gradient with frosted
glass surfaces and the Geist font.

The approved mockup is [`docs/ui/instrument-ring.mock.html`](../../ui/instrument-ring.mock.html).
Open it in a browser. It has switches for the zoom level and for a busy or resting hive. It is a
picture of the target, drawn with sample data, and not code to reuse.

Built 2026-12-15. What was built differs from this design in the ways recorded in
[[2026-12-15-decision-17-one-glass-look-with-accent-themes]].

## Decisions (Danijel, 2026-12-15)

| Question             | Decision                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| Shape                | The instrument ring is the map zoomed out. The console with panels is the same map zoomed in.           |
| Font                 | Geist replaces Inter. The mono uppercase labels of the first mockup are rejected.                       |
| Background           | A dark grey gradient, lighter at the top left.                                                          |
| Surfaces             | The rail, bars, cards and panels are frosted glass, and the map shows through them.                     |
| Themes               | A theme changes only the accent and the glow. Seven accents stay; Paper is dropped.                     |
| Reach                | Every page takes the look in the same build. Only the map changes in behaviour.                         |
| Spikes               | A spike shows how many times a note was written to in the last 24 hours, from the stored write history. |
| Side panel           | It shows the selected note only. The day's numbers live in the zoomed-in panels.                        |
| Panels at which zoom | Only zoomed in. Zoomed out shows no panels.                                                             |

Rejected: a colour-only ninth theme on today's map (too small a change), the console as a
separate always-on layout (a third of the hive would always be off screen), and full gradient and
glass versions of all eight themes including a light one (eight looks to tune and check by hand).

## 1. The look, on every page

- **Background.** One fixed gradient of dark greys on the page, the same in every theme: lighter
  at the top left, near black at the bottom right. It does not move or animate.
- **Glass.** The left rail, the counter strip, the map's controls, cards, the side panel, popovers
  and dialogs are glass: a faint white fill, a backdrop blur, a 1 px light line and a soft inner
  highlight. The values come from shared tokens (fill, line, blur), set once.
- **Font.** Geist, self-hosted as Inter is today (a variable `woff2` beside its licence, no request
  to a font service). JetBrains Mono is no longer used for counts and labels; numbers use Geist
  with tabular figures. Labels are sentence case, not uppercase.
- **Themes.** `themes.json` shrinks to what a theme still decides: accent, text on the accent,
  glow, hub colour, the active fill and text, and the three ramp colours. Page, card and line
  colours leave the theme and become the fixed gradient and glass tokens. The seven themes are
  Honey (default), Abyss, Ember, Aurora, Moonstone, Ultraviolet and Blueprint. Blueprint loses its
  grid. A browser that has Paper stored falls back to Honey.
- **Other pages.** Vault, Inbox, Gallery, Settings, Join, the sign-in and consent screens keep
  their layouts, words and behaviour. Their rail and cards become glass over the gradient, and
  their text becomes Geist. Nothing else on them changes.
- **Contrast.** Text sits on glass over a gradient, so the contrast test checks each theme's text
  and accent against the darkest and the lightest point the glass can have behind it. A colour
  that fails is changed by hand, as today.

## 2. The map, zoomed out

Rings is drawn as the instrument ring. Timeline and Orbit keep their layouts and take only the
new look.

- **Rim.** A band around the ring, cut into one sector per group, in the order and with the fold
  rules Group by has today (Folder, Category, Topic, Links, Time). Each note and file has a place
  on the rim inside its group's sector, ordered by how recently it changed.
- **Titles.** A note's title is written along the rim, reading outward. When the notes are too
  dense for every title, every second or third one is written and the others are drawn as a tick;
  zooming in gives room for more. A note the viewer cannot read is always a tick and never shows a
  title, a path or any text.
- **Spikes.** Outside the rim, each note has a spike. Its length is the number of writes to that
  note in the last 24 hours, capped. A note with no writes has a short stub. A note the viewer
  cannot read has a stub only.
- **Web.** Inside the ring, each link is a fine curved line between the two notes' places on the
  rim. The index sits at the centre with the swarm of the last 24 hours, as today.
- **Group names.** Drawn outside the spikes as "name · count", as today.
- **Colour.** At rest the ring is greys: brighter for a note changed more recently, from the
  theme's ramp with the hue removed at the old end. The accent is spent only on a note written to
  in the last hour, on its spike, on the sector of a group with such a note, and on Needs you.
  The glow sits behind the busiest sector.
- **Controls.** The counter strip runs along the top: the hive's name with the view and grouping,
  then items, written today, links, agents live, last write and needs you. Under it sit the view
  switch, Group by, and the search field with its Filter button, chips and count, working as they
  do today. Hover, selection, search, filter, zoom, pan, labels and the legend keep their
  behaviour. The legend explains rim, spike, web and colour.
- **Access.** The visually hidden list of real buttons stays the way a keyboard and a screen
  reader reach every note.

## 3. The map, zoomed in

- **When.** In Rings, at 180% zoom and above, the screen is in its zoomed-in state. Below that it
  is zoomed out. The Today button jumps to the zoomed-in state, centred on the busiest group; Fit
  returns to zoomed out. Wheel, pinch and the zoom control cross the same line.
- **What changes.** The ring grows and turns so the group under the cursor (or the busiest one,
  from the Today button) faces the middle of the free space. The rail folds to its icon strip.
  Seven glass panels rise from the bottom of the screen. Leaving the state reverses all three. The
  rail's own fold setting is remembered separately and restored on the way out.
- **Panels.** Two rows:
  - **Recent writes:** the newest writes, each with how long ago, the agent or person, and the
    note as "folder / title". A write to a group that is busy now takes the accent.
  - **Agent writes:** the 14-day bars that the side panel's sparkline shows today.
  - **By person:** today's writes per member.
  - **Agents:** each agent the viewer may see and when it was last used; one used in the last
    five minutes is marked live.
  - **Today:** the number of notes written or changed today.
  - **Needs you:** the number waiting in the inbox, and a button to open it.
  - **Freshness:** a grid of groups by day over 28 days, each cell brighter for more writes.
- **Side panel.** Glass, shut by default, opened by selecting a note or by `]`. It shows the
  selected note only: what it is, who wrote it, its folder, topics and links. Today, By person,
  the sparkline and Needs you leave it.
- **Narrow windows.** Under 1,100 px wide the panels are one row that scrolls sideways. Under
  700 px the layout stacks as it does today and the panels sit under the map.
- **Timeline and Orbit.** They have no zoomed-in state. The Today button there switches to Rings
  and zooms in.

This amends one line of the UI concept. "No dashboards of widgets" becomes: the map is the only
thing on the screen when zoomed out, and the panels appear only at the zoomed-in level.

## 4. Data

Write history already exists. Every write to a note stores a row in `note_versions` with its time
and agent, and a version can be read only by someone who can read the note.

- **One migration**, minted with `scripts/new-migration.sh`, adds:
  - an index on `note_versions (written_at)`;
  - `public.map_writes(p_hive uuid)`, for people only, in the manner of `map_graph`. It returns,
    for notes the caller can read and only those: the number of versions written in the last 24
    hours per note; the 50 most recent writes (note id, time, agent id, member id); and the count
    of writes per note per day over 28 days for the Freshness grid.
- **Sharing.** Nothing about who can see what changes. The function decides readability with the
  same internal check `map_graph` uses. A note the caller cannot read contributes nothing: no
  count, no feed row, no cell. A test in `tests/sharing-rules.test.mjs` proves that a colleague's
  unshared note never appears in the result, and that an identity with an `agent_id` claim is
  refused.
- **Files** have no versions. A file's spike is a stub.
- **No new write path, no new MCP tool, no change to `mcp/`.**

## 5. Performance and data budget

- **First paint:** `map_graph` and `map_writes` are called together on the server for the same
  render. The browser makes no extra request.
- **Interactions:** zooming, crossing into and out of the zoomed-in state, turning the ring,
  Group by, filter, search, selecting a note and opening the side panel are client state with 0
  round-trips. None of them changes server data.
- **Refresh:** as today, when the window regains focus, at most once a minute. The feed is as
  fresh as the last refresh. Live streaming is not in this build.
- **Bounded reads:** `map_writes` reads `note_versions` only inside a time window (24 hours and
  28 days) over the new index, and returns at most 50 feed rows and one count per note per day.
- **Frames:** the ring is drawn on the one canvas. Titles are drawn only for the notes that have
  room, and are laid out once when motion settles, as zoom labels are today. On the 5,000-item
  map the web draws at most the 2,000 strongest links at rest and all links of a hovered or
  selected note.
- **Blur:** backdrop blur is a GPU cost that headless Chromium hides
  ([[2026-11-24-gotcha-10-headless-chrome-hides-gpu-shadow-blur-cost]]). The frame check for this
  build runs headed-equivalent, with the GPU on and `deviceScaleFactor: 2`, with the panels up and
  the ring turning.

## 6. Errors and edge cases

- `map_writes` missing or failing (an older database): the map draws with stubs for spikes, the
  feed and Freshness panels say "No write history yet.", and nothing else is affected.
- An empty hive: an empty rim and the existing empty state.
- A browser without backdrop blur: glass falls back to a solid dark fill with the same line.
- Reduced motion: the change between zoom states is a cut, not a glide.

## 7. Testing

- **Database:** the sharing-rule test above, plus counts and the feed order for the caller's own
  notes.
- **Theme:** the contrast test over seven accents on glass; a test that a stored `paper` choice
  resolves to Honey; the generated theme CSS regenerated.
- **Map units:** rim layout (order, sectors, which titles get room), spike length from a write
  count, the zoom-state line at 180%, the ring's turn toward a group.
- **Components:** each panel from fixture data, the "No write history yet." state, the side panel
  showing only the selected note.
- **End to end:** zoomed out, zoomed in and back on `/dev/map`; a note the viewer cannot read
  shows no title anywhere; the GPU frame check.
- **Every page:** the existing page tests pass unchanged, since no layout or behaviour changes.

## 8. Independent units and execution DAG

Three units with no shared state:

1. **Look:** gradient, glass tokens, Geist, the seven accent themes, applied to the shell and
   every page.
2. **Write data:** the migration, `map_writes`, its test, and the loader that calls it.
3. **Ring:** the instrument ring renderer, the zoom state, the panels and the side panel change,
   built against fixture data shaped like `map_writes`.

Units 1 and 2 depend on nothing. Unit 3 depends on the payload shape from this spec (section 4)
and not on unit 2's code, so all three start together. A last short step joins them: the ring
reads the real loader, and the map's colours read the new theme tokens. The critical path is
unit 3 and then the join.

## 9. Records to update

- A new decision note that replaces decision 16: one gradient-and-glass look with accent themes.
- `docs/ui-concept.md`: sections 1 to 3, and the line about dashboards of widgets.
- `docs/ui/themes.json` beside the live `web/src/theme/themes.json`.
