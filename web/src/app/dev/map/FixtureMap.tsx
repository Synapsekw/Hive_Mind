"use client";

import { useEffect, useState } from "react";
import { HiveMap } from "../../../map/Map";
import type { MapPayload, MapWrites } from "../../../map/types";

type Snapshot = { payload: MapPayload; writes: MapWrites; now: number };

// Local simulation only. The same snapshot path as a real server refresh.
function sample(s: Snapshot, index: number, now: number): Snapshot {
  const member = s.payload.members.find((m) => m.is_me)!.id;
  const agents = s.payload.agents.filter((a) => a.member_id === member);
  const notes = s.payload.nodes.filter(
    (n) => n.member_id === member && !n.locked && n.kind === "note",
  );
  if (!agents.length || !notes.length) return s;
  const a = agents[index % agents.length],
    n = notes[index % notes.length];
  const at = new Date(now).toISOString();
  const day = at.slice(0, 10);
  const row = {
    at,
    note_id: n.id,
    agent_id: a.id,
    member_id: member,
    by_agent: true,
  };
  const same = (d: MapWrites["days"][number]) =>
    d.note_id === n.id && d.day === day;
  const count = (s.writes.days.find(same)?.count ?? 0) + 1;
  return {
    now,
    payload: {
      ...s.payload,
      agents: s.payload.agents.map((m) =>
        m.member_id === member ? { ...m, last_used_at: at } : m,
      ),
      nodes: s.payload.nodes.map((m) =>
        m === n ? { ...m, updated_at: at, agent_id: a.id, by_agent: true } : m,
      ),
    },
    writes: {
      counts: { ...s.writes.counts, [n.id]: (s.writes.counts[n.id] ?? 0) + 1 },
      recent: [row, ...s.writes.recent].slice(0, 50),
      days: [
        ...s.writes.days.filter((d) => !same(d)),
        { day, note_id: n.id, count },
      ],
    },
  };
}

export function FixtureMap({
  live,
  inbox,
  ...initial
}: Snapshot & { live: boolean; inbox?: number }) {
  const [data, setData] = useState(() =>
    live ? sample(initial, 0, initial.now) : initial,
  );
  useEffect(() => {
    if (!live) return;
    let index = 0;
    const timer = setInterval(() => {
      if (document.hidden) return;
      const at = Date.now(),
        next = ++index;
      setData((s) => sample(s, next, at));
    }, 4500);
    return () => clearInterval(timer);
  }, [live]);
  const p = data.payload,
    writing = data.writes.recent[0],
    reading = p.nodes.find(
      (n) =>
        n.kind === "note" &&
        !n.locked &&
        n.id !== writing?.note_id &&
        n.topic !== p.nodes.find((w) => w.id === writing?.note_id)?.topic,
    );
  const sampleActivity = live
    ? [
        {
          member: writing?.member_id,
          agent: writing?.agent_id,
          note: writing?.note_id,
          kind: "write",
          started: typeof performance === "undefined" ? 0 : performance.now(),
          age: 1,
        },
        {
          member: p.members[2]?.id,
          agent: null,
          note: reading?.id,
          kind: "read",
          age: 0,
        },
        { member: p.members[1]?.id, agent: null, kind: "present" },
        {
          member: p.agents[3]?.member_id,
          agent: p.agents[3]?.id,
          kind: "present",
        },
      ]
    : undefined;
  return (
    <HiveMap {...data} inbox={inbox} sampleActivity={sampleActivity} demo />
  );
}
