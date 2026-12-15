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
