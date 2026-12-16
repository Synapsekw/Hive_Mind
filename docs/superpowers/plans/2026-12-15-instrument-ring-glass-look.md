# Instrument Ring and Glass Look Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every page a dark grey gradient with frosted glass surfaces and the Geist font, and
redraw the map's Rings view as an instrument ring that turns into a console with seven panels
when zoomed in, fed by real write counts.

**Architecture:** Three tracks, each its own `task/<name>` worktree. **Look** moves the fixed
colours out of the themes into one base record, makes the card and line tokens translucent and
adds backdrop blur. **Write data** adds one SQL function, `map_writes`, over the existing
`note_versions` history, and loads it beside `map_graph`. **Ring** adds a rim layout, a
self-contained instrument renderer, camera insets so the canvas can run under the glass, a zoom
state at 180%, and the panels. A short join step wires the real data in and updates the records.

**Tech Stack:** Next.js 16, React 19, TypeScript 5.9, CSS Modules, Canvas 2D, Vitest 5,
Playwright 1.65, Postgres (Supabase) with PGlite for tests, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-15-instrument-ring-glass-look-design.md` (approved
2026-12-15). **Mockup:** `docs/ui/instrument-ring.mock.html` (open it in a browser; it is a
picture of the target, not code to copy).

## Global Constraints

- Sharing is decided in the database. `map_writes` returns nothing about a note the caller
  cannot read: no count, no feed row, no day. No permission logic in `web/` or `mcp/`.
- No new write path, no new MCP tool, no change under `mcp/`.
- Schema changes only through `scripts/new-migration.sh <slug>`. Never edit a shipped migration.
- A note the viewer cannot read never shows a title, a path or any text on the map.
- Zooming, crossing the zoom line, Group by, filter, search, selecting a note and opening the
  side panel cost 0 server round-trips.
- Themes: seven, in this order: honey (default), abyss, ember, aurora, moonstone, ultraviolet,
  blueprint. A stored `paper` resolves to honey.
- Font: Geist, self-hosted `woff2` with its licence beside it. No request to a font service.
- The zoom line is `k >= 1.8`, in Rings only.
- No colour literal outside `web/src/theme/` and `web/src/app/globals.css` (the `no-literals`
  tests enforce this). The canvas reads colours from tokens.
- Words shown to people are plain sentences; where the spec gives the words, use them verbatim.
- Every page other than the map keeps its layout, words and behaviour.
- Gates before any merge: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, plus the
  Playwright specs each task names.
- Commit identity `Danijel Jovanovic <info@synapse-solutions.ai>`; headers lower case, at most
  100 characters; stage by explicit path; every commit ends with
  `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Refinements of the spec (from reading the code)

1. **Token names stay.** The stylesheets read `--bg`, `--surface`, `--glass`, `--glass2`,
   `--line`, `--line-hi`, `--fill`, `--edge-card`, `--lift` about 600 times. They keep their names
   and change their values (translucent fills, light lines), so most rules need no edit. There is
   no `--card` token; the card is `--glass`.
2. **Fixed colours live in a new `web/src/theme/base.json`**, emitted once on `:root`. A theme
   block carries only its accent tokens.
3. **The freshness ramp leaves the theme.** The spec says the ring is grey at rest, so
   `--fresh-0..7` become fixed greys from `base.json`. A theme no longer has `ramp`, `activeBg`,
   `scheme`, `tint`, `grid`, or page and text colours. `--active-bg` is derived (accent at 14%).
4. **`data-mode` and `schemeOf` are removed.** Every theme is dark.
5. **A test forbids `backdrop-filter`** (`web/src/theme/usage.test.ts:90-108`, left from
   decision 16). That one word leaves its list; the rest of the list stays.
6. **JetBrains Mono stays loaded for code-like text** (paths, tokens, `code`). It stops being
   used for counts and labels, which is what the spec asks. Task A2 lists each rule.
7. **Write history needs no new table.** `note_versions` has one row per write. It has no
   member column: the writer's member is `notes.member_id`. In line with `map_graph`, the agent
   id of a write is given only for the caller's own notes; other notes carry `by_agent` alone.
8. **The ring does not rotate.** Every dot's position, the hit grid and the hidden button list
   are in ring coordinates. "Turns toward the group" is done by the camera framing that group in
   the free space, which looks the same and moves nothing.
9. **Hubs and agents stay on the map** as small marks (a hub on the inner edge of its sector, the
   agents on a small circle round the index), so selecting a group and the hidden list keep
   working. The mockup omits them.
10. **Link pulses are not drawn in the instrument ring.** A hovered or selected note's links are
    drawn bright instead.
11. **While dots glide between views the old dot drawing is used**; the instrument appears when
    they land.
12. **The canvas runs under the glass only in the fit-the-screen layout** (window at least
    1100 x 560). In smaller windows the stage stays in the flow as today and the panels sit under
    it.
13. **Track order.** The spec says all three units start together. Look and Ring both edit
    `map.module.css`, `renderer.ts` and `e2e/map.spec.ts`, so Ring starts after Look merges. See
    the Execution DAG.
14. **Moonstone's accent is nearly white**, so "colour only where it is busy" reads as
    brightness there, not hue. Accepted; noted in the decision record.
15. **The counter strip's first cell shows the view and the grouping**, not the hive's name.
    The name is already at the top of the rail, and the map component does not receive it.

## Performance and data budget

- **First paint:** `map_graph` and `map_writes` are called together in `loadMap`
  (`Promise.all`), inside the one server render. The browser makes no request for either.
- **Interactions:** all client state, 0 round-trips, no server data changed.
- **Bounded reads:** `map_writes` reads `note_versions` only where
  `written_at > now() - interval '28 days'`, over the new index `note_versions_written_idx`, and
  answers at most 50 feed rows.
- **Frames:** ticks and spikes are batched into `Path2D`s cached per scene; titles are drawn only
  where there is room and only on screen; the web draws at most 2,000 links at rest.
- **Blur:** the GPU frame check (Task C7) runs with the GPU on at `deviceScaleFactor: 2`.

## File map

| File                                                     | Track | Responsibility                                          |
| -------------------------------------------------------- | ----- | ------------------------------------------------------- |
| `web/src/map/types.ts`                                   | 0     | `MapWrites`, the wire contract (appended)               |
| `web/src/theme/base.json` (new)                          | A     | The fixed look: page stops, text, glass, greys          |
| `web/src/theme/themes.json`                              | A     | Seven accent records                                    |
| `web/src/theme/tokens.ts`, `css.ts`, `look.ts`           | A     | Base and accent tokens, stylesheet text, cookie parsing |
| `web/src/theme/*.test.ts`, `web/src/shell/swatch*.ts`    | A     | Tests and the swatch                                    |
| `web/src/app/layout.tsx`, `globals.css`, `fonts/`        | A     | Geist, page gradient, glass fallback                    |
| `web/src/**/*.module.css`                                | A     | Blur on cards and popovers, labels out of mono          |
| `web/e2e/*.spec.ts`                                      | A, C  | Paper and font assertions; ring, zoom and panel tests   |
| `supabase/migrations/<stamp>_map_writes.sql` (new)       | B     | Index and `public.map_writes`                           |
| `tests/sharing-rules.test.mjs`                           | B     | Rules for `map_writes`                                  |
| `web/src/app/load-map.ts` (+ test)                       | B     | Loads writes beside the graph                           |
| `web/src/map/writes.ts` (new, + test)                    | C     | Spike lengths, hot notes, feed rows, freshness grid     |
| `web/src/map/rim.ts` (new, + test)                       | C     | Where every node sits on the rim                        |
| `web/src/map/instrument.ts` (new, + test)                | C     | Draws the instrument ring                               |
| `web/src/map/camera.ts`, `useCamera.ts`                  | C     | Insets; `frameOn` with a floor                          |
| `web/src/map/zoomState.ts` (new, + test)                 | C     | The 180% line and the busiest group                     |
| `web/src/map/Panels.tsx` (new), `useInsets.ts` (new)     | C     | The seven panels; measuring what covers the canvas      |
| `web/src/map/Map.tsx`, `MapCanvas.tsx`, `DetailRail.tsx` | C     | Wiring                                                  |
| `web/src/shell/FoldProvider.tsx`                         | C     | Holding the rail shut without touching the cookie       |
| `web/src/app/(map)/page.tsx`, `dev/map/page.tsx`         | C, J  | Passing writes to the map                               |
| `vault/decisions/`, `docs/ui-concept.md`, `docs/ui/`     | J     | Records                                                 |

---

## Task 0: The wire contract (trivial edit, straight on `develop`)

**Files:**

- Modify: `web/src/map/types.ts` (append at the end)

**Interfaces:**

- Produces: `MapWrites`, `EMPTY_WRITES`, used by Tracks B and C.

- [ ] **Step 1: Append the type**

```ts
/**
 * The `map_writes` answer: write history of the notes the caller can read, from `note_versions`.
 * A note the caller cannot read is in none of the three parts.
 */
export type MapWrites = {
  /** Writes per note id in the last 24 hours. A note with none is absent. */
  counts: Record<string, number>;
  /** The newest writes, newest first, at most 50. `agent_id` only on the caller's own notes. */
  recent: {
    note_id: string;
    at: string;
    member_id: string;
    by_agent: boolean;
    agent_id: string | null;
  }[];
  /** Writes per note per UTC day (`YYYY-MM-DD`) over the last 28 days. */
  days: { note_id: string; day: string; count: number }[];
};

export const EMPTY_WRITES: MapWrites = { counts: {}, recent: [], days: [] };
```

- [ ] **Step 2: Check and commit**

Run: `pnpm --filter @hive-mind/web typecheck`
Expected: no errors.

```bash
git add web/src/map/types.ts
git commit -m "feat(map): the map_writes wire type

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
git push origin develop
```

---

# Track A — Look (`scripts/start-task.sh glass-look`)

## Task A1: Base and accent tokens

**Files:**

- Create: `web/src/theme/base.json`
- Modify: `web/src/theme/themes.json`, `tokens.ts`, `css.ts`, `look.ts`,
  `web/src/shell/swatch.ts`, `web/src/shell/LookProvider.tsx:22-28`,
  `web/src/app/layout.tsx:58-59`, `web/src/app/globals.css`,
  `web/src/map/map.module.css:46`, `web/src/brand/Mark.tsx:30-38`
- Test: `web/src/theme/tokens.test.ts`, `contrast.test.ts`, `look.test.ts`, `generated.test.ts`,
  `colour.test.ts`, `web/src/shell/swatch.test.ts`
- Regenerate: `web/src/theme/themes.generated.css`

**Interfaces:**

- Produces: `baseTokens(): Tokens`, `accentTokens(id: string): Tokens`,
  `tokens(id: string): Tokens` (the two merged), `pageStops(): RGB[]`, `ramp(): RGB[]`,
  `topicColours(t: Theme): RGB[]`; `Theme = { id; label; accent; onAccent; glow; hub; activeFg }`;
  `parseLook("paper")` gives `{ theme: "honey" }`. New CSS tokens `--page` and `--blur`; removed
  `--card-tint`.

- [ ] **Step 1: Write the failing tests**

Replace the body of `web/src/theme/tokens.test.ts` from the `NAMES` list down to the end of the
`tokens` describe block with:

```ts
const BASE = [
  "--bg",
  "--page",
  "--surface",
  "--glass",
  "--glass2",
  "--glow",
  "--blur",
  "--fg",
  "--fg2",
  "--muted",
  "--quiet",
  "--line",
  "--line-hi",
  "--fill",
  "--edge",
  "--edge-card",
  "--lift",
  "--halo-blend",
  ...Array.from({ length: 8 }, (_, i) => `--fresh-${i}`),
];
const ACCENT = [
  "--fill-on",
  "--sel",
  "--brand",
  "--acc",
  "--grad",
  "--on-brand",
  "--mark",
  "--hub",
  "--glow-colour",
  "--active-bg",
  "--active-fg",
  ...Array.from({ length: 8 }, (_, i) => `--hue-${i + 1}`),
];

describe("tokens", () => {
  it("gives the base its names once and every theme the same accent names", () => {
    expect(Object.keys(baseTokens())).toEqual(BASE);
    for (const t of THEMES)
      expect(Object.keys(accentTokens(t.id))).toEqual(ACCENT);
  });

  it("merges the two for a theme", () => {
    expect(Object.keys(tokens("honey"))).toEqual([...BASE, ...ACCENT]);
  });

  it("writes no NaN, undefined or empty value", () => {
    for (const t of THEMES)
      for (const [k, v] of Object.entries(tokens(t.id))) {
        expect(v, k).not.toMatch(/NaN|undefined/);
        expect(v.trim(), k).not.toBe("");
      }
  });

  it("takes the accent colours straight from the record", () => {
    const h = accentTokens("honey");
    expect(h["--brand"]).toBe("#f5b544");
    expect(h["--acc"]).toBe("#f5b544");
    expect(h["--hub"]).toBe("#f5b544");
    expect(h["--glow-colour"]).toBe("#ffb640");
    expect(h["--active-fg"]).toBe("#ffd98a");
  });

  it("makes the card a translucent fill and the page a gradient", () => {
    const b = baseTokens();
    expect(b["--glass"]).toMatch(/^rgba\(255, 255, 255, 0\.\d+\)$/);
    expect(b["--page"]).toContain("linear-gradient(");
    expect(b["--bg"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(b["--blur"]).toMatch(/^\d+px$/);
    expect(b["--halo-blend"]).toBe("lighter");
    expect(b["--lift"]).toBe("none");
  });

  it("gives no theme a page, a card or a text colour of its own", () => {
    for (const t of THEMES)
      for (const k of ["--bg", "--glass", "--fg", "--line", "--fresh-7"])
        expect(accentTokens(t.id)[k], `${t.id} ${k}`).toBeUndefined();
  });
});
```

Change the import line of that file to
`import { accentTokens, baseTokens, ramp, themeOf, tokens, topicColours } from "./tokens";` and,
in the `ramp` and `themeOf` describes below, call `ramp()` with no argument, expect its first and
last steps to equal `base.ramp[0]` and `base.ramp[2]` (import `base from "./base.json"`), and
replace the `themeOf("paper").bg` assertion with
`expect(() => themeOf("paper")).toThrow("unknown theme: paper");`.

In `web/src/theme/look.test.ts` replace the three tests that name paper with:

```ts
it("lists the seven themes in order", () => {
  expect(THEMES.map((t) => t.id)).toEqual([
    "honey",
    "abyss",
    "ember",
    "aurora",
    "moonstone",
    "ultraviolet",
    "blueprint",
  ]);
});

it("reads a stored paper as honey, since paper is gone", () => {
  expect(parseLook("paper")).toEqual({ theme: "honey" });
});

it("formats a look as its theme id and reads it back", () => {
  expect(parseLook(formatLook({ theme: "ember" }))).toEqual({ theme: "ember" });
});
```

Delete the `schemeOf` test and its import.

Replace `web/src/theme/contrast.test.ts` with:

```ts
import { describe, expect, it } from "vitest";
import { contrast, over, parseColour, type RGB } from "./colour";
import { THEMES } from "./look";
import { pageStops, tokens } from "./tokens";

const rgb = (v: string): RGB => {
  const c = parseColour(v);
  return { r: c.r, g: c.g, b: c.b };
};

// A card is glass over the page, and the page is a gradient, so every pair is checked on the
// card at the lightest and at the darkest point the page can have behind it.
describe.each(THEMES)("contrast in $label", ({ id }) => {
  const t = tokens(id);
  const cards = pageStops().map((stop) =>
    over(parseColour(t["--glass"]!), stop),
  );
  const menus = pageStops().map((stop) =>
    over(parseColour(t["--surface"]!), stop),
  );
  const on = (fg: string, min: number, name: string, grounds = cards) => {
    for (const g of grounds)
      expect(contrast(rgb(t[fg]!), g), `${name} ${fg}`).toBeGreaterThanOrEqual(
        min,
      );
  };

  it("text reads on a card and in a menu", () => {
    for (const fg of ["--fg", "--fg2", "--muted"]) {
      on(fg, 4.5, "card");
      on(fg, 4.5, "menu", menus);
    }
  });

  it("the accent reads as text on a card", () => {
    on("--acc", 4.5, "card");
  });

  it("quiet labels, the hub and the topic colours stand out", () => {
    on("--quiet", 3, "card");
    on("--hub", 3, "card");
    for (let i = 1; i <= 8; i++) on(`--hue-${i}`, 3, "card");
  });

  it("the three freshest greys stand out and the ramp only gets brighter", () => {
    for (const i of [5, 6, 7]) on(`--fresh-${i}`, 3, "card");
    const dark = cards[cards.length - 1]!;
    const ratios = Array.from({ length: 8 }, (_, i) =>
      contrast(rgb(t[`--fresh-${i}`]!), dark),
    );
    for (let i = 1; i < 8; i++)
      expect(ratios[i]).toBeGreaterThan(ratios[i - 1]!);
  });

  it("text reads on the accent, on a selection and on an active row", () => {
    expect(
      contrast(rgb(t["--on-brand"]!), rgb(t["--brand"]!)),
    ).toBeGreaterThanOrEqual(4.5);
    for (const card of cards) {
      const sel = over(parseColour(t["--sel"]!), card);
      const active = over(parseColour(t["--active-bg"]!), card);
      const fill = over(parseColour(t["--fill"]!), card);
      expect(contrast(rgb(t["--fg"]!), sel)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(rgb(t["--muted"]!), sel)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(rgb(t["--active-fg"]!), active)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(rgb(t["--fg"]!), fill)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
```

In `generated.test.ts` change the block count to `7`, replace the paper assertion with
`expect(text).not.toContain('data-theme="paper"');`, and add
`expect(text.match(/--page:/g)).toHaveLength(1);` (the base is written once). In
`colour.test.ts` change `toHaveLength(8)` to `toHaveLength(7)`. Replace
`web/src/shell/swatch.test.ts`'s honey and paper cases with:

```ts
it("is a split of the dark page and the theme's accent", () => {
  expect(swatch("honey")).toBe(
    "linear-gradient(135deg, #111214 0 50%, #f5b544 50% 100%)",
  );
});
it("falls back to the first theme for an unknown id", () => {
  expect(swatch("paper")).toBe(swatch("honey"));
});
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `pnpm --filter @hive-mind/web exec vitest run src/theme src/shell/swatch.test.ts`
Expected: FAIL (`baseTokens` is not exported; `base.json` not found).

- [ ] **Step 3: Write the data**

Create `web/src/theme/base.json`:

```json
{
  "note": "The fixed look, the same in every theme: the page gradient's stops (top is the lightest point, to the darkest), text, glass and the grey freshness ramp (old, middle, fresh). A value that fails contrast.test.ts is changed here by hand.",
  "page": {
    "top": "#2a2c31",
    "side": "#222327",
    "from": "#1d1e22",
    "mid": "#111214",
    "to": "#0a0a0c"
  },
  "text": "#eceef1",
  "fg2": "#c9cbd2",
  "muted": "#a4a7b0",
  "quiet": "#868991",
  "glass": 0.055,
  "surface": { "colour": "#18191c", "alpha": 0.9 },
  "line": 0.11,
  "lineHi": 0.2,
  "fill": 0.06,
  "blur": 22,
  "ramp": ["#55575e", "#9a9da6", "#e4e6ea"]
}
```

Replace `web/src/theme/themes.json` with:

```json
{
  "default": "honey",
  "note": "One record per theme. A theme decides only its accent: accent, the text on it, the glow, the hub colour and the text of an active row. Everything else is in base.json. The eight topic colours are derived; see docs/ui-concept.md section 2.",
  "themes": [
    {
      "id": "honey",
      "label": "Honey",
      "accent": "#f5b544",
      "onAccent": "#0e0e10",
      "glow": "#ffb640",
      "hub": "#f5b544",
      "activeFg": "#ffd98a"
    },
    {
      "id": "abyss",
      "label": "Abyss",
      "accent": "#3fe0d0",
      "onAccent": "#0e0e10",
      "glow": "#35e6d8",
      "hub": "#8ff5ea",
      "activeFg": "#9ff5ec"
    },
    {
      "id": "ember",
      "label": "Ember",
      "accent": "#ff6a3d",
      "onAccent": "#0e0e10",
      "glow": "#ff5a2a",
      "hub": "#ff9a5c",
      "activeFg": "#ffc2a8"
    },
    {
      "id": "aurora",
      "label": "Aurora",
      "accent": "#5ef2a8",
      "onAccent": "#0e0e10",
      "glow": "#56f0a6",
      "hub": "#b79cf7",
      "activeFg": "#a8ffd2"
    },
    {
      "id": "moonstone",
      "label": "Moonstone",
      "accent": "#dfe6f5",
      "onAccent": "#0e0e10",
      "glow": "#cfe0ff",
      "hub": "#ffffff",
      "activeFg": "#ffffff"
    },
    {
      "id": "ultraviolet",
      "label": "Ultraviolet",
      "accent": "#c77dff",
      "onAccent": "#0e0e10",
      "glow": "#d05cff",
      "hub": "#ff9ae0",
      "activeFg": "#e6c6ff"
    },
    {
      "id": "blueprint",
      "label": "Blueprint",
      "accent": "#7fb4ff",
      "onAccent": "#0e0e10",
      "glow": "#8fc0ff",
      "hub": "#ffd166",
      "activeFg": "#cfe2ff"
    }
  ]
}
```

- [ ] **Step 4: Write the generator**

Replace `web/src/theme/tokens.ts` with:

```ts
// Every colour token. The fixed look comes from base.json and is the same in every theme; a
// theme's record in themes.json decides only its accent. Nothing is adjusted here: a pair that
// fails contrast.test.ts is fixed by hand in the JSON.

