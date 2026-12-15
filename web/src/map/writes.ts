// What the map draws from the write history (`map_writes`): a spike per note, which notes are
// being written to now, the feed, and the freshness grid. Pure; the database has already left
// out every note the viewer cannot read, and a locked node is skipped here as well.
import type { MapModel, MapPayload, MapWrites } from "./types";

/** The number of writes in 24 hours at which a spike is full length. */
export const SPIKE_CAP = 12;
/** A note written to within this long is "hot": it takes the accent. */
export const HOT_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** A spike's length, 0 to 1. The square root keeps one write visible next to twelve. */
export function spikeOf(count: number): number {
  if (!(count > 0)) return 0;
  return Math.min(1, Math.sqrt(count / SPIKE_CAP));
}

export type WriteMarks = {
  /** Per model node: spike length, 0 to 1. Notes only. */
  spike: Float32Array;
  /** Per model node: 1 when written to in the last hour. */
  hot: Uint8Array;
};

export function writeMarks(
  model: MapModel,
  writes: MapWrites,
  now: number,
): WriteMarks {
  const spike = new Float32Array(model.nodes.length);
  const hot = new Uint8Array(model.nodes.length);
  const last = new Map<string, number>();
  for (const r of writes.recent) {
    const t = Date.parse(r.at);
    if (Number.isFinite(t) && t > (last.get(r.note_id) ?? 0))
      last.set(r.note_id, t);
  }
  for (const n of model.nodes) {
    if (n.kind !== "note" || n.id === null || n.locked) continue;
    const count = writes.counts[n.id] ?? 0;
    spike[n.i] = spikeOf(count);
    // The feed holds only the 50 newest writes; a written note outside it goes by its last change.
    const at = Math.max(last.get(n.id) ?? 0, count > 0 ? n.updatedAt : 0);
    hot[n.i] = at > 0 && now - at <= HOT_MS ? 1 : 0;
  }
  return { spike, hot };
}

/**
 * Per group: how many of its notes are written to now (`marks.hot`). A note the viewer cannot
 * read never counts. The one measure of "busy": the instrument ring's accent band and glow, the
 * Today button's target (`busiestGroup`) and the Freshness grid's accent all go by it.
 */
export function hotCounts(model: MapModel, marks: WriteMarks): number[] {
  const out = new Array<number>(model.topics.length).fill(0);
  for (const n of model.nodes) {
    if (n.kind !== "note" || n.topic < 0 || n.locked) continue;
    if (marks.hot[n.i] === 1) out[n.topic] = (out[n.topic] ?? 0) + 1;
  }
  return out;
}

/**
 * The busiest group, the one the Today button zooms in on. With `marks`: the group with the most
 * notes written to now (the accent-coloured one); a tie, or no hot note at all, goes to the
 * largest number of writes in the last 24 hours, then (lowest index on a tie) to the group of
 * the newest readable note. Without `marks` the 24-hour sum decides first. Locked notes never
 * count.
 */
export function busiestGroup(
  model: MapModel,
  writes: MapWrites,
  marks?: WriteMarks,
): number | null {
  const sum = new Array<number>(model.topics.length).fill(0);
  let newest: { at: number; topic: number } | null = null;
  for (const n of model.nodes) {
    if (n.kind !== "note" || n.topic < 0 || n.locked) continue;
    if (!newest || n.updatedAt > newest.at)
      newest = { at: n.updatedAt, topic: n.topic };
    if (n.id !== null)
      sum[n.topic] = (sum[n.topic] ?? 0) + (writes.counts[n.id] ?? 0);
  }
  const hot = marks ? hotCounts(model, marks) : null;
  const top = hot ? Math.max(0, ...hot) : 0;
  // The groups still in the running: those with the most hot notes, or every group.
  const tied = (t: number) => top === 0 || hot![t] === top;
  let best = -1;
  sum.forEach((v, t) => {
    if (tied(t) && v > 0 && (best < 0 || v > sum[best]!)) best = t;
  });
  if (best >= 0) return best;
  if (top > 0)
    return newest && tied(newest.topic) ? newest.topic : hot!.indexOf(top);
  return newest?.topic ?? null;
}

export type FeedRow = {
  key: string;
  node: number;
  at: number;
  who: string;
  where: string;
  hot: boolean;
};

