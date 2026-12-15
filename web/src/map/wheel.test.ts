import { it, expect } from "vitest";
import { wheelItems, stepWheel, wheelGesture, wheelOffset } from "./wheel";

const wheel = wheelItems(
  [[0, 1], [2], [3, 4, 5]],
  [true, false, false, true, true, true],
);
it("retains the visible rim order and skips empty groups", () => {
  expect(wheel.map((n) => n.i)).toEqual([0, 3, 4, 5]);
  expect(wheel[1]).toMatchObject({ group: 2, rank: 1, count: 3 });
  expect(stepWheel(wheel, 0, -1, false)).toBe(3);
  expect(stepWheel(wheel, 3, 1, false)).toBe(0);
  expect(stepWheel(wheel, 0, 1, true)).toBe(1);
  expect(stepWheel(wheel, 3, -1, true)).toBe(0);
  expect(stepWheel([], 0, 1, true)).toBe(0);
  expect(stepWheel(wheel.slice(1), 1, 1, true)).toBe(1);
});
it("moves through the short arc across the seam", () => {
  expect(wheelOffset(0, 299, 300)).toBe(1);
  expect(wheelOffset(299, 0, 300)).toBe(-1);
  expect(wheelOffset(1, 0, 2)).toBe(1);
});
it("accumulates small deltas, one folder per gesture and a bounded fling", () => {
  let g = wheelGesture(null, 8, 100, false);
  expect(g.steps).toBe(0);
  g = wheelGesture(g, 72, 112, false);
  expect(g.steps).toBe(1);
  expect(wheelGesture(null, -5400, 320, false).steps).toBe(-5);
  let f = wheelGesture(null, 50, 900, true);
  expect(f.steps).toBe(1);
  expect(wheelGesture(f, 40, 950, true).steps).toBe(0);
  expect(wheelGesture(f, -64, 960, true).steps).toBe(-1);
  expect(wheelGesture(f, 40, 1400, true).steps).toBe(1);
});
