---
type: design
status: active
last-updated: 2026-12-15
tags: [project/hive-mind, ui, design]
---

# Hive Mind — UI Concept

The interface should feel like looking into a living mind: quiet, spacious, almost nothing on
screen until you ask, and then precise. Modern and minimal.

The reference prototypes are in [`ui/`](ui/): `map.dc.html` and `chat.dc.html`. They are exports
from the design canvas and need its runtime to render; read them for structure, tokens and copy.
The live canvas is the "Hive Mind UI Samples" artifact.
[`ui/instrument-ring.mock.html`](ui/instrument-ring.mock.html) is the approved mockup of the
instrument ring and the zoomed-in level, drawn with sample data.

## 1. Design principles

- **One idea per screen.** The map is a map; the chat is a chat. Zoomed out, the map is the only
  thing on screen. Zoomed in, seven small panels rise from the bottom of the map; that is the one
  exception, and nothing else is a dashboard of widgets.
- **Light is information.** Everything rests in grey. Colour, brightness and glow mean that
  something is being written to now; a hollow dot means not shared with you. The only light that
  carries no meaning is the page's own gradient of dark greys.
- **The data carries the colour.** Navigation and panels are grey glass. The theme's accent is
  spent on what was written to in the last hour, on what needs the person and on the one primary
  action; freshness is a fixed grey ramp, never a hue.
- **Humans decide, the system suggests.** Every suggestion arrives as a quiet item in "Needs you",
  never a modal that blocks work.
- **Familiar where it must be.** Chat keeps the three-column shape of Claude and ChatGPT.
- **Show, don't store.** The map is drawn from the database every time; the page holds no state of
  its own.

## 2. Visual language

The look is one look for every page: a fixed page gradient of dark greys, lighter at the top
left, frosted glass for the rail, bars, cards and panels, and the Geist font
([[2026-12-15-decision-17-one-glass-look-with-accent-themes]]). It replaces the flat look of
eight themes ([[2026-11-24-decision-16-eight-hand-tuned-themes-replace-keystone-glass]]), which
replaced the Keystone glass look ([[2026-11-22-decision-13-keystone-glass-look-with-themes]]),
which replaced the navy look the first map was built with. The fixed colours are in
[`ui/base.json`](ui/base.json); a theme changes only its accent.

| Token      | Choice                                                                                                                                                                                                                                                                                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Background | The page gradient (`--page`): two soft lights, one at the top left and one at the bottom right, over a diagonal of dark greys. It is the same in every theme                                                                                                                                                                                                   |
| Map card   | Glass: 5.5% white over the page, a backdrop blur of 22 px with 150% saturation, a 1 px line, 20 px radius. In the full-bleed layout the map canvas runs under the glass (section 3)                                                                                                                                                                            |
| Side panel | The same glass and line as the card                                                                                                                                                                                                                                                                                                                            |
| Left rail  | The same glass and line as the card                                                                                                                                                                                                                                                                                                                            |
| Popovers   | Menus, the filter list and the account popover use `--pop`, a 99% opaque dark fill with no blur, because text behind a 90% fill showed through. A browser without backdrop blur gets solid fills everywhere                                                                                                                                                    |
| Text       | The same in every theme: `text`, a second text grey, `muted` and `quiet`, all from `base.json`                                                                                                                                                                                                                                                                 |
| Accent     | The theme's one accent. Fills that mark "active" or "primary" use it as a single colour; an active nav row is the accent at 10% with the theme's own active text                                                                                                                                                                                               |
| Type       | Geist 400 / 500 / 600, self-hosted, with tabular figures for counts. Counts and labels are Geist in sentence case; there are no uppercase labels. JetBrains Mono is kept only for code-like text (paths, tokens, code)                                                                                                                                         |
| Controls   | 8 px radius (7 px inside the 10 px view-switch track). Hairlines brighten on hover, never thicken: the line moves from 11% to 20% white                                                                                                                                                                                                                        |
| Nav rows   | 24 px icon slot, then the label. Active row: the accent fill plus a 3 px bar of the accent on the rail's outer edge                                                                                                                                                                                                                                            |
| Depth      | Depth is the glass itself and the blur behind it. No drop shadows on controls. Backdrop blur costs the GPU on every frame; section 7 says how that is measured                                                                                                                                                                                                 |
| Motion     | Dots glide between views in a staggered wave; in Timeline and Orbit hubs breathe, the orbit turns and links fire a pulse. The Rings ring does not rotate and its links fire no pulses; the swarm at its centre is still, and is drawn only below 180% zoom. Shared tokens `--dur-fast`, `--dur`, `--dur-slow`, `.rise`; easing `cubic-bezier(0.16, 1, 0.3, 1)` |

### Themes

Appearance is one choice, the theme, kept per browser and changed in an Appearance panel inside the
account popover at the bottom of the left rail. The panel is a single list of seven swatches; each
swatch is the dark page colour split on the diagonal with the theme's accent.

There are seven themes, each tuned by hand. Honey is the default.

- **Honey:** honey and amber; the colour of the hive.
- **Abyss:** a cool teal.
- **Ember:** orange and red.
- **Aurora:** a mint accent and violet hubs.
- **Moonstone:** silver, nearly without hue; its accent is nearly white, so busy reads as
  brightness there rather than as colour.
- **Ultraviolet:** violet and pink.
- **Blueprint:** light blue with yellow hubs.

