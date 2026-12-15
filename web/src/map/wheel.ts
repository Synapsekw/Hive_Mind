// The reader unrolls multiple lanes in rim order. It only draws the slots
// next to the reading point, even if thousands of notes belong to one group.
export type WheelItem = {
  i: number;
  group: number;
  rank: number;
  count: number;
};
export function wheelItems(order: number[][], lit: boolean[]): WheelItem[] {
  return order.flatMap((group, g) => {
    const visible = group.filter((i) => lit[i]);
    return visible.map((i, j) => ({
      i,
      group: g,
      rank: j + 1,
      count: visible.length,
    }));
  });
}
export const wrapIndex = (i: number, n: number) => (n ? ((i % n) + n) % n : 0);
export function wheelOffset(to: number, from: number, n: number) {
  const d = wrapIndex(to - from, n);
  return d > n / 2 ? d - n : d;
}
export function stepWheel(
  items: WheelItem[],
  at: number,
  steps: number,
  byGroup: boolean,
) {
  const item = items[at];
  if (!item) return 0;
  if (!byGroup) return wrapIndex(at + steps, items.length);
  if (item.count === items.length || !steps) return at;
  const start = at - item.rank + 1;
  if (steps > 0) return wrapIndex(start + item.count, items.length);
  const prev = wrapIndex(start - 1, items.length);
  return prev + 1 - items[prev]!.rank;
}

type Gesture = {
  at: number;
  rest: number;
  steps: number;
  direction: number;
  sent: boolean;
};
export function wheelGesture(
  prev: Gesture | null,
  delta: number,
  at: number,
  group: boolean,
): Gesture {
  const direction = Math.sign(delta);
  const same =
    prev && at - prev.at < 175 && prev.direction === direction ? prev : null;
  const amount = (same?.rest ?? 0) + delta;
  const unit = group ? 22 : 72;
  const count = Math.floor(Math.abs(amount) / unit);
  const steps =
    group && same?.sent ? 0 : direction * Math.min(group ? 1 : 5, count);
  return {
    steps: steps || 0,
    rest: amount % unit,
    at,
    direction,
    sent: !!(steps || same?.sent),
  };
}
