// Agent positions belong to the layout. These signals travel by id, so a refresh
// or regroup can never send a write to whichever note happens to take the old slot.
import { useEffect, useState } from "react";
import { agentStatus } from "./graph";
import type { MapPayload, MapWrites } from "./types";

export type AgentMark = { arcs: number; phase: number; spin: number };
type Trail = { agentId: string; noteId: string; t0: number };
export type RingSignals = {
  actors?: import("./activity").MemoryActor[];
  focus?: string;
  live: Map<string, AgentMark>;
  trails: Trail[];
  member?: string;
  through: number;
};

// A single arc or a split one, with independent direction, speed and phase.
// The mark sticks with the agent even when two agents have the same provider.
export function agentMark(id: string): AgentMark {
  let seed = 2166136261;
  for (let j = 0; j < id.length; j++)
    seed = Math.imul(seed ^ id.charCodeAt(j), 16777619) >>> 0;
  return {
    arcs: seed & 1 ? 3 : 1,
    phase: (Math.PI * 2 * seed) / 4294967296,
    spin: (seed & 1 ? -1 : 1) * (1.5 + ((seed >>> 8) % 85) / 100),
  };
}

const MAX_AGE_MS = 60000;
const MAX_TRAILS = 4;

/** First sight of a hive establishes a baseline. Only a later snapshot can
 * start a trail, and only for the viewer's own, explicitly attributed writes.
 * 'now' is the snapshot's wall time. 'time' is the canvas clock in milliseconds.
 */
export function nextSignals(
  payload: MapPayload,
  writes: MapWrites,
  now: number,
  time: number,
  prev?: RingSignals,
): RingSignals {
  const member = payload.members.find((m) => m.is_me)?.id;
  const same = member !== undefined && prev?.member === member;
  const live = new Map<string, AgentMark>();
  const own = new Set<string>();
  for (const a of payload.agents) {
    if (a.member_id === member) own.add(a.id);
    if (agentStatus(a.last_used_at, now) === "connected")
      live.set(a.id, agentMark(a.id));
  }
  const trails: Trail[] = [];
  // The database and the server need not share a clock. A write already
  // visible in this snapshot must not look new on the next refresh.
  let through = same ? Math.max(prev.through, now) : now;
  for (const r of writes.recent) {
    const at = Date.parse(r.at);
    if (at > through) through = at;
  }
  if (same && through > prev.through && writes.recent.length) {
    const readable = new Set(
      payload.nodes
        .filter((n) => n.kind === "note" && !n.locked && n.member_id === member)
        .map((n) => n.id),
    );
    const seen = new Set<string>();
    for (const r of writes.recent) {
      const at = Date.parse(r.at);
      if (!(at > prev.through && Math.abs(now - at) <= MAX_AGE_MS)) continue;
      if (
        !r.by_agent ||
        r.member_id !== member ||
        !r.agent_id ||
        !own.has(r.agent_id) ||
        !readable.has(r.note_id)
      )
        continue;
      const key = r.note_id + ":" + r.at;
      if (seen.has(key)) continue;
      seen.add(key);
      trails.push({
        agentId: r.agent_id,
        noteId: r.note_id,
        t0: time + trails.length * 180,
      });
      if (trails.length === MAX_TRAILS) break;
    }
  }
  return { live, trails, through, member };
}

export function useRingSignals(
  payload: MapPayload,
  writes: MapWrites,
  now: number,
): RingSignals {
  const [signals, setSignals] = useState(() =>
    nextSignals(payload, writes, now, 0),
  );
  useEffect(() => {
    const time = performance.now();
    setSignals((prev) => nextSignals(payload, writes, now, time, prev));
  }, [payload, writes, now]);
  return signals;
}