A theme decides only five things: the accent, the text on it, the glow colour, the hub colour and
the text of an active row. Everything else is the same in every theme and lives in
[`ui/base.json`](ui/base.json): the page gradient, text, glass and line opacities, the blur, the
active fill and the grey ramp. A theme's record is in [`ui/themes.json`](ui/themes.json). The live
copies are `web/src/theme/base.json` and `web/src/theme/themes.json`. The component CSS never names
a theme. There is no light theme and no `data-mode`; a stored choice of the old Paper theme
falls back to Honey.

**The ramp.** Three fixed greys, old, middle and fresh, are mixed into eight steps
(`--fresh-0` to `--fresh-7`, old to fresh), the same in every theme. In Rings a note takes its grey
from this ramp by how recently it changed (section 3). Colour, in the theme's accent, is spent
only on what was written to in the last hour.

**Topic colours.** The eight topic colours are generated: take the hue midway between the theme's
accent and its glow colour (in OKLCH), fan eight hues across 160° around it, and alternate two
lightness levels (0.82 and 0.72) at chroma 0.14, with neighbouring topics placed far apart in the
fan. A theme whose accent has almost no chroma (OKLCH chroma below 0.03; today that is Moonstone)
gets eight near-greys instead, on a lightness ladder from 0.68 to 0.96. The rule is triggered by
the chroma, never by the theme's name. A topic has no fixed colour across themes. These colours
mark groups in Timeline and Orbit. In Rings the notes take their grey from the ramp and the hubs
take the theme's hub colour (see section 3).

**Contrast.** Every theme is checked by a test (section 6), on glass over both the lightest and the
darkest point of the page gradient, and in a menu. A colour that fails is changed by hand in
`themes.json` or `base.json`; nothing adjusts colours automatically.

## 3. The map (home)

One mark per note or file, drawn on a single canvas. A visually hidden list of real buttons carries
keyboard and screen-reader access. The same notes are shown in three views, and Rings opens first.
Rings is the instrument ring; Timeline and Orbit keep their layouts and take only the new look.

| View     | What it shows                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------- |
| Rings    | Opening view. The instrument ring: a rim cut into a sector per group, a web of links inside it |
| Timeline | Agent writes per column on top; every note under the column of the date it was written         |
| Orbit    | The same dots on a slowly rotating sphere, agents on an outer ring                             |

- **Timeline:** 14 columns, the last one the current day, week, month, quarter or year. The scale
  is picked in the browser from the oldest created date among the notes and files it lays out:
  days when everything was written within the last 14 days, else the first of week (Monday to
  Sunday, UTC), month, quarter and year in which the oldest fits; anything older than 14 years
  sits in the first column. Labels: days as dates ending in "Today"; weeks by the Monday they
  start on and "This week"; months by short name with the year on January and on the first
  column, and "This month"; quarters as "Q4 2026"; years as "2026". A hub sits under its topic's
  newest created date. A payload without a created date uses the last change. Rings freshness
  and the "today" counts still go by last change.

- **Rings:** the instrument ring. A band, the rim, is cut into one sector per group, in Group by's
  order and with its fold rules. Every note and file has a slot in its group's sector, the newest
  note first and the files last; a very large hive cuts the band into up to six lanes. A note's
  title is written along the rim, reading outward, where there is room; where there is not, every
  second or third title is written and the rest are ticks, and zooming in gives room for more.
  With lanes, notes are ticks only, and a hovered, selected or searched note gets a small
  horizontal label beside the rim. A note the viewer cannot read is always a tick: never a title,
  a path or any text.

  A spike stands outside the rim for each note. Its length is the number of writes to that note in
  the last 24 hours, on a square-root scale that is full at 12 writes; with no writes it is a short
  stub. Inside the rim is the web: each link is a fine curve between two notes' slots, at most
  2,000 at rest, and the links of a hovered or selected note are drawn bright. Hubs are small dots
  on the band's inner edge, one per group. Agents sit on a small circle round the index, the
  hexagon at the centre. The ring does not rotate; the camera frames the busy group.

  A fine accent follows the outside of each group even when the write history is empty. It
  stays separate from the spikes. A fresh write attributed to the viewer’s agent sends a trail
  to the readable note. Two short waves spread from that slot along the edge and fade. On the
  zoomed wheel only visible slots animate. Reduced motion keeps the edge still.

  On the wheel, **Read note** opens text and **Open file** opens the Gallery preview in place.
  Files without a preview offer **Download**. Escape closes the content and preserves the slot.

  At rest every note is grey, from the ramp, by how
  recently it changed. The accent marks a note written to in the last hour, its spike, its group's
  sector and name, and Needs you. A note the viewer cannot read never takes the accent and has no
  spike beyond the stub. A soft glow sits behind the busiest sector. No link pulses are drawn in
  Rings. A refresh or a change of Group by applies at once; switching into Rings from Timeline or
  Orbit still glides, as plain dots, and the ring appears when they land.

- **Quiet at rest:** Rings draws no hub labels. Group names are drawn just outside each sector's
  spikes, as "name · count". A note's own links show when it is hot (hovered), focused or
  selected.
