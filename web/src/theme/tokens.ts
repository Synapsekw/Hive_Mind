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
      const l = Number((0.68 + k * 0.04).toFixed(3));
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
  const active = alpha(t.accent, base.active);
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
