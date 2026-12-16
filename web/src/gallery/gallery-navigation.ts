/** Index among loaded files only. Vertical moves retain a column until a short last row. */
export function keyIndex(
  key: string,
  current: number,
  count: number,
  columns: number,
) {
  switch (key) {
    case "ArrowLeft":
      return (current + count - 1) % count;
    case "ArrowRight":
      return (current + 1) % count;
    case "ArrowUp":
      return current < columns ? current : current - columns;
    case "ArrowDown":
      return (Math.floor(current / columns) + 1) * columns >= count
        ? current
        : Math.min(current + columns, count - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** Accumulate small trackpad deltas, with a pause after each deliberate step. */
export function wheelStep() {
  let distance = 0;
  let lastEvent = -Infinity;
  let lastStep = -Infinity;
  return (delta: number, time: number) => {
    if (time - lastStep < 230) return 0;
    if (time - lastEvent > 180) distance = 0;
    lastEvent = time;
    distance += delta;
    if (Math.abs(distance) <= 24) return 0;
    const step = Math.sign(distance);
    distance = 0;
    lastStep = time;
    return step;
  };
}