- **Group by:** a menu in the top bar that appears only in Rings. The button reads "Group by
  Folder" (or Category, Topic, Links, Time) and opens a menu of five radio rows in the order
  Folder, Category, Topic, Links, Time, the current one ticked. Folder
  groups by folder (the largest first, up to twelve groups, the rest folded into "Other"). Category
  draws one ring per kind of topic, in the fixed kind order (customers, partners, projects,
  vendors, products, solutions, people, subjects), and a note sits under the kind of its strongest
  topic; notes with no topic go last in "No topic", and nothing folds. Topic draws one ring per
  topic, the largest first, up to twelve groups, the rest folded into "Other topics" (or "More
  topics" when a topic already has that name; "No topic" is always the last ring, is never folded
  and takes one of the twelve places), and a name that two kinds share carries its kind in
  brackets, as "Atlas (Projects)". Under Topic a second menu, "Kind", sits beside Group by and
  lists the kinds the hive has topics of, each with its note count, then "All kinds". It opens on
  the first kind (customers when there are any). With a kind chosen only the notes that hold a
  topic of that kind are drawn, each under its strongest topic of that kind, and the fold is
  named for the kind ("Other customers"); there is no "No topic" ring. "All kinds" is the mixed
  view described above. Choosing a kind is client state, no request. Links
  groups items that link to each other into clusters, named after their best-linked note, with
  "Hub notes", "Small clusters", "Linked to hubs" (notes whose only links go to hub notes) and
  "Unlinked" for the rest. Time groups by month, with "Last 2 weeks" first when anything changed
  in that time. Changing it redraws the ring at once, keeps the selected item selected, clears
  a chosen group filter, since the groups are new, and closes the menu. Escape or a press outside
  also closes it and returns focus to the button. It is client
  state only and sends no request. The side panel of a selected note shows its topics under a
  **Topics** row, each with its kind; the row that shows the folder is labelled **Folder**. A
  note the viewer cannot read, and a file, show no Topics row.
- **Timeline and Orbit** keep the per-topic colours (at most eight topics, the rest folded into
  "Other"), and the filter list calls its first column "Topics".
- **Zoom and pan:** wheel or pinch toward the cursor, drag to pan, double-click to zoom in, a
  zoom control (+, −, Fit), and keys. Orbit turns by dragging. Labels are chosen once motion
  settles; zoom-driven labels are capped at 60 and never overlap (rule labels are not capped). In
  Rings the line between the two levels is a settled zoom of 180% (see "The zoomed-in level"). A
  click on a note while zoomed out frames it, in Rings, at no more than 160%, so a click never opens the
  zoomed-in level; a pick while zoomed in only pans.
- **Hover peek:** a small card with the kind, the title and Topic (the group), By (the owner),
  Written, Changed and Links; for an item not shared with the viewer, only the Topic and "Not
  shared with you". In Timeline and Orbit links fire a pulse along their length, and in Rings
  they are drawn bright. The index's card says "Groups"
  with a count.
- **Top bar:** one row at the top of the card holds the view switch, Group by (Rings only), the
  search field with a Filter button at its end, the chips, one count and the Today button. The
  search field says "Search notes and files"; `/` focuses it.
- **Counter strip:** a row of counters runs along the top of the map, above the bar: the view and,
  in Rings, the grouping ("Rings · by folder"), then Items, Written today, Links, Agents live
  ("2 of 3"), Last write ("12m ago", "Now" or "None yet") and, only when something waits for the
  person, Needs you. It shows numbers the page already has and asks for nothing. It does not show
  the hive's name, which is at the top of the rail.
