import type { MapModel, MapWrites } from "./types";

export type HistoryRange = 14 | 28 | "all";
export type HistoryRow = { i: number; count: number };
type Bar = {
  key: string;
  total: number;
  rows: HistoryRow[];
};

const DAY = 86_400_000;
const bar = (key: string): Bar => ({ key, total: 0, rows: [] });

/** Keep recorded writes and creation dates separate. Only the former have a 28-day limit. */
export function historyData(
  model: MapModel,
  writes: MapWrites,
  now: number,
  lit: boolean[],
) {
  const days = Array.from({ length: 28 }, (_, index) =>
    bar(new Date(now - (27 - index) * DAY).toISOString().slice(0, 10)),
  );
  const byDay = new Map(days.map((d) => [d.key, d]));
  const byMonth = new Map<string, Bar>();
  const readable = new Map<string, number>();
  for (const n of model.nodes) {
    if (!lit[n.i] || n.locked || (n.kind !== "note" && n.kind !== "file"))
      continue;
    if (n.kind === "note" && n.id !== null) readable.set(n.id, n.i);
    if (!n.createdAt) continue;
    const key = new Date(n.createdAt).toISOString().slice(0, 7);
    const month = byMonth.get(key) ?? bar(key);
    month.rows.push({ i: n.i, count: 1 });
    month.total++;
    byMonth.set(key, month);
  }
  for (const { note_id, day, count } of writes.days) {
    const i = readable.get(note_id);
    const bucket = byDay.get(day);
    if (i === undefined || !bucket || !(count > 0)) continue;
    bucket.rows.push({ i, count });
    bucket.total += count;
  }
  for (const d of days) d.rows.sort((a, b) => b.count - a.count);
  const months = [...byMonth.values()].sort((a, b) =>
    a.key.localeCompare(b.key),
  );
  for (const m of months)
    m.rows.sort(
      (a, b) => model.nodes[b.i].createdAt - model.nodes[a.i].createdAt,
    );
  return { days, months };
}

/** Day keys survive a refresh. The monthly archive pages through populated months only. */
export function historyWindow(
  { days, months }: ReturnType<typeof historyData>,
  requested?: HistoryRange,
  key?: string,
) {
  const at = days.findIndex((d) => d.key === key);
  let range = requested;
  if (!range) {
    if (at >= 0) range = at < 14 ? 28 : 14;
    else if (key && months.some((m) => m.key === key.slice(0, 7)))
      range = "all";
    else if (days.slice(-14).some((d) => d.total)) range = 14;
    else range = days.some((d) => d.total) ? 28 : "all";
  }
  if (range === "all" && !months.length) range = 14;
  const buckets = range === "all" ? months : days.slice(-range);
  const target = range === "all" ? key?.slice(0, 7) : key;
  let index = buckets.findIndex((b) => b.key === target);
  if (index < 0) index = range === 14 && at >= 0 ? 0 : buckets.length - 1;
  const end =
    range === "all"
      ? buckets.length - Math.floor((buckets.length - 1 - index) / 14) * 14
      : buckets.length;
  const bars =
    range === "all" ? buckets.slice(Math.max(0, end - 14), end) : buckets;
  return {
    range,
    bars,
    selected: buckets[index],
    previous: buckets[index - 1]?.key,
    next: buckets[index + 1]?.key,
  };
}
