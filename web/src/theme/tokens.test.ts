import { describe, expect, it } from "vitest";
import { css } from "./colour";
import { THEMES } from "./look";
import {
  accentTokens,
  baseTokens,
  FRESH_STEPS,
  ramp,
  themeOf,
  tokens,
  topicColours,
} from "./tokens";
import base from "./base.json";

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
    expect(h["--active-bg"]).toBe(h["--fill-on"]);
    expect(h["--active-bg"]).toMatch(/^rgba\(245, 181, 68, 0\.\d+\)$/);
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

describe("ramp", () => {
  it("has eight steps that start and end on the record's colours", () => {
    const r = ramp();
    expect(r).toHaveLength(FRESH_STEPS);
    expect(css(r[0]!)).toBe(base.ramp[0]);
    expect(css(r[7]!)).toBe(base.ramp[2]);
    expect(tokens("honey")["--fresh-0"]).toBe(base.ramp[0]);
    expect(tokens("honey")["--fresh-7"]).toBe(base.ramp[2]);
  });

  it("has eight different steps", () => {
    expect(new Set(ramp().map(css)).size).toBe(8);
  });
});

describe("topicColours", () => {
  it("gives eight different colours per theme", () => {
    for (const { id } of THEMES) {
      const c = topicColours(themeOf(id)).map(css);
      expect(c).toHaveLength(8);
      expect(new Set(c).size, id).toBe(8);
    }
  });

  it("gives near-greys to a theme whose accent has almost no chroma", () => {
    for (const c of topicColours(themeOf("moonstone"))) {
      const spread = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
      expect(spread).toBeLessThan(0.08);
    }
  });
});

describe("themeOf", () => {
  it("throws on an unknown id", () => {
    expect(() => themeOf("nope")).toThrow("unknown theme: nope");
    expect(() => themeOf("paper")).toThrow("unknown theme: paper");
  });
});