import {
  css,
  fromHex,
  fromOklch,
  mixOklab,
  quantize,
  toOklch,
  type RGB,
} from "./colour";
import base from "./base.json";
import data from "./themes.json";

export type Tokens = Record<string, string>;
export type Theme = {
  id: string;
  label: string;
  accent: string;
  onAccent: string;
  glow: string;
  hub: string;
  activeFg: string;
};

export const FRESH_STEPS = 8;

const LIST = data.themes as Theme[];
const WHITE = "#ffffff";

export function themeOf(id: string): Theme {
  const t = LIST.find((x) => x.id === id);
  if (!t) throw new Error(`unknown theme: ${id}`);
  return t;
}

const alpha = (hex: string, a: number) => css({ ...fromHex(hex), a });

/** The lightest and the darkest colour the page gradient can put behind a card. */
export function pageStops(): RGB[] {
  return [fromHex(base.page.top), fromHex(base.page.to)];
}

/** The grey ramp at eight even steps, old to fresh, through the middle grey. */
export function ramp(): RGB[] {
  const [a, b, c] = base.ramp.map(fromHex) as [RGB, RGB, RGB];
  return Array.from({ length: FRESH_STEPS }, (_, i) => {
    const u = i / (FRESH_STEPS - 1);
    return quantize(
      u < 0.5 ? mixOklab(a, b, u * 2) : mixOklab(b, c, (u - 0.5) * 2),
    );
  });
}

/**
 * The eight topic colours of Timeline and Orbit: eight hues fanned across 160 degrees around
 * the hue midway between the accent and the glow colour, alternating two lightness levels, with
 * neighbouring topics far apart in the fan. An accent with almost no chroma gets eight
 * near-greys instead. The rule is triggered by the chroma, never by the theme's name.
 */
export function topicColours(t: Theme): RGB[] {
  const h1 = toOklch(fromHex(t.accent));
  const h2 = toOklch(fromHex(t.glow));
  const midH = h1.h + (((h2.h - h1.h + 540) % 360) - 180) / 2;
  return [0, 4, 1, 5, 2, 6, 3, 7].map((k, i) => {
    if (h1.c < 0.03) {
      const l = Number((0.55 + k * 0.055).toFixed(3));
      return quantize(fromOklch(l, 0.012, Number(midH.toFixed(0))));
    }
    const h = Number(((midH - 80 + (k * 160) / 7 + 720) % 360).toFixed(0));
    return quantize(fromOklch(i % 2 ? 0.72 : 0.82, 0.14, h));
  });
}

/** The page: two soft lights over a diagonal of dark greys. */
function page(): string {
  const p = base.page;
  return [
    `radial-gradient(90% 70% at 22% 0%, ${p.top} 0%, ${alpha(p.top, 0)} 60%)`,
    `radial-gradient(70% 60% at 100% 100%, ${p.side} 0%, ${alpha(p.side, 0)} 65%)`,
    `linear-gradient(160deg, ${p.from} 0%, ${p.mid} 55%, ${p.to} 100%)`,
  ].join(", ");
}

/** The tokens every theme shares, written once on :root. */
export function baseTokens(): Tokens {
  const line = alpha(WHITE, base.line);
  const out: Tokens = {
    // The solid colour under the gradient, and the canvas's own ground for label pills.
    "--bg": base.page.to,
    "--page": page(),
    "--surface": alpha(base.surface.colour, base.surface.alpha),
    "--glass": alpha(WHITE, base.glass),
    "--glass2": alpha(WHITE, base.glass),
    // Kept so the cards' `background: var(--glow), var(--glass)` stays valid; nothing glows there.
    "--glow": "none",
    "--blur": `${base.blur}px`,
    "--fg": base.text,
    "--fg2": base.fg2,
    "--muted": base.muted,
    "--quiet": base.quiet,
    "--line": line,
    "--line-hi": alpha(WHITE, base.lineHi),
    "--fill": alpha(WHITE, base.fill),
    "--edge": line,
    "--edge-card": line,
    "--lift": "none",
    "--halo-blend": "lighter",
  };
  ramp().forEach((c, i) => {
    out[`--fresh-${i}`] = css(c);
  });
  return out;
}

/** What a theme decides: its accent and what is derived from it. */
export function accentTokens(id: string): Tokens {
  const t = themeOf(id);
  const active = alpha(t.accent, 0.14);
  const out: Tokens = {
    "--fill-on": active,
    "--sel": alpha(t.accent, 0.1),
    "--brand": t.accent,
    "--acc": t.accent,
    // One colour now; the name stays so the rules that fill with it are not edited.
    "--grad": t.accent,
    "--on-brand": t.onAccent,
    "--mark": t.accent,
    "--hub": t.hub,
    "--glow-colour": t.glow,
    "--active-bg": active,
    "--active-fg": t.activeFg,
  };
  topicColours(t).forEach((c, i) => {
    out[`--hue-${i + 1}`] = css(c);
  });
  return out;
}

export function tokens(id: string): Tokens {
  return { ...baseTokens(), ...accentTokens(id) };
}
```

Replace `web/src/theme/css.ts` with:

```ts
import { DEFAULT_LOOK, THEMES } from "./look";
import { accentTokens, baseTokens, type Tokens } from "./tokens";

function block(selector: string, t: Tokens, head: string[] = []): string {
  const lines = [
    ...head,
    ...Object.entries(t).map(([k, v]) => `  ${k}: ${v};`),
  ];
  return `${selector} {\n${lines.join("\n")}\n}\n`;
}

/**
 * The whole of themes.generated.css: the fixed look and the default theme's accent on :root,
 * then one block of accent tokens per theme.
 */
export function renderCss(): string {
  return [
    "/* Generated by web/src/theme/css.ts from base.json and themes.json. Do not edit by hand:\n" +
      "   run `pnpm --filter @hive-mind/web themes` and commit the result. */\n",
    block(":root", { ...baseTokens(), ...accentTokens(DEFAULT_LOOK.theme) }, [
      "  color-scheme: dark;",
    ]),
    ...THEMES.map((t) => block(`[data-theme="${t.id}"]`, accentTokens(t.id))),
  ].join("");
}
```

In `web/src/theme/look.ts`: delete `Scheme` and `schemeOf`, and make `THEMES`
`readonly { id: string; label: string }[]` built from `id` and `label` only. Update the comment
above `parseLook` to "anything that is not one of the seven themes, Paper included, falls back to
the default". `parseLook` itself needs no change.

Replace `web/src/shell/swatch.ts` with:

```ts
// A theme's swatch: the dark page split with the theme's accent. The stylesheet only exposes
// the current theme's colours, so the panel reads every theme's record from themes.json.
import base from "../theme/base.json";
import data from "../theme/themes.json";

const RECORDS = new Map(data.themes.map((t) => [t.id, t]));

export function swatch(theme: string): string {
  const t = RECORDS.get(theme) ?? data.themes[0]!;
  return `linear-gradient(135deg, ${base.page.mid} 0 50%, ${t.accent} 50% 100%)`;
}
```

- [ ] **Step 5: Remove what the old themes left behind**

- `web/src/shell/LookProvider.tsx:22-28`: delete the `d.mode = schemeOf(look.theme);` line and
  the `schemeOf` import.
- `web/src/app/layout.tsx:59`: delete `data-mode={schemeOf(look.theme)}` and the import.
- `web/src/app/globals.css`: in the print block delete `--card-tint: none !important;`. Replace
  the `body` rule's comment and background with:

```css
/* The page: one fixed gradient of dark greys, the same in every theme, over a solid colour. */
html {
  background-color: var(--bg);
}

body {
  min-height: 100vh;
  background: var(--page) fixed;
  color: var(--fg);
  font-family: var(--font-sans), system-ui, sans-serif;
  font-size: 14px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}
```

- `web/src/map/map.module.css:46`: `background: var(--card-tint), var(--glass);` becomes
  `background: var(--glass);`.
- `web/src/brand/Mark.tsx:30-38`: where it reads `--fresh-4` and `--fresh-7`, read `--mark`
  and `--active-fg` instead, so the mark keeps the accent now that the ramp is grey.
- Run `grep -rn "schemeOf\|data-mode\|card-tint\|\.scheme\b" web/src` and remove any remaining
  use. Expected after: no output.

- [ ] **Step 6: Regenerate, tune by hand, run**

Run: `pnpm --filter @hive-mind/web themes`
Run: `pnpm --filter @hive-mind/web exec vitest run src/theme src/shell src/brand`

Expected: PASS. If `contrast.test.ts` fails, the message names the theme and the token. Change
that one value by hand (`muted`, `quiet` or `page.top` in `base.json`; `accent`, `hub` or
`activeFg` in `themes.json`), brighter by the smallest step that passes, regenerate and run
again. Do not weaken the test.

- [ ] **Step 7: Commit**

```bash
git add web/src/theme web/src/shell/swatch.ts web/src/shell/swatch.test.ts \
  web/src/shell/LookProvider.tsx web/src/app/layout.tsx web/src/app/globals.css \
  web/src/map/map.module.css web/src/brand/Mark.tsx
git commit -m "feat(theme): a fixed grey look with seven accent themes, paper removed

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

## Task A2: Geist, and labels out of mono

**Files:**

- Create: `web/src/app/fonts/geist-latin-wght-normal.woff2`, `web/src/app/fonts/LICENSE-geist.txt`
- Delete: `web/src/app/fonts/inter-latin-wght-normal.woff2`, `LICENSE-inter.txt`
- Modify: `web/src/app/layout.tsx:16-29,57`; the seven stylesheets listed below;
  `web/src/map/renderer.ts:1705`
- Test: `web/e2e/appearance.spec.ts:181-193`

**Interfaces:**

- Consumes: nothing from A1.
- Produces: `--font-sans` is Geist. `--font-mono` remains, for code-like text only.

- [ ] **Step 1: Change the font test first**

In `web/e2e/appearance.spec.ts` rename the test "text is set in self-hosted Inter, with no font
service" to "text is set in self-hosted Geist, with no font service" and change its pattern to
`expect(family).toMatch(/^['"]?[\w ]*geist/i);`.

Run: `pnpm --filter @hive-mind/web exec playwright test appearance -g "Geist"`
Expected: FAIL (the family still starts with Inter).

- [ ] **Step 2: Bring the font in**

```bash
T="$(mktemp -d)" && cd "$T" && npm pack @fontsource-variable/geist@5 --silent \
  && tar -xzf fontsource-variable-geist-*.tgz \
  && ls package/files | grep "geist-latin-wght-normal.woff2"
```

Expected: the file name is printed. Then, from the worktree root:

```bash
cp "$T/package/files/geist-latin-wght-normal.woff2" web/src/app/fonts/
cp "$T/package/LICENSE" web/src/app/fonts/LICENSE-geist.txt
git rm web/src/app/fonts/inter-latin-wght-normal.woff2 web/src/app/fonts/LICENSE-inter.txt
```

- [ ] **Step 3: Load it**

In `web/src/app/layout.tsx` replace the `inter` constant with the block below and use
`geist.variable` where `inter.variable` was (line 57). The constant must not be called
`GeistSans`: `usage.test.ts` forbids that word.

```ts
const geist = localFont({
  src: "./fonts/geist-latin-wght-normal.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-sans",
});
```

- [ ] **Step 4: Take counts and labels out of mono**

In each rule below delete the line `font-family: var(--font-mono), monospace;` and, if the same
rule has them, the lines `text-transform: uppercase;` and `letter-spacing: …;`. The body already
sets tabular figures, so counts stay aligned.

| File                                 | Rules (line of the font declaration)                                                                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settings/settings.module.css`       | `.label` 276, `.count` 285, `.mark` 383, `.steps li::marker` 1324                                                                                  |
| `map/map.module.css`                 | `.groupCount` 155, `.zoomValue` 330, `.peekKind` 420, `.filterPopHead` 657, `.filterRowCount` 720, `.filterCount` 848, `.eyebrow` 923, `.axis` 987 |
| `vault/vault.module.css`             | `.folderCount` 287, `.listCount` 373, `.groupName` 476, `.overviewLabel` 555, `.meta` 927, `.pickKind` 1106                                        |
| `gallery/gallery.module.css`         | `.count` 119, `.sideHead` 185, `.badge` 752, `.label` 762, `.factHead` 914, `.pagerCount` 1352                                                     |
| `inbox/inbox.module.css`             | `.count` 77, `.label` 161                                                                                                                          |
| `gallery/preview/preview.module.css` | `.stripNumber` 100, `.tool` 145                                                                                                                    |
| `shell/shell.module.css`             | `.count` 350, `.agentWhen` 494                                                                                                                     |

These ten keep mono, because they show paths, keys or code: settings `.path` 1232, `.token`
1295, `.step code` 1334, `.code` 1345; vault `.path` 594, `.markdown code` 1325; gallery
`.optionPath` 1027; inbox `.path` 254, `.metaPath` 276; preview `.text` 222.

Run: `grep -rc "font-mono" web/src --include=*.css | grep -v ":0"`
Expected: settings 4, vault 2, gallery 1, inbox 2, preview 1, and nothing else.

In `web/src/map/renderer.ts` near line 1705 the guide labels use a hard-coded font,
`` `500 10px ui-monospace, SFMono-Regular, Menlo, monospace` ``. Change it to
`` `500 11px ${family(ctx)}` `` (`family` is the helper at lines 182-190) and remove the
`.toUpperCase()` applied to the guide label's text in the same function.

- [ ] **Step 5: Run and commit**

Run: `pnpm --filter @hive-mind/web exec vitest run`
Run: `pnpm --filter @hive-mind/web exec playwright test appearance -g "Geist"`
Expected: both PASS.

```bash
git add web/src/app/fonts web/src/app/layout.tsx web/src/map/renderer.ts \
  web/src/settings/settings.module.css web/src/map/map.module.css \
  web/src/vault/vault.module.css web/src/gallery/gallery.module.css \
  web/src/inbox/inbox.module.css web/src/gallery/preview/preview.module.css \
  web/src/shell/shell.module.css web/e2e/appearance.spec.ts
git commit -m "feat(look): geist replaces inter, counts and labels leave mono

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

## Task A3: Glass on the rail, cards and popovers

**Files:**

- Modify: `web/src/theme/usage.test.ts:90-108`, `web/src/app/globals.css`,
  `web/src/shell/shell.module.css:4-15`, and the card and popover rules listed below
- Test: `web/e2e/appearance.spec.ts` (new test)

**Interfaces:**

- Consumes: `--glass`, `--surface`, `--line`, `--blur` from A1.
- Produces: every card, the rail and every popover blur what is behind them.

- [ ] **Step 1: Write the failing test**

Add to `web/e2e/appearance.spec.ts`:

```ts
test("the page is a gradient and the rail and card are glass over it", async ({
  page,
}) => {
  await page.goto("/dev/vault", { waitUntil: "networkidle" });
  const look = await page.evaluate(() => {
    const blur = (el: Element | null) =>
      el ? getComputedStyle(el).backdropFilter : "";
    return {
      page: getComputedStyle(document.body).backgroundImage,
      rail: blur(document.querySelector('[aria-label="Navigation"]')),
      card: blur(document.querySelector("main")),
    };
  });
  expect(look.page).toContain("gradient");
  expect(look.rail).toContain("blur(");
  expect(look.card).toContain("blur(");
});
```

If the vault's card is not the `main` element, use the element that has the `.panel` class
(`[class*="panel"]`) in that page.

Run: `pnpm --filter @hive-mind/web exec playwright test appearance -g "glass over it"`
Expected: FAIL (`rail` is `none`).

- [ ] **Step 2: Allow blur again**

In `web/src/theme/usage.test.ts`, in the test "uses no glass and no theme scope", remove
`backdrop-filter` and `backdropFilter` from the forbidden list and rename the test "uses no theme
scope and none of the old glass tokens". Leave `data-scope`, `data-reach`, `data-dots`, `--wash`,
`--bloom`, `--rings-hub` and `--rings-glow` forbidden.

- [ ] **Step 3: The fallback**

Append to `web/src/app/globals.css` (colour literals are allowed in this file only):

```css
/* A browser without backdrop blur: glass becomes a solid dark fill with the same line. */
@supports not (
  (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))
) {
  :root {
    --glass: #17181b;
    --glass2: #17181b;
    --surface: #18191c;
  }
}
```

- [ ] **Step 4: The rail**

Replace the `.rail` rule in `web/src/shell/shell.module.css` (lines 1-15, with its comment) with:

```css
/* The left rail: a glass panel over the page. */
.rail {
  flex: 1 1 208px;
  max-width: 100%;
  min-width: 0;
  margin: 8px 4px 8px 8px;
  padding: 14px 12px 16px;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: var(--glass);
  -webkit-backdrop-filter: blur(var(--blur)) saturate(150%);
  backdrop-filter: blur(var(--blur)) saturate(150%);
  display: flex;
  flex-direction: column;
  gap: 18px;
  color: var(--fg);
  font-size: 14px;
  transition: flex-basis var(--dur) var(--ease);
}
```

- [ ] **Step 5: Cards and popovers**

Add these two lines, directly after the `background` declaration, to each rule below:

```css
-webkit-backdrop-filter: blur(var(--blur)) saturate(150%);
backdrop-filter: blur(var(--blur)) saturate(150%);
```

Cards: `settings/settings.module.css:49 .panel`, `inbox/inbox.module.css:39 .panel`,
`app/login/login.module.css:11 .panel`, `gallery/gallery.module.css:46 .panel`,
`vault/vault.module.css:41 .panel`, `shell/notice.module.css:10 .card`,
`map/map.module.css:39 .panel`, `map/map.module.css:900 .details`.

Popovers and dialogs: every rule whose background is `var(--surface)`. List them with
`grep -rn "background: var(--surface)" web/src --include=*.css` (27 at the time of writing) and
add the same two lines to each.

- [ ] **Step 6: Run and commit**

Run: `pnpm --filter @hive-mind/web exec vitest run`
Run: `pnpm --filter @hive-mind/web exec playwright test appearance -g "glass over it"`
Expected: both PASS.

```bash
git add web/src/theme/usage.test.ts web/src/app/globals.css web/e2e/appearance.spec.ts \
  $(git diff --name-only -- 'web/src/**/*.module.css')
git status --short
git commit -m "feat(look): glass rail, cards and popovers over the page gradient

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

Check `git status --short` before committing: every staged path must be a stylesheet you edited
in this task, `usage.test.ts`, `globals.css` or the spec.

## Task A4: Browser tests that named Paper, then look at every page

**Files:**

- Modify: `web/e2e/appearance.spec.ts`, `login.spec.ts:6`, `gallery.spec.ts:127,1225`,
  `vault.spec.ts:82,195`, `map.spec.ts:614`

- [ ] **Step 1: Update the specs**

- `login.spec.ts:6`, `gallery.spec.ts:127`, `vault.spec.ts:82`: `[undefined, "paper"]` becomes
  `[undefined, "abyss"]`. `map.spec.ts:614`: the same change to the inline list.
- Delete the light-mode tests: `gallery.spec.ts:1225` "the panel has its own surface and dark
  text in light mode", `vault.spec.ts:195` "in light mode the open control has dark text on a
  surface of its own", `appearance.spec.ts` "in light mode the popover's text is not white".
- `appearance.spec.ts`:
  - "with no cookie the page has the default look": expect `dataset.theme` to be `"honey"` and
    `dataset.mode` to be undefined.
  - "the cookie's look is in the first HTML response": set `abyss`; expect the tag to contain
    `data-theme="abyss"` and not to contain `data-mode`.
  - Add: "a stored paper gives honey": `setLook(context, "paper")`, then the tag contains
    `data-theme="honey"`.
  - "the panel is closed until its button opens it": the radio count becomes `7`.
  - "each choice applies at once…", "a tab that changed its own look…", "a look changed in
    another tab…": use the "Ember" radio and `ember` where they used Paper, and drop every `mode`
    assertion.

- [ ] **Step 2: Run the affected specs**

Run: `pnpm --filter @hive-mind/web exec playwright test appearance login gallery vault rail fold inbox settings join consent`
Expected: PASS. A test that fails because a surface is now translucent (for example a pixel
check on a card's background) is updated to read the computed token instead of a fixed colour;
a test that fails for another reason is a bug in A1 to A3 and is fixed there.

- [ ] **Step 3: Look at every page (the user's rule: look first, no blind changes)**

Start `pnpm dev:web` and save a 1440 x 900 screenshot of `/dev/map`, `/dev/vault`, `/dev/inbox`,
`/dev/gallery`, `/dev/settings`, `/dev/join` and `/login` to the session scratchpad with
Playwright, then read each image. Check: text readable on every card; no sticky header showing
text through it (if one does, give that rule `background: var(--surface)`); focus rings visible.
Fix what is wrong in the stylesheet concerned and re-run Step 2.

- [ ] **Step 4: Gates, commit, finish**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
Expected: all pass.

```bash
git add web/e2e/appearance.spec.ts web/e2e/login.spec.ts web/e2e/gallery.spec.ts \
  web/e2e/vault.spec.ts web/e2e/map.spec.ts
