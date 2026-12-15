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
