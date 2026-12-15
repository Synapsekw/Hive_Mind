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
      expect(contrast(rgb(t["--muted"]!), active)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(rgb(t["--fg"]!), fill)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