git commit -m "test(e2e): seven accent themes, no light mode

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
scripts/finish-task.sh
```

---

# Track B — Write data (`scripts/start-task.sh map-writes`)

## Task B1: `map_writes` and its rules

**Files:**

- Create: `supabase/migrations/<stamp>_map_writes.sql` (minted in Step 3)
- Test: `tests/sharing-rules.test.mjs` (a new section at the end, and one line near `:5541`)

**Interfaces:**

- Consumes: `public.note_versions`, `public.notes`, `public._can_read_note(public.notes)`,
  `public.jwt_oauth_client()`, `public.jwt_agent_id()`, `public.jwt_is_self_hosted()`.
- Produces: `public.map_writes(p_hive uuid) returns jsonb` with the shape of `MapWrites`
  (Task 0): `{ counts: { <note id>: n }, recent: [{ note_id, at, member_id, by_agent, agent_id }],
days: [{ note_id, day, count }] }`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/sharing-rules.test.mjs`. It uses the file's existing helpers `as`, `person`,
`agentFor`, `passOf`, `addAt`, `members`, `hive`, `db`.

```js
// ---------------------------------------------------------------- write history on the map
// <stamp>_map_writes.sql. public.map_writes(hive) answers, for the notes the
// caller can read and only those: writes per note in the last 24 hours, the 50
// newest writes, and writes per note per day over 28 days. It reads
// note_versions, which the notes triggers fill.

const writes = async (who, h = hive) =>
  (await as(who, `select public.map_writes($1) as w`, [h]))[0].w;
const rewrite = (who, id, body) =>
  as(who, `update public.notes set body = $2 where id = $1`, [id, body]);
const wr = {};

test("map_writes counts your own writes of the last 24 hours", async () => {
  wr.own = await addAt(
    person("dani"),
    "dani",
    "writes/dani/own.md",
    "writes dani own",
  );
  await rewrite(person("dani"), wr.own, "second");
  await rewrite(person("dani"), wr.own, "third");

  const w = await writes(person("dani"));
  assert.deepEqual(Object.keys(w).sort(), ["counts", "days", "recent"]);
  assert.equal(w.counts[wr.own], 3);
  const mine = w.recent.filter((r) => r.note_id === wr.own);
  assert.equal(mine.length, 3);
  assert.deepEqual(Object.keys(mine[0]).sort(), [
    "agent_id",
    "at",
    "by_agent",
    "member_id",
    "note_id",
  ]);
  assert.equal(mine[0].member_id, members.dani);
  assert.equal(mine[0].by_agent, false);
  assert.equal(mine[0].agent_id, null);
  const day = w.days.filter((d) => d.note_id === wr.own);
  assert.equal(day.length, 1);
  assert.equal(day[0].count, 3);
  assert.match(day[0].day, /^\d{4}-\d{2}-\d{2}$/);
});

test("a colleague's private note gives no count, no feed row and no day", async () => {
  const text = JSON.stringify(await writes(person("ahmed")));
  assert.ok(!text.includes(wr.own), "ahmed's writes carry dani's private note");
});

test("a shared note is counted for a colleague, without the agent's id", async () => {
  const agent = await agentFor("dani");
  // An agent never sets sharing: it writes the note, and its owner shares it afterwards.
  wr.shared = await addAt(
    agent,
    "dani",
    "writes/dani/shared.md",
    "writes dani shared",
  );
  await as(
    person("dani"),
    `update public.notes set visibility = 'group' where id = $1`,
    [wr.shared],
  );

  const theirs = await writes(person("ahmed"));
  assert.equal(theirs.counts[wr.shared], 1);
  const row = theirs.recent.find((r) => r.note_id === wr.shared);
  assert.equal(row.member_id, members.dani);
  assert.equal(row.by_agent, true);
  assert.equal(row.agent_id, null);

  const own = (await writes(person("dani"))).recent.find(
    (r) => r.note_id === wr.shared,
  );
  assert.equal(own.by_agent, true);
  assert.equal(own.agent_id, agent.agent_id);
});

test("a write older than a day leaves the count, and older than 28 days leaves the days", async () => {
  wr.old = await addAt(
    person("dani"),
    "dani",
    "writes/dani/old.md",
    "writes dani old",
  );
  await db.query(
    `update public.note_versions set written_at = now() - interval '2 days' where note_id = $1`,
    [wr.old],
  );
  let w = await writes(person("dani"));
  assert.equal(w.counts[wr.old], undefined);
  assert.equal(w.days.filter((d) => d.note_id === wr.old).length, 1);

  await db.query(
    `update public.note_versions set written_at = now() - interval '29 days' where note_id = $1`,
    [wr.old],
  );
  w = await writes(person("dani"));
  assert.ok(!JSON.stringify(w).includes(wr.old));
});

test("the feed is the 50 newest writes, newest first", async () => {
  const id = await addAt(
    person("dani"),
    "dani",
    "writes/dani/busy.md",
    "writes dani busy",
  );
  for (let i = 0; i < 55; i++)
    await db.query(
      `insert into public.note_versions (note_id, version, title, body, frontmatter, written_at)
       values ($1, $2, 't', 'b', '{}', now() - ($3 || ' seconds')::interval)`,
      [id, 100 + i, String(60 + i)],
    );
  const w = await writes(person("dani"));
  assert.equal(w.recent.length, 50);
  const times = w.recent.map((r) => Date.parse(r.at));
  assert.deepEqual(
    times,
    [...times].sort((a, b) => b - a),
  );
  assert.equal(w.counts[id], 56);
});

test("map_writes is for people who are members", async () => {
  await assert.rejects(
    writes(await agentFor("dani")),
    /map_writes is for people/,
  );
  await assert.rejects(
    writes(await agentFor("ahmed", "self_hosted")),
    /map_writes is for people/,
  );
  await assert.rejects(
    writes({ ...person("dani"), trust_tier: "self_hosted" }),
    /map_writes is for people/,
  );
  await assert.rejects(
    writes(passOf(person("dani"))),
    /an app pass cannot do this/,
  );
  await assert.rejects(writes(person("outsider")), /not a member of this hive/);
  await assert.rejects(writes(null), /permission denied/);

  const acl = (
    await db.query(
      `select p.prosecdef as definer, p.proconfig as config,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as signed_in
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'map_writes'`,
    )
  ).rows;
  assert.equal(acl.length, 1);
  assert.equal(acl[0].definer, true);
  assert.ok(acl[0].config.includes('search_path=""'));
  assert.equal(acl[0].anon, false);
  assert.equal(acl[0].signed_in, true);
});

test("an outsider's own hive carries nothing of this one", async () => {
  const other = (
    await as(
      person("outsider"),
      `select hive_id from public.members where user_id = $1`,
      [users.outsider],
    )
  )[0].hive_id;
  await assert.rejects(writes(person("dani"), other), /not a member/);
  const text = JSON.stringify(await writes(person("outsider"), other));
  for (const id of [wr.own, wr.shared]) assert.ok(!text.includes(id));
});
```

In the catalog test "every function refuses an app pass except connector_login", in the `calls`
object beside the `map_graph` entry (near line 5541), add:

```js
    map_writes: [`select public.map_writes($1)`, [ca.hive], true],
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test tests/sharing-rules.test.mjs 2>&1 | tail -30`
Expected: the new tests FAIL with `function public.map_writes(unknown) does not exist`.

- [ ] **Step 3: Mint the migration and write it**

Run: `scripts/new-migration.sh map_writes`
Expected: `✓ created supabase/migrations/<stamp>_map_writes.sql`.

Keep the three header lines the script wrote and replace the rest of the file with:

```sql
--
-- What this migration does:
--
--   Adds public.map_writes(hive): the write history the map draws, in one call
--   beside map_graph. It reads public.note_versions, which the notes triggers
--   have filled with one row per write since the first schema, so there is no
--   new table and no new write path.
--
--   The answer has three parts, each only about notes the caller can read:
--     counts  { <note id>: writes in the last 24 hours }
--     recent  the 50 newest writes: note_id, at, member_id, by_agent, agent_id
--     days    writes per note per UTC day over the last 28 days
--
--   The function is security definer, so row-level security does not apply
--   inside it: every read is filtered by p_hive and decided explicitly with
--   _can_read_note, the same test the notes_select policy and map_graph use. A
--   note the caller cannot read is in none of the three parts. As in map_graph,
--   the id of the agent that wrote is given only on the caller's own notes;
--   another member's note says only whether an agent wrote it.
--
--   People only: an app pass, an agent and a self-hosted claim are refused.
--
--   note_versions gets an index on written_at, so the 28-day window is a range
--   read and not a scan of every version.

create index note_versions_written_idx on public.note_versions (written_at desc);

-- ---------------------------------------------------------------- map_writes

-- plan_cache_mode: as for map_graph, a generic plan built without the hive's
-- real size can be many times slower once the hive has grown.
create function public.map_writes(p_hive uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
set plan_cache_mode = force_custom_plan
as $$
declare
  v_me uuid;
  v_since constant timestamptz := now() - interval '28 days';
  v_day constant timestamptz := now() - interval '24 hours';
  v_counts jsonb;
  v_recent jsonb;
  v_days jsonb;
begin
  if public.jwt_oauth_client() is not null then
    raise exception 'an app pass cannot do this';
  end if;
  -- People only. A self-hosted claim without an agent id is refused as well.
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted() then
    raise exception 'map_writes is for people';
  end if;
  select m.id into v_me from public.members m
   where m.hive_id = p_hive and m.user_id = (select auth.uid());
  if v_me is null then
    raise exception 'not a member of this hive';
  end if;

  with touched as (
    select distinct v.note_id
      from public.note_versions v
     where v.written_at > v_since
  ),
  readable as materialized (
    select n.id, n.member_id
      from touched t
      join public.notes n on n.id = t.note_id and n.hive_id = p_hive
     where (n.member_id = v_me or not n.quarantined)
       and public._can_read_note(n)
  ),
  w as materialized (
    select v.note_id, v.written_at, o.member_id,
           (v.written_by_agent is not null) as by_agent,
           case when o.member_id = v_me then v.written_by_agent end as agent_id
      from public.note_versions v
      join readable o on o.id = v.note_id
     where v.written_at > v_since
  )
  select
    (select coalesce(jsonb_object_agg(c.note_id, c.n), '{}'::jsonb)
       from (select w.note_id, count(*) as n
               from w where w.written_at > v_day
              group by w.note_id) c),
    (select coalesce(jsonb_agg(jsonb_build_object(
              'note_id', r.note_id,
              'at', r.written_at,
              'member_id', r.member_id,
              'by_agent', r.by_agent,
              'agent_id', r.agent_id
            ) order by r.written_at desc, r.note_id), '[]'::jsonb)
       from (select * from w
              order by w.written_at desc, w.note_id
              limit 50) r),
    (select coalesce(jsonb_agg(jsonb_build_object(
              'note_id', d.note_id,
              'day', to_char(d.day, 'YYYY-MM-DD'),
              'count', d.n
            ) order by d.day desc, d.note_id), '[]'::jsonb)
       from (select w.note_id,
                    (w.written_at at time zone 'utc')::date as day,
                    count(*) as n
               from w
              group by w.note_id, (w.written_at at time zone 'utc')::date) d)
    into v_counts, v_recent, v_days;

  return jsonb_build_object(
    'counts', v_counts,
    'recent', v_recent,
    'days', v_days);
end
$$;

revoke all on function
  public.map_writes(uuid)
from public, anon;
grant execute on function
  public.map_writes(uuid)
to authenticated;
```

- [ ] **Step 4: Run the tests**

Run: `node --test tests/sharing-rules.test.mjs 2>&1 | tail -30`
Expected: all pass, including "every function refuses an app pass except connector_login".

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/*_map_writes.sql tests/sharing-rules.test.mjs
git commit -m "feat(db): map_writes, write history of the notes a person can read

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

## Task B2: Load writes beside the graph

**Files:**

- Modify: `web/src/app/load-map.ts`
- Test: `web/src/app/load-map.test.ts`

**Interfaces:**

- Consumes: `MapWrites`, `EMPTY_WRITES` from `web/src/map/types.ts` (Task 0).
- Produces: `MapLoad`'s ok state becomes
  `{ state: "ok"; payload: MapPayload; writes: MapWrites }`.

- [ ] **Step 1: Write the failing tests**

In `web/src/app/load-map.test.ts` make the stub answer by function name. Replace the `rpc` lines
of `stub` with:

```ts
const rpc = vi.fn(async (name: string) =>
  name === "map_writes"
    ? (opts.writes ?? { data: null, error: null })
    : (opts.rpc ?? { data: null, error: null }),
);
```

and add `writes?: Res` to the `opts` type. Add `import { EMPTY_WRITES } from "../map/types";`.
In the first test replace the `expect(out)` line and the two `rpc` call assertions with:

```ts
expect(out).toEqual({ state: "ok", payload, writes: EMPTY_WRITES });
expect(t.rpc).toHaveBeenCalledTimes(2);
expect(t.rpc).toHaveBeenCalledWith("map_graph", { p_hive: HIVE });
expect(t.rpc).toHaveBeenCalledWith("map_writes", { p_hive: HIVE });
```

and rename it "…with one bounded query, one map_graph call and one map_writes call". Add:

```ts
it("passes the write history through", async () => {
  const writes = {
    counts: { n1: 3 },
    recent: [
      {
        note_id: "n1",
        at: "2026-12-15T10:00:00Z",
        member_id: MEMBER,
        by_agent: true,
        agent_id: null,
      },
    ],
    days: [{ note_id: "n1", day: "2026-12-15", count: 3 }],
  };
  const t = stub({
    own: { data: [OWN], error: null },
    rpc: { data: payload, error: null },
    writes: { data: writes, error: null },
  });
  expect(await loadMap(t.db)).toEqual({ state: "ok", payload, writes });
});

it("still loads the map when map_writes fails, with no write history", async () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  const t = stub({
    own: { data: [OWN], error: null },
    rpc: { data: payload, error: null },
    writes: {
      data: null,
      error: { message: "no such function", code: "42883" },
    },
  });
  expect(await loadMap(t.db)).toEqual({
    state: "ok",
    payload,
    writes: EMPTY_WRITES,
  });
  expect(spy).toHaveBeenCalledWith(
    "map_writes failed",
    "42883",
    "no such function",
  );
  spy.mockRestore();
});

it("treats a malformed answer as no write history", async () => {
  const t = stub({
    own: { data: [OWN], error: null },
    rpc: { data: payload, error: null },
    writes: { data: { counts: "x" }, error: null },
  });
  const out = await loadMap(t.db);
  expect(out.state === "ok" && out.writes).toEqual(EMPTY_WRITES);
});
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm --filter @hive-mind/web exec vitest run src/app/load-map.test.ts`
Expected: FAIL (`writes` missing; `rpc` called once).

- [ ] **Step 3: Implement**

Replace `web/src/app/load-map.ts` from the `MapLoad` type down with:

```ts
export type MapLoad =
  | { state: "ok"; payload: MapPayload; writes: MapWrites }
  | { state: "no-hive" }
  | { state: "error" };

/** The answer as `MapWrites`, or nothing when it does not have the three parts. */
function asWrites(data: unknown): MapWrites {
  const d = data as Partial<MapWrites> | null;
  return d &&
    typeof d.counts === "object" &&
    d.counts !== null &&
    Array.isArray(d.recent) &&
    Array.isArray(d.days)
    ? (d as MapWrites)
    : EMPTY_WRITES;
}

// The caller's own hive (the one of their oldest membership), then the map and its write
// history for it, asked together. One bounded query and two function calls. Only an error's
// code and message are logged, never a payload. A database from before map_writes, or a failed
// call, gives a map with no write history; only map_graph failing is an error.
export async function loadMap(
  db: Pick<SupabaseClient, "from" | "rpc" | "auth">,
): Promise<MapLoad> {
  const hive = await ownHive(db);
  if (hive === "error") return { state: "error" };
  if (hive === null) return { state: "no-hive" };

  const [graph, writes] = await Promise.all([
    db.rpc("map_graph", { p_hive: hive.id }),
    db.rpc("map_writes", { p_hive: hive.id }),
  ]);
  if (graph.error || !graph.data) {
    if (graph.error) {
      console.error("map_graph failed", graph.error.code, graph.error.message);
    }
    return { state: "error" };
  }
  if (writes.error) {
    console.error("map_writes failed", writes.error.code, writes.error.message);
  }
  return {
    state: "ok",
    payload: graph.data as MapPayload,
    writes: writes.error ? EMPTY_WRITES : asWrites(writes.data),
  };
}
```

and change the type import to
`import { EMPTY_WRITES, type MapPayload, type MapWrites } from "../map/types";`.

- [ ] **Step 4: Run, gates, commit, finish**

Run: `pnpm --filter @hive-mind/web exec vitest run src/app`
Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
Expected: all pass. `(map)/page.tsx` does not read `writes` yet; the join step passes it on.

```bash
git add web/src/app/load-map.ts web/src/app/load-map.test.ts
git commit -m "feat(map): load the write history beside the graph

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
scripts/finish-task.sh
```

The hosted database is not changed here. Applying the migration to it is Danijel's step in the
join (Task J1, Step 5).

---

# Track C — Ring (`scripts/start-task.sh instrument-ring`, after Track A has merged)

Tasks C1, C2 and C4 create or change disjoint files and have no dependency on each other: run
them as three parallel subagents in this worktree. C3 needs C1 and C2. C5 needs C4. C6 needs all
of them. C7 is last.

## Task C1: Write marks, feed rows and the freshness grid

**Files:**

- Create: `web/src/map/writes.ts`
- Test: `web/src/map/writes.test.ts`

**Interfaces:**

- Consumes: `MapModel`, `MapPayload`, `MapWrites` from `./types`.
- Produces:
  - `SPIKE_CAP = 12`, `HOT_MS = 3_600_000`
  - `spikeOf(count: number): number` (0 to 1)
  - `type WriteMarks = { spike: Float32Array; hot: Uint8Array }`, one entry per model node
  - `writeMarks(model: MapModel, writes: MapWrites, now: number): WriteMarks`
  - `busiestGroup(model: MapModel, writes: MapWrites): number | null`
  - `type FeedRow = { key: string; node: number; at: number; who: string; where: string; hot: boolean }`
  - `feedRows(model: MapModel, writes: MapWrites, now: number, limit?: number): FeedRow[]`
  - `type FreshGrid = { groups: string[]; days: number; cells: Float32Array; hot: Uint8Array }`
  - `freshGrid(model: MapModel, writes: MapWrites, now: number, days?: number): FreshGrid`
  - `fixtureWrites(payload: MapPayload, now: number): MapWrites`

- [ ] **Step 1: Write the failing test**

Create `web/src/map/writes.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { fixturePayload } from "./fixture";
import { buildModel } from "./graph";
import { EMPTY_WRITES, type MapWrites } from "./types";
import {
  busiestGroup,
  feedRows,
  fixtureWrites,
  freshGrid,
  spikeOf,
  writeMarks,
} from "./writes";

const NOW = Date.UTC(2026, 11, 15, 12);
const payload = fixturePayload(NOW);
const model = buildModel(payload);
const note = (locked: boolean) =>
  model.nodes.find((n) => n.kind === "note" && n.locked === locked)!;

describe("spikeOf", () => {
  it("is 0 for no writes, grows with the count and stops at 1", () => {
    expect(spikeOf(0)).toBe(0);
    expect(spikeOf(1)).toBeGreaterThan(0);
    expect(spikeOf(4)).toBeGreaterThan(spikeOf(1));
    expect(spikeOf(12)).toBe(1);
    expect(spikeOf(500)).toBe(1);
  });
});