- **Filter:** the Filter button opens one list under the search field, with three columns side by
  side: the groups, Kind and People. The groups' column is named "Folders", "Clusters" or
  "Months" to follow the grouping in Rings, and "Topics" in Timeline and Orbit; in Kind the row for
  hubs reads "Groups" in Rings and "Topics" elsewhere. Each row is a checkbox with a name and a
  count. Pointing at or focusing a row previews it on the map without choosing it. Escape, a
  press outside, tabbing out or focusing the search field closes the list. It also closes when
  the card is resized (a window resize, or the side panel opening), because it was placed for the
  card's width when it opened. Only one popover on the map is open at a time: opening the Filter
  list closes the Group by menu or the Legend, and the reverse. Each column scrolls by itself when
  it is longer than the list (at most 60% of the map's height); on a card too narrow for three
  columns they stack and the list scrolls as one. Choosing as many rows as you like works by one
  rule: any within a list, all across lists, so two folders show both, and adding a person narrows
  that to the person's items in those folders. The button shows a badge with the number of
  choices, and a screen reader hears "Filter, N chosen".
- **Chips and count:** each choice and the search text shows as a chip with a remove button; when
  the chips do not fit, the first ones show and a "+N" chip counts the rest. One count at the right
  of the bar reads "301 items" (or "1 item") when nothing is filtered, "96 of 301 shown" when a
  filter or search text is on, and "5,000 most recent items" when the map was cut to its newest
  5,000 (then "96 of 5,000 shown" when filtered). The number of links is not shown. Clear all
  follows the count while anything is filtered. Choosing a filter clears the selection, and
  choosing another grouping clears the group choice. Each bar of the By person panel is a
  button that adds the same person to the filter.
- **Bottom right corner:** the zoom control, then Labels ("Aa") and the Legend ("?"). Labels
  toggles the labels. The Legend opens upward and lists the shapes and, in Rings only, four more
  lines: "Rim: notes by group, brighter when changed more recently", "Spike: writes in the last 24
  hours", "Web: links between notes" and "Colour: being written to now".
- **Shapes:** circle = note, diamond = file, ringed circle = hub, hollow = a colleague's item that
  is not shared with you, hexagon = the hive index. In Rings a hub is a small dot on the band's
  inner edge and the agents are dots on a small circle round the index. Nothing on the map shows
  whether an agent is live, wrote today or is idle; the agents card in the left rail and the
  Agents panel show who is connected.
- **Core:** a swarm at the centre showing the last 24 hours of writes, round the index.
- **Isolate, don't hide:** choosing a group, a kind or a person dims everything else.
- **Click a dot:** it lights up with its connections; the side panel shows what it is, who wrote
  it and what it connects to. For a note that is not shared with the viewer it shows the folder and a line saying that its
  owner has not shared it, so the viewer sees where it sits but not what it says.
- **Search:** matching dots stay lit and get labels when there are few enough.

Layout: a glass left rail (mark and the hive's name, five destinations with icons, agents summary,
account button) and the map on a glass card, with the counter strip and the top bar along its top.
In windows of at least 1100 x 560 px the canvas runs under the rail, the strip, the bar, the side
panel and the panels, and the camera fits the map into the free area between them. In smaller
windows the map stays in a card and the panels sit below it: in one row that scrolls sideways under
1100 px, stacked under 700 px. On a card under about 1100 px wide the bar is two rows: the view
switch, Group by and Today on the first, the search field, chips and count on the second; the
search field is never narrower than 220 px. The side panel is hidden until it is asked for, and
the map card takes the width. A selected note or `]` asks for it. It is a glass panel that shows
only the selected note: what it is, who wrote it, its folder, topics and links. With nothing
selected it says "Select a note to see its details." Today, the day's sparkline, By person and
Needs you are not in it; they are panels of the zoomed-in level.

**The zoomed-in level.** At a settled zoom of 180% or more, in Rings only, the map is zoomed in.
The left rail folds, held shut by the map, and seven glass panels rise from the bottom. Each is
drawn from what the page already loaded, and each is out of sight, inert and out of the
accessibility tree while zoomed out.

- **Recent writes:** the six newest writes (the database returns the 50 newest). Each row says how
  long ago, who wrote it and which note; a row selects that note. The agent id of a write is given only on the viewer's own notes.
- **Agent writes** (14 days): a histogram of agent writes, one bar a day, from "14 days ago" to
  "today".
- **By person** (today): one bar per person with the count. A bar is a button that adds the person
  to the filter; pointing at it previews that person's notes on the map.
- **Agents** ("2 of 3 live"): each of the viewer's agents with how long since it was last used.
- **Today:** the number of notes written or changed today, counted up the first time the panels
  show, or "Nothing written today."
- **Needs you:** the number waiting in the inbox, with "Open inbox" when there is any, else
  "Nothing needs you."
- **Freshness** (groups by day, 28 days): a grid with a row per group and a column per day, each
  cell brighter the more writes; a cell of today is in the accent.

With no write history (an older database, or the call failed) Recent writes and Freshness say "No
write history yet." and the spikes are stubs. Under 1100 px the panels run in one sideways row
under the map, and under 700 px they stack. The write history is read with the map, in the same
server render (section 7); zooming, the panels, Group by, filter, search and selecting send no
request, and the feed is as fresh as the last refresh (window focus, at most once a minute). When
the panels close with focus inside them, focus moves to the Today button, or to the map when that
button is not shown.

**The Today button** is the last control in the top bar. It shows today's number of writes, and a
small accent mark when anything needs the person. Its name reads "Today, 82 notes written or
changed", with ", 5 need you" added when that applies. It frames the busiest group at no less than
180% and no more than about 240%, where the panels come up; pressed again it fits the map. In Timeline or Orbit it switches to
Rings first. The busiest group is one rule everywhere: the group with the most notes written to in
the last hour, then the most writes in 24 hours, then the group of the newest note.

**Folding.** The left rail folds to a 60 px strip of icons, on every page that has a rail. It has
a fold button ("Fold navigation" or "Unfold navigation") and the key `[`. While the map is zoomed
in the rail is held shut by the map: that is never written to the fold cookie, and it is given
back when the person zooms out. Pressing a rail button or `[` while it is held opens it. The map's
side panel does not fold to a strip: it is shut by default and is either shown or gone. A selected
note and `]` open it; `]` and a "Close details" button at the panel's top right close it, and
closing keeps the selection. When the panel closes with focus inside it, focus moves to the Today
button, or to the map when that button is not shown. The keys are ignored while typing, inside a
popover or dialog, with a modifier held, and on key repeat. The state is kept in one cookie,
`hive-fold`, as `<rail>.<panel>` with each part `open` or `shut`, and the server draws it on the
page, so a reload does not flash. A missing cookie, or a panel part that is missing or unknown,
gives a shut panel; a cookie that says `open` keeps it open. Below 700 px the layout stacks, the
panel sits under the map, the Today button is not shown and nothing folds. Folding the rail keeps
the map's view, so a zoomed-in map stays zoomed in. The rail's active bar marks the current page
(each page renders its own rail, so the bar does not slide between pages), the agents card
collapses, and an account popover holds Appearance, Settings and Sign out; the member's name, role
and hive load in the root layout.

**The hive switcher.** The hive's name beside the mark at the top of the rail is a button. It
opens a popover, in the way the account button does, with:

- the person's hives, each with their role there and a tick on the current one. Choosing
  another switches to it and reloads the page the person is on. A hive that is marked for
  deletion reads "being deleted" beside its name;
- **New hive**, which opens a small form in the same popover with two fields, "Hive name" and
  "Your name in this hive" (filled in with the person's current display name), then **Create**
  and **Cancel**. After Create the new hive opens on the map. A refusal shows one line under
  the form: the name rules (1 to 60 characters each), "You already own 5 hives.", or the usual
  failure line.

A person in one hive still gets the button and New hive. Escape closes the popover and returns
focus to the button. The list is drawn from what the page already loaded, so opening it costs
no round-trip. It reuses the rail's tokens and the account popover's classes; the account
popover keeps showing the current hive and role. There is no rename or leave yet; deleting a
hive is in Settings (section 4).

**No hive yet.** A signed-in person who is in no hive sees the home page's empty state with the
same New hive form, so a first hive can be started without an invitation.

**A hive that is being deleted.** Every screen of a hive marked for deletion shows one banner
above the page: "This hive will be deleted on (date). Nothing new can be saved." The date is in
the person's locale. An owner also gets **Cancel deletion** in the banner; it asks once in
place, then the page reloads and the banner is gone. Other members see the banner without the
button. The banner is placed once, in the root layout, and its date comes with what every page
already loads, so it costs no round-trip. It is a status line (`role="status"`), not a modal:
reading goes on as before. A write that is tried anyway fails with the screen's usual failure
line, and the banner says why. Cancelling works until the scheduled erase has started on the
hive; after that the database refuses it. It uses no new colour or token. When the hive is erased, a
person who had it chosen lands in their oldest remaining hive, or on the no-hive page.

Known follow-ups: make the rail persistent across pages so the bar slides.

Rejected and not to be reopened: the entity-level "neural map", the per-topic cluster options and
the plain force graph ([[2026-11-20-decision-07-brain-dashboard-is-the-map]]).

## 4. Other pages

- **Inbox** — what waits for the person's own answer, in two columns: a list on the left and the
  one selected item with its decision on the right. Built so far: proposed links to answer
  (accept or decline) and held notes (release, or open in the vault), with the number waiting
  on the rail and beside the title. Nobody else can answer these: the line under the title says
  "Only you can answer these."

  The list is one listbox in two groups, **Links to decide** and **Held notes**, each with its
  count; when more than 100 wait, a line says "Showing the newest 100 of N." A row only says
  what it is. A link row reads "Link <your note> with <colleague>'s “<title>”", or "with a note
  of <colleague>'s you can't see yet", over one small line: who proposed it, why (Same client or
  project; One note refers to the other; Shared topic; Similar text) and the date, plus a mark
  "<name> accepted" when the colleague has already said yes. A held row shows the title or
  path, the agent, the date and the path. No row carries a button. ↑/↓ move the selection
  across both groups, Home and End go to the ends, Enter or a click opens a row.

  The detail shows the selected item and the one decision. For a link it shows two boxes side
  by side, **Your note** (title, path, its opening lines, **Open in vault**) and "<name>'s
  note". Of the colleague's note only the owner's name, the topic and, when the person may
  already read it, the title are shown; otherwise the box reads "Not shared with you" and "You
  will see it once you both accept." Its text, path and id never reach the page. Under the
  boxes one line says what accepting does ("Accepting lets <name> read this note and lets you
  read theirs. ..."), then the one decision: **Accept link** (the only yellow button) and
  **Decline**. Decline asks in place: "Decline this link? It cannot be proposed again." with
  **Decline** and **Keep**; the second Decline counts only half a second after the question
  appears, and Escape keeps. A held note shows its title, path, "Held from <agent> · <date>",
  its opening lines, "A held note is visible only to you until you release it.", **Release**
  (yellow) and **Open in vault**. After an answer the status line says "Link accepted.", "Link
  declined." or "Note released.", the row collapses, and the next item in its group (else the
  other group) is selected; a refused answer keeps the item and says "That didn't work. Try
  again." With nothing left the detail says "All done."; with nothing at all the page shows
  "Nothing needs you." and **Open the vault**.

  **Opening lines** are the person's own note's first lines (front matter and headings
  dropped, at most 280 characters), plain text, shown only for the person's own note or a held
  note, never for the colleague's. Selecting an item asks for them once, with one `noteOpening`
  call per note id; they are cached, so selecting it again, moving back with ↑/↓ and folding
  cost nothing. While they load the box keeps its height; if they cannot be read it shows
  nothing. Selection, ↑/↓, the decline question and the fold are client state with no request;
  only an answer writes and then refreshes the page.

  When the card is under 1,000 px wide it folds: the list alone, or the detail alone once a row
  is opened, with **← Inbox** at the top of the detail. Escape (when no decline question is
  open) goes back, and the row that was open takes the focus again.

- **Entities** — synthesis at the top with every fact citing its source on hover; contradictions
  pinned; linked notes and files below.
- **Vault** — folder tree, note list, note preview. One bar runs along the top of the card:
  the workspace tabs and **Shared with me**, a filter field ("Filter by title or path"), and, at
  the right end, **Add notes**. Its menu lists **Import a folder** with "Markdown notes from your
  computer. Each arrives private."; on one of the person's own workspaces it also lists
  **Connect wiki links** and **Attach topics**, each with one line under its name. **Shared with
  me** has no **Add notes**. Choosing an item opens that panel as a dialog over the dimmed card,
  not a new page; focus stays inside it and returns to **Add notes** when it closes. The left
  column has a switch, **Browse
  notes by**, with **Folders** and **Topics**. A folder with no notes, and none below it, is
  not listed, unless it or a folder below it has a sharing rule. A folder with a rule shows a
  dot whose hover text and screen-reader text read "Folder sharing: Everyone". When notes are
  held, the row for them reads "Held, waiting for you", in the accent colour, with its count.
  Topics lists **All notes**, then each kind that
  has notes in the open tab, in the fixed kind order, with the number of notes under it; a kind
  opens to its topics, each with its own count, and a last row **No topic** appears when some
  notes have none. Choosing a topic, **No topic** or **All notes** filters the
  note list; switching back to Folders shows the folder tree with all notes again. A hive with
  no topics shows "This hive has no topics yet. Its owner finds them in Settings, under
  Topics." Choosing a grouping sends no request. Each row of the note list has the title on the
  first line, and under it the short date, the Held, Agent and "Opened by a link" tags and the
  note's first two topics by name, with "+N" when there are more. On one's own notes a mark at
  the right end of the title shows the sharing: a filled dot for the whole hive, a half dot for
  some people, nothing for a private note; its hover text and screen-reader text give the full
  words. For a chosen folder of one's own workspace, the list's title has the folder's sharing
  control under it. Its button reads "Folder sharing: Everyone", or "Folder sharing: none" when
  the folder has no rule; the option in its panel that removes the rule reads "None (each note
  decides)".

  With no note open, the pane sums up the workspace: its name, four counts (notes, folders,
  topics, changed today) and, when notes are held, a box with "N notes are held. Your agents
  wrote them; nobody else sees them until you release them." and **Review**, which chooses
  "Held, waiting for you" in the left column. Under it, **Recently changed** lists the six notes
  changed last, each opening that note. On **Shared with me** it shows "N notes from M
  colleagues" and **Newest**, the five newest. The opened note shows its title once: a first
  line of the text that is a heading equal to the title is not repeated. Under the title comes
  one small line with the path, when it changed and who wrote it ("written by you", "written by
  your agent", "shared by" a name, or "opened by a link"), then one row of actions: the sharing
  control, the note's **Topics** as chips with the topic's name and kind, **+ Topic** and a
  **⋯** menu. On one's own note each chip ends in a **×** button, named
  "Remove <topic>" for assistive tech, which acts at once with no
  question. **+ Topic** opens a picker with a field, "Find a topic", and the hive's other
  topics grouped by kind; choosing one adds it at once. It appears only while the note has
  fewer than five topics and the hive has a topic left to add. If the app's server step refuses
  an add because the note is already full, the page says "A note
  has at most five topics. Remove one first."; any other refusal says "That didn't work. Try
  again." When nothing matches the field, the picker says "No topic matches." A note with no
  topics shows no chips. A colleague's note shows its chips without the × or **+ Topic**.
  The **⋯** menu holds **Copy link**, which says "Link copied.", and, on one's own note,
  **Delete note…**. Visibility shown inline and changed in place;
  quarantine is a folder with a release action. **Delete note…** asks in place of the action
  row: "Delete this note? It is gone for good, with its history and its links. Files attached
  to it stay in the gallery." with **Delete** and **Keep**; the second Delete counts only half
  a second after the question appears, as with the inbox's Decline. Afterwards the note closes (the
  address loses it, the tab stays) and a status line says "Note deleted." A colleague's note has no Delete. A note with
  accepted links shows **Linked with** under the action row: for each link the other note's
  title (which opens it in the vault), its owner, and **Unlink**. A note with no accepted
  links shows no such heading. When the card is under 1,000 px wide, the folder column is not
  shown; the list's title becomes a button, "Choose folder or topic", that opens the Folders
  and Topics list over the note list, and choosing a folder, topic or **Held, waiting for you**
  closes it.
  Unlink asks in place, as Delete does: "Unlink these notes? You and (owner) will no longer
  read each other's note through this link. The two notes cannot be linked again." with
  **Unlink** and **Keep**. For two notes of your own it asks "Unlink these two notes of
  yours?", and those two can be linked again later. Afterwards the page refreshes; if the open
  note was a colleague's that you could read only through that link, it is gone and the vault
  shows its "not found" state.
  **Import a folder** opens a panel, in the dialog above, for a
  folder of markdown notes. It goes through five steps:
  1. **Pick.** The browser's folder picker; the files are read in the browser.
  2. **Summary**, before anything is saved: notes found, other files skipped, notes skipped
     for being over 1 MB. Frontmatter that cannot be read is kept as text and reported in the result. More than
     2,000 notes stops here: the panel says so and asks for a subfolder.
  3. **Destination.** "New workspace", with a name field filled in with the folder's name, or
     one of the person's workspaces in this hive. A refusal shows one line: the name rule (1
     to 60 characters), a name already in use, or 20 workspaces already.
  4. **Progress**, as "120 of 480 notes", with **Stop**. Stop ends after the batch in flight;
     what was saved stays.
  5. **Result.** Five counts (created, updated, unchanged, skipped, failed) with the paths of
     anything skipped or failed. The vault refreshes once, and the new workspace's tab can be
     opened from the panel.

  Every imported note arrives private; the panel has no sharing choice. Images, PDFs and other
  files are not imported. Controls are labelled, progress is announced politely, focus moves
  to the result's heading, and Escape closes the panel when no import is running. The panel
  is client state until Import is pressed, then one request per batch, one after another. It
  uses no new colour or token.

  For one of the person's own workspaces the vault has **Connect wiki links**, which turns the `[[wiki links]]` between that person's notes in the workspace into links.

  **Attach topics** puts each of the person's notes in that workspace under the
  hive's topics it belongs to (by folder, tag, title, then text; at most five), and shows three
  counts: attached, already attached, notes with no topic. A folder import runs it by itself as
  its last stage. In a hive with no topics it says where topics come from.

