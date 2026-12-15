import { describe, expect, it } from "vitest";
import { ago, agoWords } from "./ago";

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

describe("agoWords", () => {
  it("says how long ago as words, for a screen reader", () => {
    expect(agoWords(0)).toBe("just now");
    expect(agoWords(-5)).toBe("just now");
    expect(agoWords(12_000)).toBe("12 seconds ago");
    expect(agoWords(60_000)).toBe("1 minute ago");
    expect(agoWords(5 * 60_000)).toBe("5 minutes ago");
    expect(agoWords(3_600_000)).toBe("1 hour ago");
    expect(agoWords(3 * 3_600_000)).toBe("3 hours ago");
    expect(agoWords(86_400_000)).toBe("1 day ago");
    expect(agoWords(2 * 86_400_000)).toBe("2 days ago");
  });
});
