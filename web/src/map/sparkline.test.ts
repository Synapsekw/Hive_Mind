import { expect, it } from "vitest";
import { daySeries } from "./sparkline";

it("sums agent writes per day across members", () => {
  const s = daySeries({
    today: 3,
    perMember: [],
    days: [
      { day: 0, member: "a", count: 2 },
      { day: 0, member: "b", count: 1 },
      { day: 13, member: "a", count: 4 },
    ],
  });
  expect(s).toHaveLength(14);
  expect(s[0]).toBe(3);
  expect(s[13]).toBe(4);
  expect(s[5]).toBe(0);
});