describe("writeMarks", () => {
  const open = note(false);
  const writes: MapWrites = {
    counts: { [open.id!]: 4 },
    recent: [
      {
        note_id: open.id!,
        at: new Date(NOW - 60_000).toISOString(),
        member_id: open.member!,
        by_agent: true,
        agent_id: null,
      },
    ],
    days: [],
  };

  it("gives a written note a spike and marks it hot within the hour", () => {
    const m = writeMarks(model, writes, NOW);
    expect(m.spike[open.i]).toBeCloseTo(spikeOf(4));
    expect(m.hot[open.i]).toBe(1);
    expect(writeMarks(model, writes, NOW + 2 * 3_600_000).hot[open.i]).toBe(0);
  });

  it("gives a note you cannot read no spike, whatever the answer says", () => {
    const shut = note(true);
    const leaked = { ...writes, counts: { [shut.id!]: 9 } };
    const m = writeMarks(model, leaked, NOW);
    expect(m.spike[shut.i]).toBe(0);
    expect(m.hot[shut.i]).toBe(0);
  });

  it("is all zero with no write history", () => {
    const m = writeMarks(model, EMPTY_WRITES, NOW);
    expect(m.spike.every((v) => v === 0)).toBe(true);
    expect(m.spike).toHaveLength(model.nodes.length);
  });
});

describe("busiestGroup", () => {
  it("is the group with the most writes in the last 24 hours", () => {
    const open = note(false);
    expect(
      busiestGroup(model, { ...EMPTY_WRITES, counts: { [open.id!]: 2 } }),
    ).toBe(open.topic);
  });
  it("falls back to the group of the most recently changed note", () => {
    const newest = model.nodes
      .filter((n) => n.kind === "note")
      .sort((a, b) => b.updatedAt - a.updatedAt)[0]!;
    expect(busiestGroup(model, EMPTY_WRITES)).toBe(newest.topic);
  });
});

describe("feedRows", () => {
  const writes = fixtureWrites(payload, NOW);
  it("lists the newest writes first, with who and where", () => {
    const rows = feedRows(model, writes, NOW, 6);
    expect(rows).toHaveLength(6);
    for (let i = 1; i < rows.length; i++)
      expect(rows[i]!.at).toBeLessThanOrEqual(rows[i - 1]!.at);
    expect(rows[0]!.where).toContain(" / ");
    expect(rows[0]!.who.length).toBeGreaterThan(0);
  });
  it("skips a write to a note that is not on the map", () => {
    const stray = {
      ...EMPTY_WRITES,
      recent: [
        {
          note_id: "nope",
          at: new Date(NOW).toISOString(),
          member_id: "m",
          by_agent: false,
          agent_id: null,
        },
      ],
    };
    expect(feedRows(model, stray, NOW)).toEqual([]);
  });
});

describe("freshGrid", () => {
  it("has one row per group and one column per day, today last", () => {
    const open = note(false);
    const today = new Date(NOW).toISOString().slice(0, 10);
    const g = freshGrid(
      model,
      { ...EMPTY_WRITES, days: [{ note_id: open.id!, day: today, count: 5 }] },
      NOW,
    );
    expect(g.groups).toEqual(model.topics.map((t) => t.name));
    expect(g.days).toBe(28);
    expect(g.cells).toHaveLength(g.groups.length * 28);
    expect(g.cells[open.topic * 28 + 27]).toBe(1);
    expect(g.cells.filter((v) => v > 0)).toHaveLength(1);
  });
});

