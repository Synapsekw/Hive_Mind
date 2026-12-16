import type { MapPayload } from "./types";
export type MemoryActor = {
  id: string;
  agent: string | null;
  name: string;
  member: string;
  owner: string;
  kind: "read" | "write" | "present";
  note: string | null;
  title: string;
  age: number;
  started?: number;
  slot: number;
};
export function direction(kind: MemoryActor["kind"]) {
  return kind === "write" ? 1 : kind === "read" ? -1 : 0;
}
export function activityRows(payload: MapPayload, raw: unknown): MemoryActor[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Map(
    payload.nodes
      .filter((n) => !n.locked && n.kind === "note")
      .map((n) => [n.id, n]),
  );
  const actors = new Map<string, MemoryActor>();
  for (const r of raw.slice(0, 24)) {
    if (!r || typeof r !== "object") continue;
    const m = payload.members.find((x) => x.id === r.member);
    if (!m) continue;
    const agent = payload.agents.find(
      (a) => a.id === r.agent && a.member_id === m.id,
    );
    if (r.agent !== null && !agent) continue;
    const id = agent?.id ?? m.id;
    if (actors.has(id)) continue;
    const n =
      typeof r.age === "number" &&
      r.age >= 0 &&
      r.age < 12 &&
      (r.kind === "read" || r.kind === "write")
        ? allowed.get(r.note)
        : null;
    actors.set(id, {
      id,
      member: m.id,
      name: agent?.name || agent?.provider || m.display_name,
      owner: m.display_name,
      agent: agent?.id ?? null,
      kind: n ? r.kind : "present",
      note: n?.id ?? null,
      title: n?.title || "",
      age: n ? r.age : 0,
      ...(n && Number.isFinite(r.started) ? { started: r.started } : {}),
      slot: 0,
    });
  }
  const slots = [0, 1, 2, 3];
  return [...actors.values()]
    .sort(
      (a, b) =>
        Number(!a.note) - Number(!b.note) ||
        a.age - b.age ||
        a.id.localeCompare(b.id),
    )
    .slice(0, 4)
    .map((a) => {
      const place =
        slots.find((x) => Boolean(x >= 2) === Boolean(a.agent)) ?? slots[0];
      slots.splice(slots.indexOf(place), 1);
      return { ...a, slot: place };
    });
}
