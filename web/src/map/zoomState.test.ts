import { describe, expect, it } from "vitest";
import { advanceZoom, ZOOM_IN_K, zoomedIn } from "./zoomState";

describe("zoomedIn", () => {
  it("is the 180% line, in Rings only", () => {
    expect(ZOOM_IN_K).toBe(1.8);
    expect(zoomedIn("rings", 1.79)).toBe(false);
    expect(zoomedIn("rings", 1.8)).toBe(true);
    expect(zoomedIn("rings", 3)).toBe(true);
    expect(zoomedIn("timeline", 3)).toBe(false);
  });
});

it("reverses from the visible frame and lands exactly at both ends", () => {
  const midway = advanceZoom(0, true, 160, false);
  expect(midway).toBeGreaterThan(0.2);
  expect(midway).toBeLessThan(0.75);
  expect(advanceZoom(midway, false, 80, false)).toBeCloseTo(midway / 2);
  expect(advanceZoom(midway, true, 500, false)).toBe(1);
  expect(advanceZoom(midway, false, 500, false)).toBe(0);
  expect(advanceZoom(midway, false, 0, true)).toBe(0);
  expect(advanceZoom(midway, true, 0, true)).toBe(1);
});