describe("fixtureWrites", () => {
  it("is deterministic and never names a locked note", () => {
    const a = fixtureWrites(payload, NOW);
    expect(fixtureWrites(payload, NOW)).toEqual(a);
    const locked = new Set(
      payload.nodes.filter((n) => n.locked).map((n) => n.id),
    );
    for (const id of Object.keys(a.counts)) expect(locked.has(id)).toBe(false);
    for (const r of a.recent) expect(locked.has(r.note_id)).toBe(false);
    expect(a.recent.length).toBeLessThanOrEqual(50);
    expect(Object.keys(a.counts).length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run to see it fail**

Run: `pnpm --filter @hive-mind/web exec vitest run src/map/writes.test.ts`
Expected: FAIL (cannot find `./writes`).

- [ ] **Step 3: Implement**

Create `web/src/map/writes.ts`:

```ts
// What the map draws from the write history (`map_writes`): a spike per note, which notes are
// being written to now, the feed, and the freshness grid. Pure; the database has already left
// out every note the viewer cannot read, and a locked node is skipped here as well.
import type { MapModel, MapPayload, MapWrites } from "./types";

/** The number of writes in 24 hours at which a spike is full length. */
export const SPIKE_CAP = 12;
/** A note written to within this long is "hot": it takes the accent. */
export const HOT_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** A spike's length, 0 to 1. The square root keeps one write visible next to twelve. */
export function spikeOf(count: number): number {
  if (!(count > 0)) return 0;
  return Math.min(1, Math.sqrt(count / SPIKE_CAP));
}

export type WriteMarks = {
  /** Per model node: spike length, 0 to 1. Notes only. */
  spike: Float32Array;
  /** Per model node: 1 when written to in the last hour. */
  hot: Uint8Array;
};

export function writeMarks(
  model: MapModel,
  writes: MapWrites,
  now: number,
): WriteMarks {
  const spike = new Float32Array(model.nodes.length);
  const hot = new Uint8Array(model.nodes.length);
  const last = new Map<string, number>();
  for (const r of writes.recent) {
    const t = Date.parse(r.at);
    if (Number.isFinite(t) && t > (last.get(r.note_id) ?? 0))
      last.set(r.note_id, t);
  }
  for (const n of model.nodes) {
    if (n.kind !== "note" || n.id === null || n.locked) continue;
    const count = writes.counts[n.id] ?? 0;
    spike[n.i] = spikeOf(count);
    // The feed holds only the 50 newest writes; a written note outside it goes by its last change.
    const at = Math.max(last.get(n.id) ?? 0, count > 0 ? n.updatedAt : 0);
    hot[n.i] = at > 0 && now - at <= HOT_MS ? 1 : 0;
  }
  return { spike, hot };
}

/** The group written to most in the last 24 hours; with no writes, the newest note's group. */
export function busiestGroup(
  model: MapModel,
  writes: MapWrites,
): number | null {
  const sum = new Array<number>(model.topics.length).fill(0);
  let newest: { at: number; topic: number } | null = null;
  for (const n of model.nodes) {
    if (n.kind !== "note" || n.topic < 0) continue;
    if (!newest || n.updatedAt > newest.at)
      newest = { at: n.updatedAt, topic: n.topic };
    if (n.id !== null && !n.locked) sum[n.topic]! += writes.counts[n.id] ?? 0;
  }
  let best = -1;
  sum.forEach((v, t) => {
    if (v > 0 && (best < 0 || v > sum[best]!)) best = t;
  });
  return best >= 0 ? best : (newest?.topic ?? null);
}

export type FeedRow = {
  key: string;
  node: number;
  at: number;
  who: string;
  where: string;
  hot: boolean;
};

export function feedRows(
  model: MapModel,
  writes: MapWrites,
  now: number,
  limit = 6,
): FeedRow[] {
  const byId = new Map<string, number>();
  for (const n of model.nodes) if (n.id !== null) byId.set(n.id, n.i);
  const member = new Map(model.members.map((m) => [m.id, m.name]));
  const out: FeedRow[] = [];
  for (const r of writes.recent) {
    if (out.length >= limit) break;
    const i = byId.get(r.note_id);
    const n = i === undefined ? undefined : model.nodes[i];
    if (!n || n.kind !== "note" || n.locked) continue;
    const at = Date.parse(r.at);
    const owner = member.get(r.member_id) ?? "Someone";
    const agent = r.agent_id === null ? undefined : byId.get(r.agent_id);
    const who =
      agent !== undefined
        ? model.nodes[agent]!.title
        : r.by_agent
          ? `${owner}'s agent`
          : owner;
    out.push({
      key: `${r.note_id}:${r.at}`,
      node: n.i,
      at,
      who,
      where: `${model.topics[n.topic]?.name ?? "Notes"} / ${n.title}`,
      hot: now - at <= HOT_MS,
    });
  }
  return out;
}

export type FreshGrid = {
  groups: string[];
  days: number;
  /** groups x days, row by row, today in the last column; 0 to 1 against the busiest cell. */
  cells: Float32Array;
  /** 1 where the cell is today's and its group has a write in the last hour's day. */
  hot: Uint8Array;
};

export function freshGrid(
  model: MapModel,
  writes: MapWrites,
  now: number,
  days = 28,
): FreshGrid {
  const groups = model.topics.map((t) => t.name);
  const cells = new Float32Array(groups.length * days);
  const hot = new Uint8Array(groups.length * days);
  const topicOf = new Map<string, number>();
  for (const n of model.nodes)
    if (n.kind === "note" && n.id !== null && !n.locked && n.topic >= 0)
      topicOf.set(n.id, n.topic);
  const today = Math.floor(now / DAY_MS);
  let max = 0;
  for (const d of writes.days) {
    const t = topicOf.get(d.note_id);
    if (t === undefined) continue;
    const back = today - Math.floor(Date.parse(`${d.day}T00:00:00Z`) / DAY_MS);
    if (!(back >= 0 && back < days)) continue;
    const at = t * days + (days - 1 - back);
    cells[at]! += d.count;
    if (back === 0) hot[at] = 1;
    if (cells[at]! > max) max = cells[at]!;
  }
  if (max > 0) for (let i = 0; i < cells.length; i++) cells[i]! /= max;
  return { groups, days, cells, hot };
}

/** A small stable number from an id, for the sample data. */
function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++)
    h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Sample write history for the fixture hive: the development map and the tests. */
export function fixtureWrites(payload: MapPayload, now: number): MapWrites {
  const counts: Record<string, number> = {};
  const recent: MapWrites["recent"] = [];
  const days: MapWrites["days"] = [];
  for (const n of payload.nodes) {
    if (n.kind !== "note" || n.locked) continue;
    const at = Date.parse(n.updated_at);
    const age = now - at;
    const h = hash(n.id);
    if (age >= 0 && age < DAY_MS) counts[n.id] = 1 + (h % 7);
    if (age >= 0 && age < 28 * DAY_MS)
      days.push({
        note_id: n.id,
        day: new Date(at).toISOString().slice(0, 10),
        count: 1 + (h % 3),
      });
    recent.push({
      note_id: n.id,
      at: n.updated_at,
      member_id: n.member_id,
      by_agent: n.by_agent === true,
      agent_id: n.agent_id,
    });
  }
  recent.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return { counts, recent: recent.slice(0, 50), days };
}
```

- [ ] **Step 4: Run and commit**

Run: `pnpm --filter @hive-mind/web exec vitest run src/map/writes.test.ts`
Expected: PASS.

```bash
git add web/src/map/writes.ts web/src/map/writes.test.ts
git commit -m "feat(map): spikes, hot notes, feed rows and the freshness grid from write history

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

## Task C2: The rim layout

**Files:**

- Create: `web/src/map/rim.ts`
- Modify: `web/src/map/layouts.ts` (export `parts` and `byFreshness`; `layout("rings")`)
- Test: `web/src/map/rim.test.ts`, `web/src/map/layouts.test.ts` (one assertion)

**Interfaces:**

- Consumes: `parts(model)` giving `{ hubs: number[]; items: number[][]; agents: number[];
sec: { a0: number; w: number; mid: number }[] }` and `byFreshness(model, list)` from
  `./layouts`.
- Produces:
  - `RIM = { CX: 500, CY: 380, R: 200, BAND: 54, SPIKE: 84, HUB: 186, AGENT: 64, LABEL: 354 }`
  - `type RimLayout = { pos: [number, number][]; angle: Float32Array; lane: Uint8Array;
lanes: number; sectors: { a0: number; a1: number; mid: number; step: number }[];
order: number[][]; labels: RingsLayout["labels"] }`
  - `rimLayout(model: MapModel): RimLayout`
  - `layout("rings", model, now)` returns `rimLayout(model).pos`.

- [ ] **Step 1: Write the failing test**

Create `web/src/map/rim.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { fixturePayload } from "./fixture";
import { buildModel } from "./graph";
import { layout } from "./layouts";
import { RIM, rimLayout } from "./rim";

const NOW = Date.UTC(2026, 11, 15, 12);
const model = buildModel(fixturePayload(NOW));
const rim = rimLayout(model);
const dist = (i: number) =>
  Math.hypot(rim.pos[i]![0] - RIM.CX, rim.pos[i]![1] - RIM.CY);

describe("rimLayout", () => {
  it("puts every note and file inside the band, in its group's sector", () => {
    for (const n of model.nodes) {
      if (n.kind !== "note" && n.kind !== "file") continue;
      expect(dist(n.i)).toBeGreaterThanOrEqual(RIM.R);
      expect(dist(n.i)).toBeLessThanOrEqual(RIM.R + RIM.BAND);
      const s = rim.sectors[n.topic]!;
      expect(rim.angle[n.i]).toBeGreaterThanOrEqual(s.a0);
      expect(rim.angle[n.i]).toBeLessThanOrEqual(s.a1);
    }
  });

  it("orders a sector newest first, with files after the notes", () => {
    for (const list of rim.order) {
      const kinds = list.map((i) => model.nodes[i]!.kind);
      const firstFile = kinds.indexOf("file");
      if (firstFile >= 0)
        expect(kinds.slice(firstFile).every((k) => k === "file")).toBe(true);
      const notes = list.filter((i) => model.nodes[i]!.kind === "note");
      for (let j = 1; j < notes.length; j++)
        expect(model.nodes[notes[j]!]!.updatedAt).toBeLessThanOrEqual(
          model.nodes[notes[j - 1]!]!.updatedAt,
        );
      for (let j = 1; j < list.length; j++)
        expect(rim.angle[list[j]!]).toBeGreaterThanOrEqual(
          rim.angle[list[j - 1]!]!,
        );
    }
  });

  it("uses one lane for a small hive and several, at most six, for 5,000 items", () => {
    expect(rim.lanes).toBe(1);
    const big = rimLayout(buildModel(fixturePayload(NOW, { items: 5000 })));
    expect(big.lanes).toBeGreaterThan(1);
    expect(big.lanes).toBeLessThanOrEqual(6);
  });

  it("keeps the index at the centre, hubs inside the rim and agents round the index", () => {
    expect(rim.pos[0]).toEqual([RIM.CX, RIM.CY]);
    for (const n of model.nodes) {
      if (n.kind === "hub") expect(dist(n.i)).toBeCloseTo(RIM.HUB);
      if (n.kind === "agent") expect(dist(n.i)).toBeCloseTo(RIM.AGENT);
    }
  });

  it("names every group once, with its count, on one circle inside the box", () => {
    expect(rim.labels).toHaveLength(model.topics.length);
    rim.labels.forEach((l, t) => {
      expect(l.text).toBe(`${model.topics[t]!.name} · ${rim.order[t]!.length}`);
      expect(Math.hypot(l.x - RIM.CX, l.y - RIM.CY)).toBeCloseTo(RIM.LABEL);
      expect(l.y).toBeGreaterThanOrEqual(0);
      expect(l.y).toBeLessThanOrEqual(760);
    });
  });

  it("is what the rings layout returns", () => {
    expect(layout("rings", model, NOW)).toEqual(rim.pos);
  });

  it("gives an empty hive only its index", () => {
    const empty = rimLayout(
      buildModel({
        members: [],
        agents: [],
        nodes: [],
        links: [],
        truncated: false,
      }),
    );
    expect(empty.pos).toEqual([[RIM.CX, RIM.CY]]);
    expect(empty.lanes).toBe(1);
  });
});
```

- [ ] **Step 2: Run to see it fail**

Run: `pnpm --filter @hive-mind/web exec vitest run src/map/rim.test.ts`
Expected: FAIL (cannot find `./rim`).

- [ ] **Step 3: Implement**

In `web/src/map/layouts.ts`: put `export` in front of `function parts` (line 35), `type Parts`,
`type Sector` and `function byFreshness` (line 114). In `layout()` (line 291) the `"rings"`
branch returns `rimLayout(model).pos` (import `rimLayout` from `./rim`). `ringsLayout` itself
stays: Orbit's cache still uses it.

Create `web/src/map/rim.ts`:

```ts
// The instrument ring's geometry: every note and file has a slot on a band (the rim) inside its
// group's sector, newest first; the group's hub sits on the band's inner edge, the agents on a
// small circle round the index, the group names on one circle outside the spikes. Pure.
import { byFreshness, parts, type RingsLayout } from "./layouts";
import type { MapModel } from "./types";

export const RIM = {
  CX: 500,
  CY: 380,
  /** The band's inner radius. */
  R: 200,
  /** The band's width. */
  BAND: 54,
  /** A full-length spike. */
  SPIKE: 84,
  HUB: 186,
  AGENT: 64,
  /** The circle the group names sit on. */
  LABEL: 354,
} as const;

/** Neighbours in one lane are at least this far apart (box units) along the band's middle. */
const MIN_STEP = 3;
const MAX_LANES = 6;
const NAME_MAX = 44;
const TAU = Math.PI * 2;

export type RimLayout = {
  pos: [number, number][];
  /** Per node: its angle in radians. NaN for the index and the agents. */
  angle: Float32Array;
  /** Per node: its lane, 0 the innermost. 0 for everything that is not a note or a file. */
  lane: Uint8Array;
  /** How many lanes the band is cut into: 1 unless the hive is too big for one. */
  lanes: number;
  /** Per group: its sector and the angle between neighbouring slots. */
  sectors: { a0: number; a1: number; mid: number; step: number }[];
  /** Per group: its notes and files in slot order (newest note first, files last). */
  order: number[][];
  labels: RingsLayout["labels"];
};

const polar = (r: number, a: number): [number, number] => [
  RIM.CX + r * Math.cos(a),
  RIM.CY + r * Math.sin(a),
];

const cut = (name: string) =>
  name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1).trimEnd()}…` : name;

export function rimLayout(model: MapModel): RimLayout {
  const p = parts(model);
  const count = model.nodes.length;
  const pos: [number, number][] = Array.from({ length: count }, () => [
    RIM.CX,
    RIM.CY,
  ]);
  const angle = new Float32Array(count).fill(NaN);
  const lane = new Uint8Array(count);

  // The tightest sector decides the lanes for the whole ring, so every band looks alike.
  const middle = RIM.R + RIM.BAND / 2;
  let tight = Infinity;
  p.items.forEach((list, t) => {
    if (list.length > 0)
      tight = Math.min(tight, (p.sec[t]!.w * middle) / list.length);
  });
  const lanes =
    tight === Infinity
      ? 1
      : Math.max(1, Math.min(MAX_LANES, Math.ceil(MIN_STEP / tight)));

  const order: number[][] = [];
  const sectors: RimLayout["sectors"] = [];
  const labels: RimLayout["labels"] = [];
  p.items.forEach((list, t) => {
    const s = p.sec[t]!;
    const notes = byFreshness(
      model,
      list.filter((i) => model.nodes[i]!.kind === "note"),
    );
    const files = byFreshness(
      model,
      list.filter((i) => model.nodes[i]!.kind === "file"),
    );
    const ordered = [...notes, ...files];
    const slots = Math.max(1, Math.ceil(ordered.length / lanes));
    const step = s.w / slots;
    ordered.forEach((i, j) => {
      const a = s.a0 + (Math.floor(j / lanes) + 0.5) * step;
      const l = j % lanes;
      angle[i] = a;
      lane[i] = l;
      pos[i] = polar(RIM.R + (RIM.BAND * (l + 0.5)) / lanes, a);
    });
    const hub = p.hubs[t]!;
    angle[hub] = s.mid;
    pos[hub] = polar(RIM.HUB, s.mid);
    order.push(ordered);
    sectors.push({ a0: s.a0, a1: s.a0 + s.w, mid: s.mid, step });
    const [x, y] = polar(RIM.LABEL, s.mid);
    const c = Math.cos(s.mid);
    labels.push({
      text: `${cut(model.topics[t]!.name)} · ${ordered.length}`,
      x,
      y,
      align: c > 0.25 ? "left" : c < -0.25 ? "right" : "centre",
    });
  });

  p.agents.forEach((i, j) => {
    pos[i] = polar(RIM.AGENT, -TAU / 4 + (j * TAU) / p.agents.length);
  });
  return { pos, angle, lane, lanes, sectors, order, labels };
}
```

In `web/src/map/layouts.test.ts` change the assertion `layout("rings") === ringsLayout().pos` to
compare with `rimLayout(model).pos` (import it), and leave the `ringsLayout` tests as they are.

- [ ] **Step 4: Run and commit**

Run: `pnpm --filter @hive-mind/web exec vitest run src/map/rim.test.ts src/map/layouts.test.ts`
Expected: PASS.

```bash
git add web/src/map/rim.ts web/src/map/rim.test.ts web/src/map/layouts.ts web/src/map/layouts.test.ts
git commit -m "feat(map): the rim layout, a slot on the band for every note

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

## Task C4: Camera insets and the zoom line

**Files:**

- Modify: `web/src/map/camera.ts`, `web/src/map/useCamera.ts`
- Create: `web/src/map/zoomState.ts`
- Test: `web/src/map/camera.test.ts`, `web/src/map/zoomState.test.ts`

**Interfaces:**

- Produces:
  - `type Inset = { top: number; right: number; bottom: number; left: number }`, `NO_INSET`
  - `type StageSize = { sw; sh; w; h; inset?: Inset }`, `sizeOf(sw, sh, inset?): StageSize`
  - `fit(w, h, sw, sh, inset?)`, `frame(points, w, h, sw, sh, inset?, kMin?)`, `keepView(c, a, b)`
    (now honouring `a.inset` and `b.inset`)
  - `CameraApi` gains `setInset(inset: Inset): void` and `frameOn(points, kMin?: number): void`
  - `ZOOM_IN_K = 1.8`, `zoomedIn(view: View, k: number): boolean`

- [ ] **Step 1: Write the failing tests**

Append to `web/src/map/camera.test.ts` (extend its import with `NO_INSET`, `sizeOf`):

```ts
describe("insets", () => {
  const inset = { top: 100, right: 0, bottom: 300, left: 200 };

  it("fits the box into what the insets leave free, centred there", () => {
    const z = sizeOf(1400, 1000, inset);
    // Free area 1200 x 600: the box is height-bound, 600 / 760.
    expect(z.h).toBeCloseTo(600);
    expect(z.w).toBeCloseTo((1000 * 600) / 760);
    const c = fit(z.w, z.h, z.sw, z.sh, inset);
    expect(c.k).toBe(1);
    expect(c.tx).toBeCloseTo(200 + (1200 - z.w) / 2);
    expect(c.ty).toBeCloseTo(100);
  });

  it("is the old fit with no inset", () => {
    const z = sizeOf(1000, 760);
    expect(fit(z.w, z.h, z.sw, z.sh)).toEqual(
      fit(z.w, z.h, z.sw, z.sh, NO_INSET),
    );
    expect(fit(z.w, z.h, z.sw, z.sh)).toEqual({ k: 1, tx: 0, ty: 0 });
  });

  it("keeps a fitted camera fitted when the insets change", () => {
    const a = sizeOf(1400, 1000);
    const b = sizeOf(1400, 1000, inset);
    expect(keepView(fit(a.w, a.h, a.sw, a.sh), a, b)).toEqual(
      fit(b.w, b.h, b.sw, b.sh, inset),
    );
  });

  it("keeps the same map point at the centre of the free area when zoomed", () => {
    const a = sizeOf(1400, 1000);
    const b = sizeOf(1400, 1000, inset);
    const c = zoomAt(fit(a.w, a.h, a.sw, a.sh), 2, 700, 500);
    const d = keepView(c, a, b);
    expect(d.k).toBeCloseTo(2);
    // The box's centre was at the stage's centre; it is now at the free area's centre.
    const [x, y] = toScreen(d, 500, 380, b.w, b.h);
    expect(x).toBeCloseTo(200 + 600);
    expect(y).toBeCloseTo(100 + 300);
  });

  it("frames points in the free area and never below the floor it is given", () => {
    const z = sizeOf(1400, 1000, inset);
    const wide: [number, number][] = [
      [0, 0],
      [1000, 760],
    ];
    expect(frame(wide, z.w, z.h, z.sw, z.sh, inset).k).toBe(1);
    expect(frame(wide, z.w, z.h, z.sw, z.sh, inset, 1.8).k).toBe(1.8);
    const c = frame([[500, 380]], z.w, z.h, z.sw, z.sh, inset);
    const [x, y] = toScreen(c, 500, 380, z.w, z.h);
    expect(x).toBeCloseTo(800);
    expect(y).toBeCloseTo(400);
  });
});
```

Create `web/src/map/zoomState.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { ZOOM_IN_K, zoomedIn } from "./zoomState";

describe("zoomedIn", () => {
  it("is the 180% line, in Rings only", () => {
    expect(ZOOM_IN_K).toBe(1.8);
    expect(zoomedIn("rings", 1.79)).toBe(false);
    expect(zoomedIn("rings", 1.8)).toBe(true);
    expect(zoomedIn("rings", 3)).toBe(true);
    expect(zoomedIn("timeline", 3)).toBe(false);
    expect(zoomedIn("orbit", 3)).toBe(false);
  });
});
```

- [ ] **Step 2: Run to see them fail**

Run: `pnpm --filter @hive-mind/web exec vitest run src/map/camera.test.ts src/map/zoomState.test.ts`
Expected: FAIL (`sizeOf` is not exported; `./zoomState` not found).

- [ ] **Step 3: Implement the maths**

In `web/src/map/camera.ts` replace `fit`, the `StageSize` type, `keepView` and `frame` with:

```ts
/** What covers the stage's edges (the rail, the bars, the panels), in css px. */
export type Inset = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};
export const NO_INSET: Inset = { top: 0, right: 0, bottom: 0, left: 0 };

/** A stage in css px, and the 1000 x 760 box fitted at k = 1 into what its inset leaves free. */
export type StageSize = {
  sw: number;
  sh: number;
  w: number;
  h: number;
  inset?: Inset;
};

export function sizeOf(
  sw: number,
  sh: number,
  inset: Inset = NO_INSET,
): StageSize {
  const aw = Math.max(1, sw - inset.left - inset.right);
  const ah = Math.max(1, sh - inset.top - inset.bottom);
  const s0 = Math.min(aw / 1000, ah / 760);
  return { sw, sh, w: 1000 * s0, h: 760 * s0, inset };
}

/** The centre of the free area. */
function centre(sw: number, sh: number, i: Inset): [number, number] {
  return [
    i.left + (sw - i.left - i.right) / 2,
    i.top + (sh - i.top - i.bottom) / 2,
  ];
}

export function fit(
  w: number,
  h: number,
  sw: number,
  sh: number,
  inset: Inset = NO_INSET,
): Cam {
  const [cx, cy] = centre(sw, sh, inset);
  return { k: 1, tx: cx - w / 2, ty: cy - h / 2 };
}

/** How far (px, and in k) a camera may sit from the fit and still count as fitted. */
const FIT_PX = 1;
const FIT_K = 0.001;

/**
 * The camera after the stage, or what covers it, changes from `a` to `b`. A fitted camera stays
 * fitted. Any other view keeps its zoom relative to the fit (k: the box is refitted, so k = 1 is
 * always the fit) and keeps the same map point under the centre of the free area.
 */
export function keepView(c: Cam, a: StageSize, b: StageSize): Cam {
  const ib = b.inset ?? NO_INSET;
  const fb = fit(b.w, b.h, b.sw, b.sh, ib);
  if (a.w <= 0 || a.h <= 0) return fb;
  const ia = a.inset ?? NO_INSET;
  const fa = fit(a.w, a.h, a.sw, a.sh, ia);
  if (
    Math.abs(c.k - fa.k) < FIT_K &&
    Math.abs(c.tx - fa.tx) < FIT_PX &&
    Math.abs(c.ty - fa.ty) < FIT_PX
  )
    return fb;
  const [ax, ay] = centre(a.sw, a.sh, ia);
  const [bx, by] = centre(b.sw, b.sh, ib);
  // The centre as a share of the box (0..1 across, 0..1 down), then back out at the new size.
  const u = (ax - c.tx) / c.k / a.w;
  const v = (ay - c.ty) / c.k / a.h;
  const k = clampK(c.k);
  return { k, tx: bx - u * b.w * k, ty: by - v * b.h * k };
}

export function frame(
  points: [number, number][],
  w: number,
  h: number,
  sw: number,
  sh: number,
  inset: Inset = NO_INSET,
  kMin = 1,
): Cam {
  if (points.length === 0) return fit(w, h, sw, sh, inset);
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [px, py] of points) {
    const x = (px / 1000) * w;
    const y = (py / 760) * h;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const aw = Math.max(1, sw - inset.left - inset.right);
  const ah = Math.max(1, sh - inset.top - inset.bottom);
  const k = Math.max(
    kMin,
    Math.min(3, aw / (x1 - x0 + 120), ah / (y1 - y0 + 120)),
  );
  const [cx, cy] = centre(sw, sh, inset);
  return { k, tx: cx - ((x0 + x1) / 2) * k, ty: cy - ((y0 + y1) / 2) * k };
}
```

Keep the existing `toScreen` between them as it is.

Create `web/src/map/zoomState.ts`:

```ts
// The line between the map's two levels: at 180% and above, in Rings, the map is zoomed in and
// the panels are up. Below it, or in the other views, it is zoomed out.
import type { View } from "./types";

export const ZOOM_IN_K = 1.8;

export function zoomedIn(view: View, k: number): boolean {
  return view === "rings" && k >= ZOOM_IN_K - 1e-6;
}
```

- [ ] **Step 4: Thread the inset through the hook**

In `web/src/map/useCamera.ts`:

1. Import `NO_INSET`, `sizeOf`, `type Inset` from `./camera`.
2. Add inside the hook, beside `size`: `const inset = useRef<Inset>(NO_INSET);`
3. In `measure` replace the two lines that compute `s0` and `b` with
   `const b = sizeOf(sw, sh, inset.current);` and leave the rest.
4. In `api.current` replace `zoomBy`, `fitView` and `frameOn`, and add `setInset`:

```ts
    zoomBy(f) {
      const { sw, sh } = size.current;
      const i = inset.current;
      jump(
        zoomAt(
          cam.current,
          f,
          i.left + (sw - i.left - i.right) / 2,
          i.top + (sh - i.top - i.bottom) / 2,
        ),
      );
    },
    fitView() {
      const { w, h, sw, sh } = size.current;
      glideTo(fit(w, h, sw, sh, inset.current));
    },
    frameOn(points, kMin = 1) {
      const { w, h, sw, sh } = size.current;
      glideTo(frame(points, w, h, sw, sh, inset.current, kMin));
    },
    setInset(next) {
      const p = inset.current;
      if (
        p.top === next.top &&
        p.right === next.right &&
        p.bottom === next.bottom &&
        p.left === next.left
      )
        return;
      inset.current = next;
      const a = size.current;
      if (a.sw === 0) return;
      const b = sizeOf(a.sw, a.sh, next);
      size.current = b;
      glideTo(keepView(cam.current, a, b));
    },
```

5. In the `CameraApi` type (lines 27-35) change `frameOn(points: [number, number][]): void` to
   `frameOn(points: [number, number][], kMin?: number): void` and add
   `setInset(inset: Inset): void;`.

- [ ] **Step 5: Run and commit**

Run: `pnpm --filter @hive-mind/web exec vitest run src/map/camera.test.ts src/map/zoomState.test.ts`
Run: `pnpm --filter @hive-mind/web typecheck`
Expected: PASS; no type errors.

```bash
git add web/src/map/camera.ts web/src/map/camera.test.ts web/src/map/useCamera.ts \
  web/src/map/zoomState.ts web/src/map/zoomState.test.ts
git commit -m "feat(map): camera insets and the 180% zoom line

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

## Task C3: Drawing the instrument ring

**Files:**

- Create: `web/src/map/instrument.ts`
- Modify: `web/src/map/scene.ts`, `web/src/map/renderer.ts` (`FrameState`, `family`, `drawFrame`),
  `web/src/map/MapCanvas.tsx` (`landed`, `PULSE_VIEWS`)
- Test: `web/src/map/instrument.test.ts`, `web/src/map/scene.test.ts`,
  `web/src/map/renderer.test.ts`

**Interfaces:**

- Consumes: `RimLayout`, `RIM`, `rimLayout` (C2); `WriteMarks` (C1).
- Produces:
  - `Scene` gains `rim: RimLayout | null` and `marks: WriteMarks | null`.
  - `buildScene(model, view, pos, act, now, rim?: RimLayout | null, scale?: Scale | null,
marks?: WriteMarks | null): Scene` (the sixth parameter was a `RingsLayout`).
  - `FrameState` gains `landed?: boolean` (false while dots glide; undefined counts as landed).
  - `titleEvery(rim: RimLayout, group: number, s: number): number` (0 = no titles in this group)
  - `drawInstrument(ctx, dpr, scene, model, f, pal, font: string): Animating`

- [ ] **Step 1: Write the failing tests**

Create `web/src/map/instrument.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { fixturePayload } from "./fixture";
import { buildModel } from "./graph";
import { drawInstrument, titleEvery } from "./instrument";
import type { FrameState, Palette } from "./renderer";
import { rimLayout } from "./rim";
import { buildScene } from "./scene";
import { activity } from "./graph";
import { fixtureWrites, writeMarks } from "./writes";

// A stand-in for Path2D and for the 2D context: it records the text drawn and ignores the rest.
class FakePath {
  moveTo() {}
  lineTo() {}
  arc() {}
  closePath() {}
  quadraticCurveTo() {}
}
(globalThis as { Path2D?: unknown }).Path2D ??= FakePath;

function fake(w = 1000, h = 760) {
  const texts: string[] = [];
  const target: Record<string | symbol, unknown> = {
    canvas: { width: w, height: h },
    measureText: (t: string) => ({ width: t.length * 6 }),
    fillText: (t: string) => void texts.push(t),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const ctx = new Proxy(target, {
    get: (t, k) => (k in t ? t[k] : () => {}),
    set: (t, k, v) => {
      t[k] = v;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

const PAL: Palette = {
  hue: Array(8).fill("a"),
  fg: "a",
  fg2: "a",
  bg: "a",
  brand: "a",
  line: "a",
  lineHi: "a",
  edge: "a",
  accent: "a",
  fresh: Array(8).fill("a"),
  glow: "a",
  hub: "a",
  haloBlend: "lighter",
};

const NOW = Date.UTC(2026, 11, 15, 12);
function world(k = 1) {
  const payload = fixturePayload(NOW);
  const model = buildModel(payload);
  const rim = rimLayout(model);
  const marks = writeMarks(model, fixtureWrites(payload, NOW), NOW);
  const scene = buildScene(
    model,
    "rings",
    rim.pos,
    activity(model, NOW),
    NOW,
    rim,
    null,
    marks,
  );
  const f: FrameState = {
    view: "rings",
    cam: { k, tx: 0, ty: 0 },
    world: { w: 1000, h: 760 },
    pos: rim.pos,
    lit: model.nodes.map(() => true),
    soft: null,
    hot: null,
    sel: null,
    focusRing: null,
    labels: new Set(),
    pulses: [],
    time: 0,
    reducedMotion: true,
  };
  return { model, rim, scene, f };
}

describe("titleEvery", () => {
  it("writes every title when there is room, fewer when there is not, none with lanes", () => {
    const { rim } = world();
    const far = titleEvery(rim, 0, 1);
    const near = titleEvery(rim, 0, 6);
    expect(far).toBeGreaterThan(1);
    expect(near).toBe(1);
    expect(titleEvery({ ...rim, lanes: 3 }, 0, 6)).toBe(0);
  });
});

describe("drawInstrument", () => {
  it("writes group names and some note titles, and never the words of a locked note", () => {
    const { model, scene, f } = world();
    const { ctx, texts } = fake();
    expect(drawInstrument(ctx, 1, scene, model, f, PAL, "sans-serif")).toBe(
      false,
    );
    for (const g of scene.groupLabels) expect(texts).toContain(g.text);
    expect(texts.length).toBeGreaterThan(scene.groupLabels.length);
    expect(texts.some((t) => t.startsWith("Private"))).toBe(false);
  });

  it("writes more titles zoomed in than zoomed out", () => {
    const out = fake();
    const a = world(1);
    drawInstrument(out.ctx, 1, a.scene, a.model, a.f, PAL, "sans-serif");
    const inn = fake(4000, 3040);
    const b = world(4);
    drawInstrument(inn.ctx, 1, b.scene, b.model, b.f, PAL, "sans-serif");
    expect(inn.texts.length).toBeGreaterThan(out.texts.length);
  });

  it("hides the group names when Labels is off", () => {
    const { model, scene, f } = world();
    const { ctx, texts } = fake();
    drawInstrument(
      ctx,
      1,
      scene,
      model,
      { ...f, labelsOn: false },
      PAL,
      "sans-serif",
    );
    for (const g of scene.groupLabels) expect(texts).not.toContain(g.text);
  });

  it("always writes the title of the selected note", () => {
    const { model, scene, f } = world();
    const sel = model.nodes
      .filter((n) => n.kind === "note" && !n.locked)
      .at(-1)!;
    const { ctx, texts } = fake();
    drawInstrument(
      ctx,
      1,
      scene,
      model,
      { ...f, sel: sel.i },
      PAL,
      "sans-serif",
    );
    expect(texts.some((t) => sel.title.startsWith(t.replace("…", "")))).toBe(
      true,
    );
  });
});
```

In `web/src/map/scene.test.ts` replace the Rings-specific tests ("only root-to-hub spokes at
rest", "guides, dotScale and groupLabels come from the rings layout") with:

```ts
it("in Rings carries the rim and the write marks, and draws no spokes and no guide rings", () => {
  const rim = rimLayout(model);
  const marks = writeMarks(model, EMPTY_WRITES, NOW);
  const s = buildScene(model, "rings", rim.pos, act, NOW, rim, null, marks);
  expect(s.rim).toBe(rim);
  expect(s.marks).toBe(marks);
  expect(s.rest).toEqual([]);
  expect(s.guides.rings).toEqual([]);
  expect(s.groupLabels).toBe(rim.labels);
});

it("outside Rings carries no rim", () => {
  const pos = layout("timeline", model, NOW);
  expect(buildScene(model, "timeline", pos, act, NOW).rim).toBeNull();
});
```

Use the names that file already has for its model, activity and time; import `rimLayout`,
`writeMarks` and `EMPTY_WRITES`.

- [ ] **Step 2: Run to see them fail**

Run: `pnpm --filter @hive-mind/web exec vitest run src/map/instrument.test.ts src/map/scene.test.ts`
Expected: FAIL (cannot find `./instrument`; `rim` is not on `Scene`).

- [ ] **Step 3: The scene**

In `web/src/map/scene.ts`:

- Import `rimLayout, type RimLayout` from `./rim` and `type WriteMarks` from `./writes`; drop
  the `ringsLayout` import (keep the `RingsLayout` type import for `groupLabels`).
- Add to `Scene`:

```ts
/** Rings: where everything sits on the rim. Null in the other views. */
rim: RimLayout | null;
/** Rings: spike length and "written to now" per node, from the write history. */
marks: WriteMarks | null;
```

- Change `buildScene`'s sixth parameter to `rim?: RimLayout | null, // given in Rings` and add
  an eighth, `marks?: WriteMarks | null`.
- Replace the `rest` computation with `const rest = view === "rings" ? [] : model.edges;` and
  its comment with "The instrument ring draws its own web of links; nothing rests here."
- Replace `const r = view === "rings" ? (rings ?? ringsLayout(model)) : null;` with
  `const r = view === "rings" ? (rim ?? rimLayout(model)) : null;`
- In the returned object: `rings: []` in `guides`; `dotScale: r ? 0.6 : 1`;
  `groupLabels: r ? r.labels : []`; and add `rim: r, marks: r ? (marks ?? null) : null,`.

- [ ] **Step 4: The drawing**

Create `web/src/map/instrument.ts`:

```ts
// Draws Rings as the instrument ring: the web of links inside, the rim band cut into one sector
// per group with a tick or a title for every note, a spike outside the rim for each note's
// writes in the last 24 hours, and the group names beyond. Grey at rest; the accent only where a
// note is being written to now. Geometry that only changes with the scene, the filter or the
// zoom step is kept as Path2Ds; a frame is a few dozen strokes and the titles that have room.
import type { Animating, FrameState, Palette } from "./renderer";
import { RIM, type RimLayout } from "./rim";
import type { Scene } from "./scene";
import type { MapModel } from "./types";

const TAU = Math.PI * 2;
/** At most this many links are drawn at rest. */
const WEB_MAX = 2000;
/** Neighbouring titles are at least this far apart on screen (px). */
const TITLE_GAP = 13;
/** A note with no writes still shows where its spike would be. */
const STUB = 3;
const DIM = 0.12;

const polar = (r: number, a: number): [number, number] => [
  RIM.CX + r * Math.cos(a),
  RIM.CY + r * Math.sin(a),
];

/** The inner and outer radius of a lane, with a little air on both sides. */
function laneSpan(rim: RimLayout, lane: number): [number, number] {
  const h = RIM.BAND / rim.lanes;
  const pad = Math.min(3, h * 0.2);
  return [RIM.R + h * lane + pad, RIM.R + h * (lane + 1) - pad];
}

/**
 * Every how-many-th note of a group gets its title at scale `s` (screen px per box unit): 1
 * when every title has room, more when they are dense, 0 when the band is cut into lanes.
 */
export function titleEvery(rim: RimLayout, group: number, s: number): number {
  if (rim.lanes > 1) return 0;
  const stepPx = rim.sectors[group]!.step * (RIM.R + RIM.BAND / 2) * s;
  return stepPx > 0 ? Math.max(1, Math.ceil(TITLE_GAP / stepPx)) : 0;
}

type Paths = {
  ticks: Path2D[]; // per freshness level
  dim: Path2D; // filtered-out notes
  hotTicks: Path2D;
  spikes: Path2D;
  hotSpikes: { path: Path2D; width: number }[]; // per group
  /** Per group: does any of its notes stay lit? */
  groupOn: boolean[];
};

type Cache = {
  web: Path2D;
  bands: Path2D[];
  hotBand: boolean[];
  paths: Paths | null;
  every: number[];
  lit: boolean[] | null;
};

const caches = new WeakMap<Scene, Cache>();

function wedge(p: Path2D, a0: number, a1: number, r0: number, r1: number) {
  p.moveTo(...polar(r1, a0));
  p.arc(RIM.CX, RIM.CY, r1, a0, a1);
  p.lineTo(...polar(r0, a1));
  p.arc(RIM.CX, RIM.CY, r0, a1, a0, true);
  p.closePath();
}

/** A link: a curve between two slots, bowed toward the centre. */
function curve(p: Path2D, a: number, b: number) {
  const [x1, y1] = polar(RIM.R - 2, a);
  const [x2, y2] = polar(RIM.R - 2, b);
  p.moveTo(x1, y1);
  p.quadraticCurveTo(
    RIM.CX + ((x1 + x2) / 2 - RIM.CX) * 0.25,
    RIM.CY + ((y1 + y2) / 2 - RIM.CY) * 0.25,
    x2,
    y2,
  );
}

const onRim = (model: MapModel, i: number) => {
  const k = model.nodes[i]?.kind;
  return k === "note" || k === "file";
};

function cacheFor(scene: Scene, model: MapModel, rim: RimLayout): Cache {
  let c = caches.get(scene);
  if (c) return c;
  const web = new Path2D();
  let drawn = 0;
  for (const [u, v] of model.edges) {
    if (drawn >= WEB_MAX) break;
    if (!onRim(model, u) || !onRim(model, v)) continue;
    curve(web, rim.angle[u]!, rim.angle[v]!);
    drawn++;
  }
  const bands = rim.sectors.map((s) => {
    const p = new Path2D();
    wedge(p, s.a0, s.a1, RIM.R, RIM.R + RIM.BAND);
    return p;
  });
  const hotBand = rim.order.map((list) =>
    list.some((i) => scene.marks?.hot[i] === 1),
  );
  c = { web, bands, hotBand, paths: null, every: [], lit: null };
  caches.set(scene, c);
  return c;
}

function build(
  scene: Scene,
  model: MapModel,
  rim: RimLayout,
  lit: boolean[],
  every: number[],
): Paths {
  const ticks = Array.from({ length: 8 }, () => new Path2D());
  const dim = new Path2D();
  const hotTicks = new Path2D();
  const spikes = new Path2D();
  const hotSpikes = rim.sectors.map((s) => ({
    path: new Path2D(),
    width: Math.min(5, Math.max(0.6, s.step * (RIM.R + RIM.BAND) * 0.6)),
  }));
  const groupOn = rim.order.map(() => false);
  const out = RIM.R + RIM.BAND + 4;
  rim.order.forEach((list, t) => {
    list.forEach((i, j) => {
      const n = model.nodes[i]!;
      const a = rim.angle[i]!;
      const on = lit[i] !== false;
      if (on) groupOn[t] = true;
      const hot = scene.marks?.hot[i] === 1;
      const titled = every[t]! > 0 && j % every[t]! === 0 && !n.locked;
      if (!titled) {
        const [r0, r1] = laneSpan(rim, rim.lane[i]!);
        const level = scene.fresh[i] ?? 0;
        const len = (r1 - r0) * (0.25 + (0.6 * level) / 7);
        const p = !on ? dim : hot ? hotTicks : ticks[level]!;
        p.moveTo(...polar(r0, a));
        p.lineTo(...polar(r0 + len, a));
      }
      if (!on) return;
      const reach = scene.marks?.spike[i] ?? 0;
      const len = reach > 0 ? STUB + (RIM.SPIKE - STUB) * reach : STUB;
      const p = hot ? hotSpikes[t]!.path : spikes;
      p.moveTo(...polar(out, a));
      p.lineTo(...polar(out + len, a));
    });
  });
  return { ticks, dim, hotTicks, spikes, hotSpikes, groupOn };
}

const cuts = new Map<string, string>();

/** `text` cut to fit `room` px, with an ellipsis; measured once per font, room and text. */
function cutText(
  ctx: CanvasRenderingContext2D,
  text: string,
  room: number,
  fontPx: number,
): string {
  const key = `${fontPx}|${Math.round(room)}|${text}`;
  const hit = cuts.get(key);
  if (hit !== undefined) return hit;
  let out = text;
  if (ctx.measureText(text).width > room) {
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(`${text.slice(0, mid)}…`).width <= room) lo = mid;
      else hi = mid - 1;
    }
    out = lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : "";
  }
  if (cuts.size > 20_000) cuts.clear();
  cuts.set(key, out);
  return out;
}

export function drawInstrument(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  scene: Scene,
  model: MapModel,
  f: FrameState,
  pal: Palette,
  font: string,
): Animating {
  const rim = scene.rim;
  if (!rim) return false;
  const s = (f.world.w / 1000) * f.cam.k;
  const px = 1 / s;
  const cssW = ctx.canvas.width / dpr;
  const cssH = ctx.canvas.height / dpr;
  const c = cacheFor(scene, model, rim);
  const wanted = rim.sectors.map((_, t) => titleEvery(rim, t, s));
  // While the camera moves the titles keep the step they had; they are chosen again at rest.
  const stale =
    !c.paths ||
    c.lit !== f.lit ||
    (!f.moving && wanted.some((v, t) => v !== c.every[t]));
  if (stale) {
    c.paths = build(scene, model, rim, f.lit, wanted);
    c.every = wanted;
    c.lit = f.lit;
  }
  const paths = c.paths!;
  const hot = (i: number) => scene.marks?.hot[i] === 1;

  ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * f.cam.tx, dpr * f.cam.ty);
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";

  // The glow behind the busiest sector that is being written to now.
  const lit = c.hotBand.indexOf(true);
  if (lit >= 0) {
    const [gx, gy] = polar(
      RIM.R + RIM.BAND + RIM.SPIKE / 2,
      rim.sectors[lit]!.mid,
    );
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, RIM.SPIKE * 2.4);
    g.addColorStop(0, pal.glow);
    g.addColorStop(1, "transparent");
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = g;
    ctx.fillRect(
      gx - RIM.SPIKE * 2.4,
      gy - RIM.SPIKE * 2.4,
      RIM.SPIKE * 4.8,
      RIM.SPIKE * 4.8,
    );
  }

  // The web of links, then the links of the hovered and the selected note, bright.
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = pal.fg;
  ctx.lineWidth = 0.6 * px;
  ctx.stroke(c.web);
  for (const i of [f.sel, f.hot]) {
    if (i === null || !onRim(model, i)) continue;
    const p = new Path2D();
    for (const j of model.nodes[i]!.nb)
      if (onRim(model, j)) curve(p, rim.angle[i]!, rim.angle[j]!);
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.2 * px;
    ctx.stroke(p);
  }

  // The band, sector by sector.
  ctx.lineWidth = px;
  c.bands.forEach((band, t) => {
    const busy = c.hotBand[t];
    ctx.fillStyle = busy ? pal.accent : pal.fg;
    ctx.globalAlpha = busy ? 0.08 : 0.04;
    ctx.fill(band);
    ctx.strokeStyle = busy ? pal.accent : pal.fg;
    ctx.globalAlpha = (busy ? 0.75 : 0.22) * (paths.groupOn[t] ? 1 : 0.4);
    ctx.stroke(band);
  });

  // Ticks by freshness, then the spikes.
  ctx.globalAlpha = 1;
  paths.ticks.forEach((p, level) => {
    ctx.strokeStyle = pal.fresh[level]!;
    ctx.stroke(p);
  });
  ctx.globalAlpha = DIM;
  ctx.strokeStyle = pal.fresh[3]!;
  ctx.stroke(paths.dim);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = pal.accent;
  ctx.stroke(paths.hotTicks);
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = pal.fresh[5]!;
  ctx.stroke(paths.spikes);
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = pal.accent;
  for (const h of paths.hotSpikes) {
    ctx.lineWidth = Math.max(px, h.width);
    ctx.stroke(h.path);
  }

  // Hubs, agents, the swarm and the index.
  for (const n of model.nodes) {
    if (n.kind !== "hub" && n.kind !== "agent") continue;
    const [x, y] = f.pos[n.i] ?? rim.pos[n.i]!;
    const mine = n.i === f.sel || n.i === f.hot;
    ctx.globalAlpha =
      (f.lit[n.i] === false ? DIM : 1) * (n.kind === "agent" ? 0.8 : 1);
    ctx.fillStyle = n.kind === "hub" ? pal.hub : pal.fg2;
    ctx.beginPath();
    ctx.arc(x, y, (n.kind === "hub" ? 4.5 : 3.2) * (mine ? 1.4 : 1), 0, TAU);
    ctx.fill();
  }
  if (f.cam.k <= 1.8) {
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = pal.brand;
    for (const [x, y] of scene.core) ctx.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = pal.fg;
  ctx.beginPath();
  for (let i = 0; i < 6; i++)
    ctx.lineTo(
      ...polar(f.hot === 0 || f.sel === 0 ? 13 : 10, (i * TAU) / 6 + TAU / 12),
    );
  ctx.closePath();
  ctx.fill();

  // The slot of the hovered, the selected and the keyboard-focused note.
  const marked: [number | null, string, number][] = [
    [f.hot, pal.accent, 0.28],
    [f.sel, pal.fg, 0],
    [f.focusRing, pal.accent, 0],
  ];
  for (const [i, colour, fill] of marked) {
    if (i === null || !onRim(model, i)) continue;
    const step = rim.sectors[model.nodes[i]!.topic]!.step;
    const [r0, r1] = laneSpan(rim, rim.lane[i]!);
    const p = new Path2D();
    wedge(
      p,
      rim.angle[i]! - step / 2,
      rim.angle[i]! + step / 2,
      r0 - 2,
      r1 + 2,
    );
    // A forced title sits on the page colour, so the tick under it does not show through.
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = pal.bg;
    ctx.fill(p);
    if (fill > 0) {
      ctx.globalAlpha = fill;
      ctx.fillStyle = colour;
      ctx.fill(p);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.5 * px;
    ctx.stroke(p);
  }

  // Titles and group names, in screen pixels.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textBaseline = "middle";
  const room = (RIM.BAND - 12) * s;
  rim.order.forEach((list, t) => {
    const every = c.every[t]!;
    if (every === 0) return;
    const stepPx = rim.sectors[t]!.step * (RIM.R + RIM.BAND / 2) * s;
    const fontPx = Math.round(Math.max(9, Math.min(12, stepPx * every * 0.82)));
    list.forEach((i, j) => {
      const n = model.nodes[i]!;
      const forced = i === f.hot || i === f.sel || f.labels.has(i);
      if (n.locked || !(j % every === 0 || forced)) return;
      const a = rim.angle[i]!;
      const [bx, by] = polar(RIM.R + 6, a);
      const x = bx * s + f.cam.tx;
      const y = by * s + f.cam.ty;
      if (x < -room || x > cssW + room || y < -room || y > cssH + room) return;
      ctx.font = `${forced ? 600 : 400} ${fontPx}px ${font}`;
      const text = cutText(ctx, n.title, room, fontPx);
      if (!text) return;
      const flip = Math.cos(a) < 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(flip ? a + Math.PI : a);
      ctx.textAlign = flip ? "right" : "left";
      ctx.globalAlpha = f.lit[i] === false ? DIM : 1;
      ctx.fillStyle = forced
        ? pal.fg
        : hot(i)
          ? pal.accent
          : pal.fresh[Math.max(3, scene.fresh[i] ?? 0)]!;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    });
  });

  if (f.labelsOn !== false) {
    ctx.font = `600 12px ${font}`;
    scene.groupLabels.forEach((g, t) => {
      ctx.textAlign = g.align === "centre" ? "center" : g.align;
      ctx.globalAlpha = paths.groupOn[t] ? 1 : 0.4;
      ctx.fillStyle = c.hotBand[t] ? pal.accent : pal.fg;
      ctx.fillText(g.text, g.x * s + f.cam.tx, g.y * s + f.cam.ty);
    });
  }
  ctx.globalAlpha = 1;
  return false;
}
```

`"transparent"` is a keyword, not a colour literal, so `no-literals.test.ts` stays green.

- [ ] **Step 5: Hook it into the renderer**

In `web/src/map/renderer.ts`:

- Add to `FrameState`:

```ts
  /** False while the dots glide to a new layout; the instrument ring is drawn once they land. */
  landed?: boolean;
```

- Put `export` in front of `function family` (lines 182-190).
- In `drawFrame`, directly after the Orbit branch:

```ts
if (f.view === "rings" && scene.rim && f.landed !== false && !f.grow)
  return drawInstrument(ctx, dpr, scene, model, f, pal, family(ctx));
```

and import `drawInstrument` from `./instrument`.

In `web/src/map/MapCanvas.tsx`:

- `PULSE_VIEWS` (line 129) becomes `new Set<View>()`: the instrument ring draws no pulses.
- In `drawRef.current`, where the frame state passed to `drawFrame` is built, add
  `landed: !gliding`, where `gliding` is true while `tweenPositions` for this frame returned
  `done: false` (the tween is run a few lines above; keep its `done` in a local and use it).

In `web/src/map/renderer.test.ts`, the block "hover and zoom keep the caches" runs for Rings and
Timeline; run it for Timeline only, since Rings no longer goes through the dot batches.

- [ ] **Step 6: Run and commit**

Run: `pnpm --filter @hive-mind/web exec vitest run src/map`
Expected: PASS.

```bash
git add web/src/map/instrument.ts web/src/map/instrument.test.ts web/src/map/scene.ts \
  web/src/map/scene.test.ts web/src/map/renderer.ts web/src/map/renderer.test.ts \
  web/src/map/MapCanvas.tsx
git commit -m "feat(map): rings drawn as the instrument ring

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

`Map.tsx` still passes its old `RingsLayout` to `buildScene`; Task C6 changes that call. Until
then `pnpm --filter @hive-mind/web typecheck` reports that one line, which is expected.

## Task C5: Holding the rail shut without remembering it

**Files:**

- Modify: `web/src/shell/FoldProvider.tsx`
- Test: `web/src/shell/fold.test.ts` is for `fold.ts` only; this behaviour is covered by the
  browser test in Task C7 ("zooming in folds the rail and zooming out gives it back").

**Interfaces:**

- Produces: `useFold()` gains `holdRail(on: boolean): void`. While held, `<html data-rail>` is
  `shut` and `fold.rail` reads `shut`, but the cookie and the remembered fold do not change.
  Releasing paints the remembered fold again. Toggling the rail while it is held releases the
  hold and opens the rail.

- [ ] **Step 1: Implement**

In `web/src/shell/FoldProvider.tsx`:

1. Add to `FoldApi`:

```ts
  /** Shuts the rail for now (the map, zoomed in) without touching the cookie; false gives it back. */
  holdRail(on: boolean): void;
```

2. Inside `FoldProvider`, after `latest`:

```ts
// The map holds the rail shut while it is zoomed in. The hold is not the person's choice, so
// it is never written to the cookie and ends when the map lets go.
const [held, setHeld] = useState(false);
const heldNow = useRef(false);
const shown = (f: Fold): Fold => (heldNow.current ? { ...f, rail: "shut" } : f);
const holdRail = useCallback((on: boolean) => {
  if (heldNow.current === on) return;
  heldNow.current = on;
  if (latest.current.rail === "open" && foldWide()) startFold();
  paint(shown(latest.current));
  setHeld(on);
}, []);
```

3. In `change`, replace `apply(next);` with:

```ts
apply(next);
paint(shown(next));
```

4. Replace `toggleRail` with:

```ts
const toggleRail = useCallback(() => {
  if (heldNow.current) {
    // Asked for while the map holds it shut: the person wants it open, so the hold ends.
    heldNow.current = false;
    setHeld(false);
    if (latest.current.rail === "open") {
      if (foldWide()) startFold();
      paint(latest.current);
      return;
    }
    change({ rail: "open" });
    return;
  }
  change({ rail: latest.current.rail === "open" ? "shut" : "open" });
}, [change]);
```

5. In the effect that follows a server refresh, replace `paint(initial);` with
   `paint(shown(initial));`.
6. Build the api with the shown fold:

```ts
const api = useMemo(
  () => ({
    fold: held ? { ...fold, rail: "shut" as const } : fold,
    toggleRail,
    togglePanel,
    openPanel,
    openRail,
    holdRail,
  }),
  [fold, held, toggleRail, togglePanel, openPanel, openRail, holdRail],
);
```

7. Add `holdRail: NOOP,` to `STILL`.

- [ ] **Step 2: Run and commit**

Run: `pnpm --filter @hive-mind/web exec vitest run src/shell && pnpm --filter @hive-mind/web typecheck`
Expected: shell tests PASS. Typecheck reports only the `Map.tsx` line noted in C3.

```bash
git add web/src/shell/FoldProvider.tsx
git commit -m "feat(shell): the map can hold the rail shut without changing the saved fold

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

## Task C6: The zoomed-in screen: panels, strip, side panel, full-bleed canvas

**Files:**

- Create: `web/src/map/Panels.tsx`, `web/src/map/Strip.tsx`, `web/src/map/useInsets.ts`,
  `web/src/map/useCountUp.ts`, `web/src/map/ago.ts`
- Modify: `web/src/map/Map.tsx`, `web/src/map/MapCanvas.tsx`, `web/src/map/DetailRail.tsx`,
  `web/src/map/Legend.tsx`, `web/src/map/map.module.css`, `web/src/shell/Shell.tsx`,
  `web/src/shell/shell.module.css`, `web/src/app/dev/map/page.tsx`
- Test: `web/src/map/ago.test.ts`

**Interfaces:**

- Consumes: everything from C1 to C5; `MapWrites` (Task 0).
- Produces: `HiveMap` takes `writes?: MapWrites` (default `EMPTY_WRITES`). `MapCanvas` takes
  `onSettledK?(k: number): void`. `/dev/map` shows the fixture's write history.

- [ ] **Step 1: The small helper, test first**

Create `web/src/map/ago.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { ago } from "./ago";

describe("ago", () => {
  it("says how long ago in the largest whole unit", () => {
    expect(ago(0)).toBe("now");
    expect(ago(12_000)).toBe("12s");
    expect(ago(5 * 60_000)).toBe("5m");
    expect(ago(3 * 3_600_000)).toBe("3h");
    expect(ago(2 * 86_400_000)).toBe("2d");
    expect(ago(-5)).toBe("now");
  });
});
```

Run: `pnpm --filter @hive-mind/web exec vitest run src/map/ago.test.ts` — Expected: FAIL.

Create `web/src/map/ago.ts`:

```ts
/** A length of time as "12s", "5m", "3h" or "2d"; under five seconds, "now". */
export function ago(ms: number): string {
  if (!(ms >= 5_000)) return "now";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86_400)}d`;
}
```

Run it again — Expected: PASS.

- [ ] **Step 2: Move `useCountUp` out of the side panel**

Create `web/src/map/useCountUp.ts` holding the `useCountUp` function and its `COUNT_MS`
constant, cut from `web/src/map/DetailRail.tsx:48` with their imports, and exported.

- [ ] **Step 3: Measuring what covers the canvas**

Create `web/src/map/useInsets.ts`:

```ts
"use client";

// Tells the camera what covers the canvas: every element marked `data-inset="left|top|right|
// bottom"` inside the map's root (the rail, the bar, the side panel, the panels). It applies only
// where the canvas runs under them: the root sets `--bleed: 1` in the fit-the-screen layout.
import { useLayoutEffect, type RefObject } from "react";
import { NO_INSET } from "./camera";
import type { CameraApi } from "./useCamera";

const GAP = 8;
type Side = "top" | "right" | "bottom" | "left";

export function useInsets(
  root: RefObject<HTMLElement | null>,
  camera: RefObject<CameraApi | null>,
  /** Anything that adds or removes a covering element: the zoom state, the open panel. */
  key: string,
): void {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const edge = (side: Side, r: DOMRect): number => {
      let v = 0;
      el.querySelectorAll(`[data-inset="${side}"]`).forEach((n) => {
        const b = n.getBoundingClientRect();
        if (b.width === 0 || b.height === 0) return;
        const reach =
          side === "left"
            ? b.right - r.left
            : side === "right"
              ? r.right - b.left
              : side === "top"
                ? b.bottom - r.top
                : r.bottom - b.top;
        if (reach > v) v = reach;
      });
      return v > 0 ? v + GAP : 0;
    };
    const measure = () => {
      const bleed =
        getComputedStyle(el).getPropertyValue("--bleed").trim() === "1";
      if (!bleed) return camera.current?.setInset(NO_INSET);
      const r = el.getBoundingClientRect();
      camera.current?.setInset({
        top: edge("top", r),
        right: edge("right", r),
        bottom: edge("bottom", r),
        left: edge("left", r),
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.querySelectorAll("[data-inset]").forEach((n) => ro.observe(n));
    return () => ro.disconnect();
  }, [root, camera, key]);
}
```

- [ ] **Step 4: The strip**

Create `web/src/map/Strip.tsx`:

```tsx
import { ago } from "./ago";
import s from "./map.module.css";

/** The counters along the top of the map. Numbers the page already has; no request. */
export function Strip({
  view,
  grouping,
  items,
  today,
  links,
  live,
  agents,
  lastWrite,
  now,
  needs,
}: {
  view: string;
  grouping: string | null;
  items: number;
  today: number;
  links: number;
  live: number;
  agents: number;
  /** When anything was last written, epoch ms; 0 when nothing ever was. */
  lastWrite: number;
  now: number;
  needs: number;
}) {
  const since = lastWrite > 0 ? ago(now - lastWrite) : null;
  return (
    <dl className={s.strip} data-map-strip="">
      <div className={s.stripHead}>
        <dt className={s.srOnly}>View</dt>
        <dd>
          {view}
          {grouping ? ` · by ${grouping.toLowerCase()}` : ""}
        </dd>
      </div>
      <div>
        <dt>Items</dt>
        <dd>{items.toLocaleString("en")}</dd>
      </div>
      <div data-hot={today > 0 ? "" : undefined}>
        <dt>Written today</dt>
        <dd>{today.toLocaleString("en")}</dd>
      </div>
      <div>
        <dt>Links</dt>
        <dd>{links.toLocaleString("en")}</dd>
      </div>
      <div>
        <dt>Agents live</dt>
        <dd>
          {live} of {agents}
        </dd>
      </div>
      <div>
        <dt>Last write</dt>
        <dd>
          {since === null
            ? "None yet"
            : since === "now"
              ? "Now"
              : `${since} ago`}
        </dd>
      </div>
      {needs > 0 && (
        <div data-needs="">
          <dt>Needs you</dt>
          <dd>{needs}</dd>
        </div>
      )}
    </dl>
  );
}
```

- [ ] **Step 5: The panels**

Create `web/src/map/Panels.tsx`:

```tsx
"use client";

// The seven panels of the zoomed-in map. Everything here is drawn from what the page already
// loaded (the map and its write history); nothing asks the server.
import Link from "next/link";
import { ago } from "./ago";
import { daySeries } from "./sparkline";
import s from "./map.module.css";
import type { Preview } from "./MapCanvas";
import type { Activity, MapModel } from "./types";
import { useCountUp } from "./useCountUp";
import type { FeedRow, FreshGrid } from "./writes";

export type AgentLine = {
  id: string;
  name: string;
  status: string;
  live: boolean;
};

export function Panels({
  model,
  act,
  feed,
  grid,
  agents,
  now,
  inbox,
  members,
  onMembers,
  onPreview,
  onPick,
  shown,
}: {
  model: MapModel;
  act: Activity;
  feed: FeedRow[];
  grid: FreshGrid;
  agents: AgentLine[];
  now: number;
  inbox: number;
  members: string[];
  onMembers: (ids: string[]) => void;
  onPreview: (p: Preview | null) => void;
  onPick: (i: number) => void;
  /** True when the map is zoomed in: the panels are on screen and take focus. */
  shown: boolean;
}) {
  const today = useCountUp(shown ? act.today : 0);
  const series = daySeries(act);
  const peak = Math.max(1, ...series);
  const most = Math.max(1, ...act.perMember.map((m) => m.count));
  const live = agents.filter((a) => a.live).length;
  const history = feed.length > 0 || grid.cells.some((v) => v > 0);
  return (
    <section
      id="hv-panels"
      aria-label="Activity"
      className={s.panels}
      data-inset={shown ? "bottom" : undefined}
      data-map-overlay=""
      inert={!shown}
    >
      <div className={s.panelsIn}>
        <article className={s.pn}>
          <h3>Recent writes</h3>
          {history ? (
            <ul className={s.feed}>
              {feed.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    className={s.feedRow}
                    data-hot={r.hot ? "" : undefined}
                    onClick={() => onPick(r.node)}
                  >
                    <span className={s.feedWhen}>{ago(now - r.at)}</span>
                    <span className={s.feedWho}>{r.who}</span>
                    <span className={s.feedWhere}>{r.where}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.pnEmpty}>No write history yet.</p>
          )}
        </article>

        <article className={s.pn}>
          <h3>
            Agent writes <span>14 days</span>
          </h3>
          <div className={s.hist} aria-hidden="true">
            {series.map((v, i) => (
              <i key={i} style={{ height: `${(v / peak) * 100}%` }} />
            ))}
          </div>
          <p className={s.srOnly}>
            {series.reduce((a, b) => a + b, 0)} agent writes in the last 14
            days, {series[series.length - 1] ?? 0} today.
          </p>
          <div className={s.pnAxis}>
            <span>14 days ago</span>
            <span>today</span>
          </div>
        </article>

        <article className={s.pn}>
          <h3>
            By person <span>today</span>
          </h3>
          <div className={s.bars}>
            {act.perMember.map((m) => {
              const on = members.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  className={s.barRow}
                  aria-pressed={on}
                  onClick={() =>
                    onMembers(
                      on
                        ? members.filter((x) => x !== m.id)
                        : [...members, m.id],
                    )
                  }
                  onPointerEnter={() => onPreview({ member: m.id })}
                  onPointerLeave={() => onPreview(null)}
                  onFocus={() => onPreview({ member: m.id })}
                  onBlur={() => onPreview(null)}
                >
                  <span>{m.name}</span>
                  <span className={s.track}>
                    <span
                      className={s.fill}
                      style={{ ["--w" as string]: String(m.count / most) }}
                    />
                  </span>
                  <span className={s.count}>{m.count}</span>
                </button>
              );
            })}
          </div>
        </article>

        <article className={s.pn}>
          <h3>
            Agents{" "}
            <span>
              {live} of {agents.length} live
            </span>
          </h3>
          <ul className={s.agentList}>
            {agents.map((a) => (
              <li key={a.id} data-live={a.live ? "" : undefined}>
                <i aria-hidden="true" />
                <span>{a.name}</span>
                <span className={s.agentSince}>{a.status}</span>
              </li>
            ))}
          </ul>
        </article>

        <article className={s.pn}>
          <h3>Today</h3>
          <p className={s.pnBig}>
            <span aria-hidden="true">{today}</span>
            <span className={s.srOnly}>{act.today}</span>
          </p>
          <p className={s.pnNote}>
            {act.today === 0
              ? "Nothing written today."
              : "notes written or changed"}
          </p>
        </article>

        <article className={s.pn} data-needs={inbox > 0 ? "" : undefined}>
          <h3>Needs you</h3>
          <p className={s.pnBig}>{inbox}</p>
          {inbox > 0 ? (
            <Link href="/inbox" className={s.pnGo}>
              Open inbox ›
            </Link>
          ) : (
            <p className={s.pnNote}>Nothing needs you.</p>
          )}
        </article>

        <article className={`${s.pn} ${s.pnWide}`}>
          <h3>
            Freshness <span>group by day, {grid.days} days</span>
          </h3>
          {history ? (
            <div
              className={s.heat}
              style={{ ["--cols" as string]: String(grid.days) }}
              role="img"
              aria-label={`Writes per group per day over ${grid.days} days`}
            >
              {Array.from(grid.cells, (v, i) => (
                <i
                  key={i}
                  data-hot={grid.hot[i] === 1 ? "" : undefined}
                  style={{ ["--v" as string]: v.toFixed(2) }}
                  title={model.topics[Math.floor(i / grid.days)]?.name}
                />
              ))}
            </div>
          ) : (
            <p className={s.pnEmpty}>No write history yet.</p>
          )}
        </article>
      </div>
    </section>
  );
}
```

- [ ] **Step 6: The side panel shows only the selected note**

In `web/src/map/DetailRail.tsx`:

- Delete the private `Today` function and the `act`, `inbox`, `members`, `onMembers` props of
  `DetailRail` (keep `onPreview`: the layout effect that ends a preview on close uses it).
- Where it rendered `<Today … />` for no selection, render:

```tsx
<p className={s.pnEmpty}>Select a note to see its details.</p>
```

- In `Selected`, the back button's text "‹ Today" becomes "‹ Clear" (it calls `onClear`, as
  now).
- Add `data-inset="right"` to the `<aside id="hv-details">`.
- The layout effect at lines 404-411 moves focus to `[data-today]` when the panel shuts; keep
  it.

- [ ] **Step 7: Wire the map**

In `web/src/map/MapCanvas.tsx`:

- Add to `Props`:

```ts
  /** The zoom once the camera has come to rest (not in Orbit). */
  onSettledK?(k: number): void;
```

- Add, beside the settled-labels effect:

```ts
const settledKRef = useRef(onSettledK);
settledKRef.current = onSettledK;
useEffect(() => {
  if (view !== "orbit") settledKRef.current?.(cam.current.k);
}, [camera.settled, view, cam]);
```

- Where MapCanvas builds the `CameraApi` it hands to `cameraRef` (it adds `screenOf` to the
  hook's api), pass `setInset` through with the rest.

In `web/src/map/Map.tsx`:

1. Props: add `writes = EMPTY_WRITES` typed `writes?: MapWrites`.
2. In the per-model cache `Entry` (lines 59-68) add `rim: RimLayout | null` (start `null`), and
   where `cache.rings` is computed for the Rings view also set
   `cache.rim ??= rimLayout(model);`. Use `cache.rim` for the Rings positions:
   `pos = cache.rim.pos` where it used `cache.rings.pos` in Rings.
3. Derived values, beside `act`:

```ts
const marks = useMemo(
  () => writeMarks(model, writes, now),
  [model, writes, now],
);
const feed = useMemo(
  () => feedRows(model, writes, now, 6),
  [model, writes, now],
);
const grid = useMemo(() => freshGrid(model, writes, now), [model, writes, now]);
```

4. The `buildScene` call (lines 262-274) becomes
   `buildScene(model, view, pos, act, now, view === "rings" ? cache.rim : null, scale, marks)`,
   with `marks` added to its dependency list.
5. Zoom state:

```ts
const [zoomed, setZoomed] = useState(false);
const viewNow = useRef(view);
viewNow.current = view;
const onSettledK = useCallback(
  (k: number) => setZoomed(zoomedIn(viewNow.current, k)),
  [],
);
useEffect(() => {
  if (view !== "rings") setZoomed(false);
}, [view]);

// Zoomed in, the rail is held shut; zooming out, or leaving the page, gives it back.
const { holdRail } = useFold();
useEffect(() => {
  holdRail(zoomed);
  return () => holdRail(false);
}, [zoomed, holdRail]);
```

6. The Today button:

```ts
const wantZoom = useRef(false);
const zoomToBusiest = useCallback(() => {
  const rim = cache.rim;
  const g = busiestGroup(model, writes);
  const points = rim && g !== null ? rim.order[g]!.map((i) => rim.pos[i]!) : [];
  cameraRef.current?.frameOn(
    points.length > 0 ? points : [[500, 380]],
    ZOOM_IN_K,
  );
}, [cache, model, writes]);
const jumpToday = useCallback(() => {
  if (zoomed) return cameraRef.current?.fitView();
  if (view !== "rings") {
    wantZoom.current = true;
    return switchView("rings");
  }
  zoomToBusiest();
}, [zoomed, view, zoomToBusiest]);
```

In the existing `onLanded` handler add, at its start:
`if (wantZoom.current && view === "rings") { wantZoom.current = false; zoomToBusiest(); }`.
`<TodayButton>` gets `open={zoomed}`, `controls="hv-panels"`, `onToggle={jumpToday}`. 7. Insets: `const rootRef = useRef<HTMLDivElement>(null);` on the `.root` div, then
`useInsets(rootRef, cameraRef, `${zoomed}.${fold.panel}.${fold.rail}`);`. 8. Render. The root gets `ref={rootRef}` and `data-zoomed={zoomed ? "" : undefined}`. Inside
`<main>`, before `<TopBar>`:

```tsx
<Strip
  view={view === "rings" ? "Rings" : view === "timeline" ? "Timeline" : "Orbit"}
  grouping={view === "rings" ? GROUP_NAME[arrange] : null}
  items={counts.total}
  today={act.today}
  links={parsed.links.length}
  live={agentLines.filter((a) => a.live).length}
  agents={agentLines.length}
  lastWrite={lastWrite}
  now={now}
  needs={inbox ?? 0}
/>
```

with, beside the other derived values:

```ts
const GROUP_NAME: Record<Arrange, string> = {
  folder: "Folder",
  category: "Category",
  topic: "Topic",
  links: "Links",
  time: "Time",
};
const agentLines: AgentLine[] = useMemo(
  () =>
    parsed.agents.map((a) => {
      const used = a.last_used_at ? Date.parse(a.last_used_at) : 0;
      const node = model.nodes.find((n) => n.kind === "agent" && n.id === a.id);
      return {
        id: a.id,
        name: node?.title ?? a.provider,
        status: agentStatus(a.last_used_at, now),
        live: used > 0 && now - used <= CONNECTED_MS,
      };
    }),
  [parsed, model, now],
);
const lastWrite = useMemo(() => {
  const first = writes.recent[0];
  if (first) return Date.parse(first.at);
  return model.nodes.reduce((m, n) => Math.max(m, n.updatedAt), 0);
}, [writes, model]);
```

`counts.total` is the field of `shown()`'s result that holds the unfiltered item count; use
the name `select.ts:63` gives it. Declare `GROUP_NAME` at module level, not inside the
component. The `.bar` element gets `data-inset="top"`. After the stage `<div>`, still inside
`<main>`:

```tsx
<Panels
  model={model}
  act={act}
  feed={feed}
  grid={grid}
  agents={agentLines}
  now={now}
  inbox={inbox ?? 0}
  members={memberIds}
  onMembers={filter(setMemberIds)}
  onPreview={setPreview}
  onPick={pick}
  shown={zoomed}
/>
```

`<DetailRail>` loses `act`, `inbox`, `members` and `onMembers`. `<MapCanvas>` gains
`onSettledK={onSettledK}`. 9. `<Legend>`: in `web/src/map/Legend.tsx`, when `rings` is true, replace the line "Brighter
means changed more recently" with four lines: "Rim: notes by group, brighter when changed
more recently", "Spike: writes in the last 24 hours", "Web: links between notes", "Colour:
being written to now".

In `web/src/shell/Shell.tsx` add `data-inset="left"` to the rail's root element (the one with
`aria-label="Navigation"`).

In `web/src/app/dev/map/page.tsx` build the payload once and pass the sample history:

```tsx
const payload = fixturePayload(now, {
  ...(items !== undefined ? { items } : {}),
  old,
});
return (
  <HiveMap
    payload={payload}
    now={now}
    inbox={inbox}
    writes={fixtureWrites(payload, now)}
  />
);
```

- [ ] **Step 8: The stylesheet**

In `web/src/shell/shell.module.css` add `position: relative; z-index: 1;` to `.rail`.

Append to `web/src/map/map.module.css`, before the `@media (min-width: 1100px) and
(min-height: 560px)` block:

```css
/* The counter strip along the top of the map. */
.strip {
  display: flex;
  flex-wrap: wrap;
  margin: 0;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--glass);
  -webkit-backdrop-filter: blur(var(--blur)) saturate(150%);
  backdrop-filter: blur(var(--blur)) saturate(150%);
  overflow: hidden;
}
.strip > div {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 6px 18px;
  border-right: 1px solid var(--line);
}
.strip dt {
  font-size: 11px;
  color: var(--muted);
}
.strip dd {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--fg);
}
.stripHead dd {
  font-size: 13px;
}
.strip [data-hot] dd,
.strip [data-needs] dd {
  color: var(--acc);
}

/* The panels of the zoomed-in map. Out of sight until the map is zoomed in. */
.panels {
  display: none;
}
.root[data-zoomed] .panels {
  display: block;
}
.panelsIn {
  display: grid;
  gap: 8px;
  grid-template-columns: 1.35fr 1fr 1fr 1.05fr;
  grid-template-rows: 150px 126px;
}
.pn {
  position: relative;
  min-width: 0;
  padding: 12px 15px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--glass);
  -webkit-backdrop-filter: blur(var(--blur)) saturate(150%);
  backdrop-filter: blur(var(--blur)) saturate(150%);
  overflow: hidden;
}
.pnWide {
  grid-column: span 2;
}
.pn h3 {
  display: flex;
  justify-content: space-between;
  margin: 0 0 8px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--muted);
}
.pn h3 span {
  color: var(--quiet);
}
.pnEmpty,
.pnNote {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--muted);
}
.pnBig {
  margin: 0;
  font-size: 44px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
}
.pn[data-needs] .pnBig {
  color: var(--acc);
}
.pnGo {
  position: absolute;
  right: 14px;
  bottom: 12px;
  padding: 5px 10px;
  border: 1px solid var(--acc);
  border-radius: 8px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--acc);
  text-decoration: none;
}
.feed,
.agentList {
  margin: 0;
  padding: 0;
  list-style: none;
}
.feedRow {
  display: flex;
  gap: 10px;
  width: 100%;
  padding: 2.5px 0;
  border: 0;
  background: none;
  font-size: 11.5px;
  color: var(--fg2);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}