- **Gallery** — the files you may read, grouped by agent session (default) or as a flat grid;
  folders of your own on the left, a panel with the file's facts on the right, and filter chips
  for type, date, session, agent and owner. A full-window viewer opens images, PDFs (pdf.js, in
  the browser), text, Markdown and CSV; PPTX and XLSX download only. Files are uploaded from the
  browser, moved between folders by drag, and re-homed to another note from the panel. Sharing
  always follows the home note.
- **Chat** — conversations on the left, the thread in the centre panel with source chips under
  each answer, agent activity and artifacts on the right. The line under the composer always says
  which workspace is written to and whose subscription is paying.
- **Settings** — the hive's name with "· Settings", then tabs: **Agents**, **Workspaces**,
  **Topics**, **People** and **Hive**, each with a count beside its name (active agents,
  workspaces, topics, members plus open invitations; Hive has none). One panel shows at a time.
  The owner sees all five. A member has no **Topics** and no **Hive** tab (no topic list, no
  Find topics, no hive deletion), and no **Invite someone** or invitations; `?tab=topics` or
  `?tab=hive` opens **Agents** for a member, as does any unknown value. The tab is kept in the
  address as `?tab=` by replacing the address in place, never by navigating, so Back keeps
  its meaning. Choosing a tab sends no request: every panel is rendered at first paint and
  stays mounted, hidden, while another shows, so a running Find topics or a half-typed form
  survives a switch. The tabs follow the tabs pattern: ←/→ wrap round, Home and End go to the
  ends. Each tab has at most one yellow button. Settings sends nothing when a tab, a search, a
  chip or a menu is opened; only a write does, followed by a refresh.

  A dialog (a panel over the dimmed page, as in the Vault: focus stays in it, Escape closes it
  unless something is running, and focus returns to the button that opened it) is used for
  **Connect an agent**, **Find topics in my notes**, **Invite someone** and **Delete this
  hive**. The content behind an open dialog is inert, so it takes no focus and no press. A
  row's **⋯** menu (named "Actions for <name>") holds what can be done to that row; choosing an
  item closes the menu, then opens the question or dialog, so nothing is done in one press that
  cannot be undone. There is no danger colour: the danger items and the Hive's box are marked
  by emphasis in the ordinary text colour, not red.

  **Agents.** The heading row has **Connect an agent**. Each active agent is a row with its name,
  one grey line (provider, trust tier, workspace, last used) and a ⋯ menu with **Revoke…**,
  which asks in place ("Revoke <name>?", **Revoke** / **Keep**; the second Revoke counts only
  half a second after the question appears). Agents that were revoked or have expired are
  folded away under "N revoked or expired agents", closed by default. The connect dialog
  asks for a name and a workspace; the token comes back once, shown in its own dialog
  with the `.env` line and the MCP command. From Create until Done the whole page is inert,
  leaving asks first, Back stays on the page, and the token lives in the screen's state only
  and is written nowhere. Revoke still works while the hive is being deleted, so a leaked
  token can be cut off. Revoke on an agent that is already revoked shows the usual failure
  line (a known gap).

  **Workspaces** lists the person's own workspaces, each with its notes and a ⋯ menu with
  **Delete workspace…**, which asks in place ("Delete DRA and its 25 notes?", **Delete** /
  **Keep**, "This cannot be undone.") and then erases the workspace with its folders, notes and
  links for good; nothing on the person's computer is touched. The database refuses the
  person's only workspace, one with an agent still in use and one that still holds files, and
  the row says what to do first. The only workspace shows "Your only workspace" instead of a
  menu, and no workspace has a menu while the hive is being deleted.

  **Topics** (owner only) holds the hive's customers, partners, projects, vendors, products,
  solutions, people and subjects, in eight kinds. A search field, "Find a topic", and one
  chip per kind that has topics (with **All**), each with its count, filter a grid of topics;
  both are client state over the topics already loaded. A cell shows the topic's name, its
  kind when no kind chip is chosen, and how many notes sit under it. Its ⋯ menu holds **Delete
  topic…**, asked in place (**Delete** / **Keep**; the notes stay). **Find topics in my
  notes** opens a dialog: it reads the owner's own notes, never their text, and lists the
  topics they name that the hive does not have yet, under a heading for each kind, ticked
  except subjects, which start unticked; **Save topics** adds the ticked ones. With no topics
  the tab says so and says where they come from. While the hive is being deleted there is no
  Find topics and no topic ⋯.

  **People** is one list: every member with a **You** mark where it is the person and the role
  (Owner or Member), then each open invitation with its name, an **Invited** mark, one grey
  line (email, invited and expiry dates) and a ⋯ menu with **Send again** and **Revoke
  invitation**, each one step. The owner's **Invite someone** button opens a dialog with
  **Email**, then **Display name**. Nobody is added at once: the server emails the address an
  invitation, and the person joins on the `/join` page by pressing **Join**. A notice says the
  invitation was sent, or that it was saved but the email could not be sent. A member sees the
  members only.

  **Hive** (owner only) is **Delete this hive**: how many members, notes and files the hive
  holds, and one button, **Delete hive…**, which opens a dialog with a field for the hive's
  name; the dialog's **Delete hive** is enabled only when the typed name matches exactly.
  Nothing is erased at once: the hive is marked, the page reloads, and for 7 days everyone can
  read and nobody can save. While the hive is marked, the tab shows the date it will be erased
  and **Cancel deletion** in place of the button. In a hive that is being deleted everything
  else in Settings that saves is refused, except Revoke on an agent.

