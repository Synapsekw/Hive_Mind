import { describe, expect, it } from "vitest";
import { swatch } from "./swatch";

describe("swatch", () => {
  it("is a split of the dark page and the theme's accent", () => {
    expect(swatch("honey")).toBe(
      "linear-gradient(135deg, #111214 0 50%, #f5b544 50% 100%)",
    );
  });
  it("falls back to the first theme for an unknown id", () => {
    expect(swatch("paper")).toBe(swatch("honey"));
  });
});