.feedRow:hover .feedWhere {
  color: var(--fg);
}
.feedWhen {
  flex: 0 0 30px;
  color: var(--quiet);
}
.feedWho {
  flex: 0 0 108px;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--muted);
}
.feedWhere {
  overflow: hidden;
  text-overflow: ellipsis;
}
.feedRow[data-hot] .feedWhere {
  color: var(--acc);
}
.hist {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 78px;
}
.hist i {
  flex: 1;
  min-height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--fresh-3);
}
.hist i:last-child {
  background: var(--acc);
}
.pnAxis {
  display: flex;
  justify-content: space-between;
  margin-top: 5px;
  font-size: 10px;
  color: var(--quiet);
}
.agentList li {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 3.5px 0;
  font-size: 11.5px;
  color: var(--fg2);
}
.agentList i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--fresh-2);
}
.agentList [data-live] i {
  background: var(--acc);
}
.agentSince {
  margin-left: auto;
  color: var(--quiet);
}
.heat {
  display: grid;
  grid-template-columns: repeat(var(--cols), 1fr);
  gap: 2px;
}
.heat i {
  aspect-ratio: 1.5;
  border-radius: 1px;
  background: var(--fg);
  opacity: calc(0.07 + var(--v) * 0.6);
}
.heat i[data-hot] {
  background: var(--acc);
  opacity: 1;
}