## 5. Overlays and states

| Overlay or state         | Behaviour                                                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Command palette          | Not built. Searches notes, entities, files and actions                                                          |
| Share dialog             | Private, group or named members; shows what will change                                                         |
| Handshake                | Not built. Names the entity only; share or decline; a decline is final                                          |
| Contradiction resolver   | Not built. Two facts side by side with owners and dates                                                         |
| Token dialog             | Name, workspace, trust tier, expiry; token shown once                                                           |
| First run                | Not built. Empty map with the onboarding steps and a connect action                                             |
| No hive yet              | The home page's empty state with the New hive form                                                              |
| Hive switcher            | Popover from the hive's name: hives, role, tick, New hive                                                       |
| Hive being deleted       | Banner on every screen with the date; an owner can cancel                                                       |
| Import a folder          | Panel in the vault: pick, summary, destination, progress                                                        |
| Token revoked or expired | Settings lists revoked and expired agents under the Agents tab; there is no inbox item and no regenerate action |
| Write rejected           | Not built. Inbox item with the attempted path and the reason                                                    |
| Synthesis failed         | Not built. Entity page shows the last good version with a retry                                                 |
| Offline                  | Not built. Map freezes with a reconnect notice                                                                  |

## 6. Accessibility

- Colour meaning is doubled by shape or text.
- Real buttons and labels everywhere; visible keyboard focus.
- Reduced-motion setting stops everything that moves on its own: the view and grouping glide and
  waves, hub breathing, the orbit turn, firing pulses, the count-up, the panels' rise and ambient
  frames. Nothing moves under it; the map is drawn still.
