import { describe, expect, it } from "vitest";
import { afterMediaError, MEDIA_REFRESHES } from "./media";

describe("afterMediaError", () => {
  it("gives up on a file that never loaded: the browser cannot play it", () => {
    expect(afterMediaError({ loaded: false, refreshes: 0 })).toBe("fail");
  });

  it("asks for a fresh link once when a file that was playing fails (its link expired)", () => {
    expect(afterMediaError({ loaded: true, refreshes: 0 })).toBe("refresh");
  });

  it("gives up when the fresh link fails before it loads, so it never loops", () => {
    expect(MEDIA_REFRESHES).toBe(1);
    expect(afterMediaError({ loaded: true, refreshes: 1 })).toBe("fail");
    expect(afterMediaError({ loaded: false, refreshes: 1 })).toBe("fail");
  });
});