@media (max-width: 1099px) {
  .panelsIn {
    grid-auto-flow: column;
    grid-auto-columns: 280px;
    grid-template-columns: none;
    grid-template-rows: 150px;
    overflow-x: auto;
  }
  .pnWide {
    grid-column: auto;
  }
}
@media not (min-width: 700px) {
  .panelsIn {
    grid-auto-flow: row;
    grid-auto-columns: auto;
    grid-template-rows: none;
    overflow: visible;
  }
}
```

Inside the existing `@media (min-width: 1100px) and (min-height: 560px)` block add:

```css
/* The canvas runs under the glass: the card is the whole screen, and the rail, the strip, the
     bar, the side panel and the panels float over it. useInsets tells the camera what they cover. */
.root {
  --bleed: 1;
  position: relative;
}
.panel {
  position: static;
  border: 0;
  background: none;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  pointer-events: none;
}
.panel > * {
  position: relative;
  z-index: 2;
  pointer-events: auto;
}
.panel > .stageFit {
  position: absolute;
  inset: 0;
  z-index: 0;
}
.bar > * {
  border-radius: 11px;
  background: var(--glass);
  -webkit-backdrop-filter: blur(var(--blur)) saturate(150%);
  backdrop-filter: blur(var(--blur)) saturate(150%);
}
.details {
  position: relative;
  z-index: 2;
}
.panels {
  position: absolute;
  left: 76px;
  right: 8px;
  bottom: 8px;
}
:global(html[data-panel="open"]) .panels {
  right: 304px;
}
.panelsIn {
  transform: translateY(24px);
  opacity: 0;
  transition:
    transform var(--dur-slow) var(--ease),
    opacity var(--dur-slow) var(--ease);
}
.root[data-zoomed] .panelsIn {
  transform: none;
  opacity: 1;
}
```

and in the existing `@media (prefers-reduced-motion: reduce)` block add
`.panelsIn { transition: none; }`.

Notes for this step:

- `.panel > *` gives the strip, the bar and the panels `position: relative`, and the later
  `.panel > .stageFit` and `.panels` rules override it for those two. Keep the order as written.
- If a direct child of `.bar` already has its own glass-like fill and looks doubled, give that
  child `background: none` in this block instead.
- The hover card (`Peek`) is positioned from an anchor in stage coordinates. The stage now
  starts at the root's corner, not the card's. Open `Peek.tsx`, find what its `left` and `top`
  are relative to, and make that element the stage (move the `<Peek>` inside the stage `<div>`
  if it is positioned against `<main>`). The browser test "hovering a dot shows its card beside
  it" in `map.spec.ts` is the check.

- [ ] **Step 9: Run, look, commit**

Run: `pnpm --filter @hive-mind/web typecheck && pnpm --filter @hive-mind/web exec vitest run`
Expected: no type errors; PASS.

Start `pnpm dev:web`, open `/dev/map?inbox=2`, and take 1440 x 900 screenshots with Playwright
of: zoomed out; zoomed in (press the Today button); zoomed in with a note selected; an 800 px
wide window zoomed in. Read each image against `docs/ui/instrument-ring.mock.html`. Fix what
differs in spacing or legibility before committing.

```bash
git add web/src/map/Panels.tsx web/src/map/Strip.tsx web/src/map/useInsets.ts \
  web/src/map/useCountUp.ts web/src/map/ago.ts web/src/map/ago.test.ts web/src/map/Map.tsx \
  web/src/map/MapCanvas.tsx web/src/map/DetailRail.tsx web/src/map/Legend.tsx \
  web/src/map/map.module.css web/src/shell/Shell.tsx web/src/shell/shell.module.css \
  web/src/app/dev/map/page.tsx
