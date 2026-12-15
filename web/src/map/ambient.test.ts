import { describe, expect, it } from "vitest";
import { AMBIENT_FPS, nextFrameDelay } from "./ambient";

describe("nextFrameDelay", () => {
  it("caps ambient-only motion at 15 fps", () => {
    expect(AMBIENT_FPS).toBe(15);
    expect(
      nextFrameDelay({ moving: false, interactive: false, ambient: true }),
    ).toBe(1000 / 15);
  });

  it("runs every frame while the camera or an interaction moves", () => {
    expect(
      nextFrameDelay({ moving: true, interactive: false, ambient: true }),
    ).toBe(1000 / 60);
    expect(
      nextFrameDelay({ moving: false, interactive: true, ambient: false }),
    ).toBe(1000 / 60);
  });

  it("stops the loop when nothing runs", () => {
    expect(
      nextFrameDelay({ moving: false, interactive: false, ambient: false }),
    ).toBeNull();
  });
});
