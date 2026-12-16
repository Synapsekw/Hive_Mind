import { describe, it, expect } from "vitest";
import { changedLines } from "./review";

describe("review comparison", () => {
  it("keeps all proposed text and separates a removed line from its replacement", () => {
    const rows = changedLines("one\ntwo\nthree", "one\nsecond\nthree");
    expect(rows).toEqual([
      { kind: "same", line: "one" },
      { kind: "remove", line: "two" },
      { kind: "add", line: "second" },
      { kind: "same", line: "three" },
    ]);
  });
  it("handles a large replacement and consecutive blank lines without dropping content", () => {
    const old = "a\n".repeat(9000),
      latest = "b\n\n".repeat(9000);
    const rows = changedLines(old, latest);
    expect(
      rows
        .filter((x) => x.kind !== "remove")
        .map((x) => x.line)
        .join("\n"),
    ).toBe(latest);
    expect(
      rows
        .filter((x) => x.kind !== "add")
        .map((x) => x.line)
        .join("\n"),
    ).toBe(old);
  });
});