git commit -m "feat(map): zoomed in, the map is a console with panels under glass

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

## Task C7: Browser tests and the frame check

**Files:**

- Modify: `web/e2e/map.spec.ts`, `web/e2e/fold.spec.ts`, `web/e2e/map-perf.spec.ts`,
  `web/e2e/hub-map-perf.spec.ts`
- Create: `web/e2e/map-zoom.spec.ts`, `web/e2e/zoom-map-perf.spec.ts`

- [ ] **Step 1: New tests**

Create `web/e2e/map-zoom.spec.ts`:

```ts
import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page, query = "") => {
  await page.goto(`/dev/map${query}`, { waitUntil: "networkidle" });
  await expect(page.getByRole("main", { name: "Hive map" })).toBeVisible();
  await expect(page.locator("[data-map-canvas]")).not.toHaveAttribute(
    "data-animating",
    /.*/,
    { timeout: 10_000 },
  );
};
const today = (page: Page) =>
  page.getByRole("button", { name: /^Today, \d+ notes? written or changed/ });
const panels = (page: Page) => page.getByRole("region", { name: "Activity" });
const zoomValue = (page: Page) => page.locator('[class*="zoomValue"]');

test("zoomed out there are no panels; the Today button zooms in and shows seven", async ({
  page,
}) => {
  await open(page, "?inbox=2");
  await expect(panels(page)).toBeHidden();
  await today(page).click();
  await expect(panels(page)).toBeVisible();
  await expect(panels(page).getByRole("heading", { level: 3 })).toHaveText([
    "Recent writes",
    /^Agent writes/,
    /^By person/,
    /^Agents/,
    "Today",
    "Needs you",
    /^Freshness/,
  ]);
  const k = Number.parseInt((await zoomValue(page).textContent()) ?? "0", 10);
  expect(k).toBeGreaterThanOrEqual(180);
  await expect(today(page)).toHaveAttribute("aria-expanded", "true");
});

test("Fit zooms back out and the panels go", async ({ page }) => {
  await open(page);
  await today(page).click();
  await expect(panels(page)).toBeVisible();
  await page.getByRole("button", { name: "Fit" }).click();
  await expect(zoomValue(page)).toHaveText("100%");
  await expect(panels(page)).toBeHidden();
});

test("the zoom control crosses the same line at 180%", async ({ page }) => {
  await open(page);
  const zoomIn = page.getByRole("button", { name: "Zoom in" });
  await zoomIn.click();
  await zoomIn.click();
  await expect(zoomValue(page)).toHaveText("156%");
  await expect(panels(page)).toBeHidden();
  await zoomIn.click();
  await expect(zoomValue(page)).toHaveText("195%");
  await expect(panels(page)).toBeVisible();
});

test("zooming in folds the rail and zooming out gives it back, without changing the cookie", async ({
  page,
  context,
}) => {
  await open(page);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-rail", "open");
  await today(page).click();
  await expect(html).toHaveAttribute("data-rail", "shut");
  const fold = (await context.cookies()).find((c) => c.name === "hive-fold");
  expect(fold?.value ?? "open.shut").toMatch(/^open\./);
  await page.getByRole("button", { name: "Fit" }).click();
  await expect(html).toHaveAttribute("data-rail", "open");
});

test("in Timeline the Today button switches to Rings and zooms in", async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole("group", { name: "View" })
    .getByRole("button", { name: "Timeline" })
    .click();
  await today(page).click();
  await expect(page.locator("[data-map-canvas]")).toHaveAttribute(
    "data-view",
    "rings",
  );
  await expect(panels(page)).toBeVisible();
});

test("a row of Recent writes selects its note", async ({ page }) => {
  await open(page);
  await today(page).click();
  const row = panels(page).locator("li button").first();
  const where = (await row.locator("span").nth(2).textContent()) ?? "";
  await row.click();
  const title = where.split(" / ").slice(1).join(" / ");
  await expect(
    page
      .getByRole("complementary", { name: "Details" })
      .getByRole("heading", { level: 2 }),
  ).toHaveText(title);
});

test("By person in the panels filters the map", async ({ page }) => {
  await open(page);
  await today(page).click();
  await panels(page)
    .getByRole("button", { name: /^Ahmed/ })
    .click();
  await expect(page.getByRole("status")).toContainText("shown");
});

test("the side panel shows only the selected note", async ({ page }) => {
  await open(page);
  await page.keyboard.press("]");
  const rail = page.getByRole("complementary", { name: "Details" });
  await expect(rail).toContainText("Select a note to see its details.");
  await expect(rail.locator("svg[data-spark]")).toHaveCount(0);
  await expect(rail).not.toContainText("By person");
});

test("no panel and no strip says anything of a note the viewer cannot read", async ({
  page,
}) => {
  await open(page);
  await today(page).click();
  await expect(panels(page)).not.toContainText("Private");
});

test("with no write history the feed and the grid say so", async ({ page }) => {
  // The real page with a database from before map_writes is the case; the dev page always has
  // sample history, so this checks the words through the component's empty state.
  await open(page, "?nowrites=1");
  await today(page).click();
  await expect(panels(page).getByText("No write history yet.")).toHaveCount(2);
});

test("the canvas runs under the rail and the panels", async ({ page }) => {
  await open(page);
  await today(page).click();
  const box = async (sel: string) =>
    (await page.locator(sel).first().boundingBox())!;
  const canvas = await box("[data-map-canvas]");
  const rail = await box('[aria-label="Navigation"]');
  const pane = (await panels(page).boundingBox())!;
  expect(canvas.x).toBeLessThanOrEqual(rail.x);
  expect(canvas.y + canvas.height).toBeGreaterThanOrEqual(pane.y + pane.height);
});
```

For the `?nowrites=1` test add to `web/src/app/dev/map/page.tsx` a `nowrites` query flag, read
like `old`, that passes `writes={EMPTY_WRITES}` instead of the fixture's, and name it in the
file's header comment.

- [ ] **Step 2: Run to see what fails**

Run: `pnpm --filter @hive-mind/web exec playwright test map-zoom`
Expected: PASS for what C6 built. A failure here is a bug in C6: fix it there, not in the test.

- [ ] **Step 3: Update the existing map tests**

In `web/e2e/map.spec.ts`:

| Test (line)                                                                  | Change                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "rings at rest names no ring and has no At the hive panel" (:303)            | Keep. The panels are hidden when zoomed out, so "Agents" is still absent from the visible main.                                                                                                                      |
| "in Rings a hub takes the theme's hub colour" (:597)                         | Keep; the hub is still a filled circle at its `data-x`/`data-y`.                                                                                                                                                     |
| "a fresh note is drawn in the top colour of the theme's ramp" (:680)         | Replace with "a note written to now is drawn in the accent": select the hostile note (changed 2 h ago is not hot, so pick the first row of Recent writes) and expect a pixel on its spike to match `--acc` within 4. |
| "in a group the freshest note sits nearer the centre than the oldest" (:947) | Replace with "in a group the freshest note comes first along the rim": the freshest note's angle about (500, 380) is smaller than the oldest's, both between the group's neighbours.                                 |
| "a pinned group's spoke does not stay where Timeline had it" (:1035)         | Delete: Rings draws no spokes.                                                                                                                                                                                       |
| Legend (:1461)                                                               | Expect "Spike: writes in the last 24 hours" where it expected "Brighter means changed more recently".                                                                                                                |
| "double-click zooms and selects" (:250)                                      | Keep its assertions; add that the panels are visible afterwards, since a double-click reaches 200%.                                                                                                                  |
| "the side panel shows today, the 14-day line and what needs you" (:669)      | Delete; `map-zoom.spec.ts` covers the panels and the side panel.                                                                                                                                                     |
| "the whole screen fits … without scrolling" (:621)                           | Keep. Every `[data-map-dot]` must still be inside `main`; with the canvas under the glass, compare against the root element (`[class*="root"]`) instead of `main`.                                                   |
| Bar layout tests (:1001, :1719, :1752, :1788, :1815)                         | Keep; add the strip (`[data-map-strip]`) to the boxes that must not overlap.                                                                                                                                         |

In `web/e2e/fold.spec.ts`:

- :203, :240: the Today button no longer opens the side panel. Open it with `]` instead, and
  rename the tests "the page starts with the panel hidden; ] opens it".
- :284, :321 (the Today button's dot, colours and name): keep.
- :330 "a By person row is a button…" and :355 "shutting the panel from a focused By person
  row…": delete; By person lives in the panels and `map-zoom.spec.ts` covers it.
- :382 "folding the rail or opening the panel keeps a zoomed-in view zoomed in": keep (156% is
  below the line). The stage no longer resizes on a fold, so assert the zoom value only.

- [ ] **Step 4: The frame checks**

`web/e2e/map-perf.spec.ts`, "a 5,000-item map zooms smoothly": the wheel steps now cross 180%,
which raises the panels and folds the rail. Keep the threshold (`p95 < 34 ms`).

Create `web/e2e/zoom-map-perf.spec.ts` (the file name ends in `map-perf.spec.ts`, so it runs in
the `perf` project):

```ts
import { expect, test } from "@playwright/test";
import { framesOf, openBig } from "./frames";

// Backdrop blur is a GPU cost that headless software drawing hides (gotcha 10): run with the
// GPU on and at retina density, as hub-map-perf.spec.ts does.
test.use({
  deviceScaleFactor: 2,
  launchOptions: {
    args: [
      "--enable-gpu",
      "--ignore-gpu-blocklist",
      ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
    ],
  },
});

test("zooming in and out of the console at 5,000 items stays smooth under glass", async ({
  page,
}) => {
  await openBig(page);
  const today = page.getByRole("button", { name: /^Today, / });
  const inn = await framesOf(page, () => today.click());
  expect(inn.frames.length).toBeGreaterThan(10);
  expect(inn.p95).toBeLessThan(34);
  expect(inn.longest).toBeLessThan(250);
  const out = await framesOf(page, () =>
    page.getByRole("button", { name: "Fit" }).click(),
  );
  expect(out.p95).toBeLessThan(34);
});

test("panning the zoomed-in ring under the panels stays smooth", async ({
  page,
}) => {
  await openBig(page);
  await page.getByRole("button", { name: /^Today, / }).click();
  await expect(page.getByRole("region", { name: "Activity" })).toBeVisible();
  const pan = await framesOf(page, async () => {
    for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
  });
  expect(pan.p95).toBeLessThan(34);
});
```

`framesOf` returns `{ frames, p95, longest }` (see `web/e2e/frames.ts`); if its field names
differ, use the ones in that file.

If a check fails: first drop `saturate(150%)` from the blur on `.pn` and `.strip`; then lower
`blur` in `base.json` from 22 to 16; then, only for the 5,000-item case, stop drawing the web
while `f.moving` is true (one `if (!f.moving)` around `ctx.stroke(c.web)` in `instrument.ts`).
Re-run after each. Do not raise a threshold.

- [ ] **Step 5: Run everything, gates, finish**

Run: `pnpm --filter @hive-mind/web exec playwright test`
Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
Expected: all pass.

```bash
git add web/e2e/map-zoom.spec.ts web/e2e/zoom-map-perf.spec.ts web/e2e/map.spec.ts \
  web/e2e/fold.spec.ts web/e2e/map-perf.spec.ts web/src/app/dev/map/page.tsx
git commit -m "test(e2e): the instrument ring, the zoom line and the panels

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
scripts/finish-task.sh
```

---

# Join (`scripts/start-task.sh ring-join`, after Tracks B and C have merged)

## Task J1: Real data in, records updated

**Files:**

- Modify: `web/src/app/(map)/page.tsx`, `docs/ui-concept.md`, `docs/ui/themes.json`
- Create: `vault/decisions/2026-12-15-decision-17-one-glass-look-with-accent-themes.md`

- [ ] **Step 1: Pass the write history to the map**

In `web/src/app/(map)/page.tsx` the last return becomes:

```tsx
return (
  <>
    <Refresher />
    <HiveMap
      payload={result.payload}
      writes={result.writes}
      now={Date.now()}
      inbox={inbox}
    />
  </>
);
```

Run: `pnpm --filter @hive-mind/web typecheck` — Expected: no errors.

- [ ] **Step 2: The decision record**

Create `vault/decisions/2026-12-15-decision-17-one-glass-look-with-accent-themes.md` in the form
of decision 16 (front matter `type: adr`, `date: 2026-12-15`, `status: accepted`, `related`
naming decision 16, decision 7 and the spec). It records, in plain sentences:

- **Decision:** one look for the whole app, a dark grey gradient with frosted glass surfaces and
  Geist; a theme changes only the accent and the glow; seven themes; Paper is gone. Rings is the
  instrument ring, and at 180% zoom and above the map shows seven panels.
- **Replaces:** decision 16 (eight flat themes). Glass returns on purpose, with the cost named:
  backdrop blur is measured by `zoom-map-perf.spec.ts` with the GPU on.
- **Amends:** the UI concept's "no dashboards of widgets". The map is the only thing on the
  screen when zoomed out; the panels appear only when zoomed in.
- **Why:** Danijel's reference (monochrome at rest, colour only where something is happening)
  and the mockup he approved on 2026-12-15, `docs/ui/instrument-ring.mock.html`.
- **Accepted limits:** Moonstone's accent is nearly white, so "busy" reads as brightness there;
  the ring does not rotate, the camera frames the busy group; link pulses are gone in Rings; no
  light theme.

- [ ] **Step 3: The UI concept and the reference themes**

In `docs/ui-concept.md`:

- Section 1: the line "One idea per screen. … No dashboards of widgets." gains "The map's
  panels appear only at its zoomed-in level."
- Section 2: rewrite the first paragraph, the token table rows for Background, Map card, Side
  panel, Left rail, Type and Depth, and the Themes subsection, to describe the gradient, glass,
  Geist, seven accent themes, the fixed grey ramp, `base.json` beside `themes.json`, and the
  contrast rule (each pair checked at the lightest and the darkest point of the page).
- Section 3: rewrite the Rings bullets (rim, titles, spikes, web, colour), add "Zoomed in" (the
  180% line, the seven panels, the Today button, the rail held shut), and change the side panel
  and Today button paragraphs to match Task C6.
- Section 6: "in every theme (8)" becomes "(7)".
- Set `last-updated: 2026-12-15`.

Replace `docs/ui/themes.json` with the content of `web/src/theme/themes.json`, and add
`docs/ui/base.json` as a copy of `web/src/theme/base.json`.

- [ ] **Step 4: Gates and commit**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
Expected: all pass.

```bash
git add "web/src/app/(map)/page.tsx" docs/ui-concept.md docs/ui/themes.json docs/ui/base.json \
  vault/decisions/2026-12-15-decision-17-one-glass-look-with-accent-themes.md
git commit -m "feat(map): the real write history on the map; records for the glass look

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
scripts/finish-task.sh
```

- [ ] **Step 5: The hosted database (needs Danijel's yes)**

The hosted dev project does not get migrations by itself. Until `map_writes` is applied there,
the hosted map loads with no write history (stub spikes, "No write history yet."), which is the
designed fallback. Ask Danijel before running:

```bash
supabase migration list
supabase db push
```

Then open the hosted map and check that spikes and Recent writes appear.

- [ ] **Step 6: Wrap up**

Run `/wrapup`. The session note's "How to test" section carries the walkthrough below.

## How to test (for Danijel, after the join)

1. Pull `develop`, run `pnpm install` and `pnpm dev:web`, open `http://localhost:3000/dev/map?inbox=2`.
   Expected: a grey gradient page, a glass rail, Geist text, and Rings as the instrument ring
   with group names round it.
2. Press the Today button. Expected: the ring grows toward the busiest group, the rail folds to
   icons, seven panels rise from the bottom, and the zoom reads 180% or more.
3. Click a row in Recent writes. Expected: that note is selected and the side panel shows only
   that note.
4. Press Fit. Expected: 100%, panels gone, rail back.
5. Open the account menu, Appearance. Expected: seven swatches; choosing one changes only the
   accent colour.
6. Visit Vault, Inbox, Gallery and Settings. Expected: same layouts as before, on glass.

## Execution DAG

**Dependencies**

| Task | Depends on        | Why                                                                                  |
| ---- | ----------------- | ------------------------------------------------------------------------------------ |
| 0    | nothing           | The shared type                                                                      |
| A1   | nothing           | Tokens                                                                               |
| A2   | A1                | Same stylesheets as A1's branch; fonts sit on the new tokens                         |
| A3   | A1, A2            | Uses `--glass`, `--blur`; edits the same stylesheets as A2                           |
| A4   | A3                | Browser tests of the finished look                                                   |
| B1   | nothing           | The migration                                                                        |
| B2   | 0, B1             | Loads what B1 answers, typed by Task 0                                               |
| C1   | 0, Track A merged | `MapWrites`; Track A must be in so the two tracks do not edit the same files at once |
| C2   | Track A merged    | Layout only                                                                          |
| C4   | Track A merged    | Camera only                                                                          |
| C3   | C1, C2            | Draws marks on the rim                                                               |
| C5   | Track A merged    | The fold provider                                                                    |
| C6   | C3, C4, C5        | Wires all of it                                                                      |
| C7   | C6                | Browser tests                                                                        |
| J1   | Track B, Track C  | Real data into the finished map                                                      |

**Parallel batches**

| Wave | Runs at the same time                                            |
| ---- | ---------------------------------------------------------------- |
| 1    | Task 0 (minutes, on `develop`)                                   |
| 2    | Track A (A1 → A2 → A3 → A4) and Track B (B1 → B2), two worktrees |
| 3    | Inside Track C's worktree: C1, C2, C4 and C5 as four subagents   |
| 4    | C3 (C6 waits for it)                                             |
| 5    | C6, then C7                                                      |
| 6    | J1                                                               |

Track B has no file in common with Track A or Track C, so it can run at any time after Task 0
and only has to be merged before J1.

**Critical path:** 0 → A1 → A2 → A3 → A4 → C2 → C3 → C6 → C7 → J1. Track C's own chain (rim,
drawing, wiring, browser tests) is the longest part of it.

## Danijel does by hand

- Say yes to `supabase db push` for the hosted dev project (Task J1, Step 5).
- Look at the seven themes once the look has merged; any accent that reads badly on glass is a
  one-line change in `web/src/theme/themes.json`.