export function feedRows(
  model: MapModel,
  writes: MapWrites,
  now: number,
  limit = 6,
): FeedRow[] {
  const byId = new Map<string, number>();
  for (const n of model.nodes) if (n.id !== null) byId.set(n.id, n.i);
  const member = new Map(model.members.map((m) => [m.id, m.name]));
  const out: FeedRow[] = [];
  for (const r of writes.recent) {
    if (out.length >= limit) break;
    const i = byId.get(r.note_id);
    const n = i === undefined ? undefined : model.nodes[i];
    if (!n || n.kind !== "note" || n.locked) continue;
    const at = Date.parse(r.at);
    const owner = member.get(r.member_id) ?? "Someone";
    const agentAt = r.agent_id === null ? undefined : byId.get(r.agent_id);
    const agent =
      agentAt !== undefined && model.nodes[agentAt]?.kind === "agent"
        ? model.nodes[agentAt]
        : undefined;
    const who =
      agent !== undefined
        ? agent.title
        : r.by_agent
          ? `${owner}'s agent`
          : owner;
    out.push({
      key: `${r.note_id}:${r.at}`,
      node: n.i,
      at,
      who,
      where: `${model.topics[n.topic]?.name ?? "Notes"} / ${n.title}`,
      hot: now - at <= HOT_MS,
    });
  }
  return out;
}

export type FreshGrid = {
  groups: string[];
  days: number;
  /** groups x days, row by row, today in the last column; 0 to 1 against the busiest cell. */
  cells: Float32Array;
  /**
   * 1 where the cell is today's (UTC) and has at least one write; with the hot marks given, only
   * where its group also has a note written to now (`hotCounts`), so the grid's accent is the
   * ring's.
   */
  hot: Uint8Array;
};

export function freshGrid(
  model: MapModel,
  writes: MapWrites,
  now: number,
  days = 28,
  marks?: WriteMarks,
): FreshGrid {
  const busy = marks ? hotCounts(model, marks) : null;
  const groups = model.topics.map((t) => t.name);
  const cells = new Float32Array(groups.length * days);
  const hot = new Uint8Array(groups.length * days);
  const topicOf = new Map<string, number>();
  for (const n of model.nodes)
    if (n.kind === "note" && n.id !== null && !n.locked && n.topic >= 0)
      topicOf.set(n.id, n.topic);
  const today = Math.floor(now / DAY_MS);
  let max = 0;
  for (const d of writes.days) {
    const t = topicOf.get(d.note_id);
    if (t === undefined) continue;
    const back = today - Math.floor(Date.parse(`${d.day}T00:00:00Z`) / DAY_MS);
    if (!(back >= 0 && back < days)) continue;
    const at = t * days + (days - 1 - back);
    const v = (cells[at] ?? 0) + d.count;
    cells[at] = v;
    if (back === 0 && (!busy || (busy[t] ?? 0) > 0)) hot[at] = 1;
    if (v > max) max = v;
  }
  if (max > 0)
    for (let i = 0; i < cells.length; i++) cells[i] = (cells[i] ?? 0) / max;
  return { groups, days, cells, hot };
}

/** A small stable number from an id, for the sample data. */
function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++)
    h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Sample write history for the fixture hive: the development map and the tests. Only one group is
 * being written to now (the group of the most recently changed readable note), so the ring at rest
 * is grey with colour in one place: every other note changed within the hour gets its last write
 * an hour and a minute earlier and no 24-hour count, so it is not "hot".
 */
export function fixtureWrites(payload: MapPayload, now: number): MapWrites {
  const counts: Record<string, number> = {};
  const recent: MapWrites["recent"] = [];
  const days: MapWrites["days"] = [];
  let busy: { at: number; topic: string } | null = null;
  for (const n of payload.nodes) {
    if (n.kind !== "note" || n.locked) continue;
    const at = Date.parse(n.updated_at);
    if (Number.isFinite(at) && (!busy || at > busy.at))
      busy = { at, topic: n.topic };
  }
  for (const n of payload.nodes) {
    if (n.kind !== "note" || n.locked) continue;
    const at = Date.parse(n.updated_at);
    const age = now - at;
    const h = hash(n.id);
    const calm = age >= 0 && age <= HOT_MS && n.topic !== busy?.topic;
    if (age >= 0 && age < DAY_MS && !calm) counts[n.id] = 1 + (h % 7);
    if (age >= 0 && age < 28 * DAY_MS)
      days.push({
        note_id: n.id,
        day: new Date(at).toISOString().slice(0, 10),
        count: 1 + (h % 3),
      });
    recent.push({
      note_id: n.id,
      at: calm ? new Date(at - HOT_MS - 60_000).toISOString() : n.updated_at,
      member_id: n.member_id,
      by_agent: n.by_agent === true,
      agent_id: n.agent_id,
    });
  }
  recent.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return { counts, recent: recent.slice(0, 50), days };
}