- Contrast, in every theme (7), asserted by `web/src/theme/contrast.test.ts`, on glass over the
  lightest and the darkest point of the page gradient and in a menu: text at least 4.5:1, also on
  a selection, an active row and a filled control (muted text on an active row too); the accent
  as text and the text on the accent at least 4.5:1; quiet labels, the hub colour and the eight
  topic colours at least 3:1; the three freshest grey steps at least 3:1 (older steps are fainter
  on purpose), with the ramp only getting brighter.
- Focus ring: 2 px of the accent with a 2 px offset on every interactive element.
- Focus never falls to the page: when the panels or the side panel close with focus inside them,
  it moves to the Today button, or to the map when that button is not shown. The panels are inert
  while zoomed out.

## 7. Performance budget for the map

The map is **one canvas**, not a DOM node per dot (DOM dots ran at 20 to 30 fps on a real
1,605-note vault). Static layers are cached and redrawn crisp once the camera settles; frames are
drawn on demand; ambient motion (hub breathing, orbit turn) is throttled to about
12 fps and pauses when the map is off-screen or the tab hidden. The instrument ring batches its
ticks and spikes into paths cached per scene, writes titles only where there is room and only on
screen, and draws at most 2,000 links at rest. A browser check (`e2e/map-perf.spec.ts`)
keeps the 95th-percentile frame of a one-second wheel zoom on 5,000 items under 34 ms, and the same
limit holds for the glide after switching Rings to Timeline (a refresh or a regroup in
Rings applies at once, with no glide); no glide may have a frame of a second or more. The instrument ring draws no halos. Halos under the freshest dots, and hub halos, appear only in
the plain dot drawing Rings uses while the dots bloom in at first load or glide in from another
view; Timeline and Orbit draw no halos (their hubs keep a breathing glow). Halos are skipped when
more than 400 notes are at the two freshest levels, because stamping a halo per fresh note on every
frame while all the dots move broke the 34 ms limit at 5,000 items. The glass costs
the GPU a backdrop blur on every frame, and a headless browser without a GPU hides that cost, so
`e2e/zoom-map-perf.spec.ts` measures the zoomed map with the GPU on at a device scale factor of 2
(the perf project runs on one worker). In development, `/dev/map?items=N`
builds a map of N items to test this.

Three views of one graph, and the groupings of Rings, must be **one load and zero further
round-trips**: fetch the nodes and links once, compute every layout and grouping in the browser,
and switch views and groupings in client state only. The write history comes with that load:
`map_graph` and `map_writes` are called together in the one server render. Zooming, the panels,
Group by, filter, search and selecting cost no request. The fetch must be bounded: select only the
columns the map draws, over indexed columns, never note bodies; `map_writes` reads
`note_versions` over the last 28 days through an index and returns at most 50 feed rows.

Changing the theme is also **zero round-trips**: it changes CSS variables
on the root and nothing else. The choice is remembered per person; where it is stored is not
decided yet.
