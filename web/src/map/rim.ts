// The instrument ring's geometry: every note and file has a slot on a band (the rim) inside its
// group's sector, newest first; the group's hub sits on the band's inner edge, the agents on a
// small circle round the index, the group names on one circle outside the spikes. Pure.
import { byFreshness, parts, type RingsLayout } from "./layouts";
import type { MapModel } from "./types";

export const RIM = {
  CX: 500,
  CY: 380,
  /** The band's inner radius. */
  R: 188,
  /** The band's width. */
  BAND: 68,
  /** A full-length spike. */
  SPIKE: 76,
  HUB: 174,
  AGENT: 64,
  /** The circle the group names sit on. */
  LABEL: 350,
} as const;

/**
 * Neighbours in one lane aim to be at least this far apart (box units) along the band's middle.
 * A target, not a promise: the band has at most MAX_LANES lanes, so in a very large hive the
 * step can come out smaller.
 */
const MIN_STEP = 3;
const MAX_LANES = 6;
const NAME_MAX = 44;
const TAU = Math.PI * 2;

export type RimLayout = {
  pos: [number, number][];
  /** Per node: its angle in radians. NaN for the index and the agents. */
  angle: Float32Array;
  /** Per node: its lane, 0 the innermost. 0 for everything that is not a note or a file. */
  lane: Uint8Array;
  /** How many lanes the band is cut into: 1 unless the hive is too big for one. */
  lanes: number;
  /** Per group: its sector and the angle between neighbouring slots. */
  sectors: { a0: number; a1: number; mid: number; step: number }[];
  /** Per group: its notes and files in slot order (newest note first, files last). */
  order: number[][];
  labels: RingsLayout["labels"];
};

const polar = (r: number, a: number): [number, number] => [
  RIM.CX + r * Math.cos(a),
  RIM.CY + r * Math.sin(a),
];

const cut = (name: string) =>
  name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1).trimEnd()}…` : name;

export function rimLayout(model: MapModel): RimLayout {
  const p = parts(model);
  const count = model.nodes.length;
  const pos: [number, number][] = Array.from({ length: count }, () => [
    RIM.CX,
    RIM.CY,
  ]);
  const angle = new Float32Array(count).fill(NaN);
  const lane = new Uint8Array(count);

  // The tightest sector decides the lanes for the whole ring, so every band looks alike.
  const middle = RIM.R + RIM.BAND / 2;
  let tight = Infinity;
  p.items.forEach((list, t) => {
    if (list.length > 0)
      tight = Math.min(tight, (p.sec[t]!.w * middle) / list.length);
  });
  const lanes =
    tight === Infinity
      ? 1
      : Math.max(1, Math.min(MAX_LANES, Math.ceil(MIN_STEP / tight)));

  const order: number[][] = [];
  const sectors: RimLayout["sectors"] = [];
  const labels: RimLayout["labels"] = [];
  p.items.forEach((list, t) => {
    const s = p.sec[t]!;
    const notes = byFreshness(
      model,
      list.filter((i) => model.nodes[i]!.kind === "note"),
    );
    const files = byFreshness(
      model,
      list.filter((i) => model.nodes[i]!.kind === "file"),
    );
    const ordered = [...notes, ...files];
    const slots = Math.max(1, Math.ceil(ordered.length / lanes));
    const step = s.w / slots;
    ordered.forEach((i, j) => {
      const a = s.a0 + (Math.floor(j / lanes) + 0.5) * step;
      const l = j % lanes;
      angle[i] = a;
      lane[i] = l;
      pos[i] = polar(RIM.R + (RIM.BAND * (l + 0.5)) / lanes, a);
    });
    const hub = p.hubs[t]!;
    angle[hub] = s.mid;
    pos[hub] = polar(RIM.HUB, s.mid);
    order.push(ordered);
    sectors.push({ a0: s.a0, a1: s.a0 + s.w, mid: s.mid, step });
    const [x, y] = polar(RIM.LABEL, s.mid);
    const c = Math.cos(s.mid);
    labels.push({
      text: `${cut(model.topics[t]!.name)} · ${ordered.length}`,
      x,
      y,
      align: c > 0.25 ? "left" : c < -0.25 ? "right" : "centre",
    });
  });

  p.agents.forEach((i, j) => {
    pos[i] = polar(RIM.AGENT, -TAU / 4 + (j * TAU) / p.agents.length);
  });
  return { pos, angle, lane, lanes, sectors, order, labels };
}

/** A note with no writes still shows where its spike would be. */
export const STUB = 3;

/** How far a spike reaches beyond the band, for a write mark of 0 to 1. */
export const spikeLength = (reach: number) =>
  reach > 0 ? STUB + (RIM.SPIKE - STUB) * reach : STUB;

const mod = (a: number) => ((a % TAU) + TAU) % TAU;

/**
 * The note or file whose slot is under (x, y), in box units: anywhere along its tick or title
 * across the band, or on its spike beyond it. `out(i)` is how far i's spike reaches beyond the
 * band; `slop` is how far outside its own slot a pointer may still pick it (so a filtered-out
 * neighbour never swallows the click). Only `eligible(i)` nodes count. Null outside the rim.
 */
export function rimHit(
  rim: RimLayout,
  x: number,
  y: number,
  o: {
    eligible: (i: number) => boolean;
    out: (i: number) => number;
    slop: number;
  },
): number | null {
  const r = Math.hypot(x - RIM.CX, y - RIM.CY);
  const outer = RIM.R + RIM.BAND;
  if (r < RIM.R - o.slop || r > outer + RIM.SPIKE + o.slop) return null;
  const a = Math.atan2(y - RIM.CY, x - RIM.CX);
  const slopA = o.slop / r;
  const h = RIM.BAND / rim.lanes;
  let best: number | null = null;
  let score = Infinity;
  rim.sectors.forEach((s, t) => {
    const list = rim.order[t]!;
    if (list.length === 0) return;
    // The pointer's angle from the sector's start, in (-PI, PI].
    let d = mod(a - s.a0);
    if (d > Math.PI) d -= TAU;
    if (d < -slopA || d > s.a1 - s.a0 + slopA) return;
    const slots = Math.ceil(list.length / rim.lanes);
    const at = Math.floor(d / s.step);
    const span = Math.min(8, Math.ceil(slopA / s.step));
    for (let c = at - span; c <= at + span; c++) {
      if (c < 0 || c >= slots) continue;
      // The arc from the pointer to the slot's edge: 0 inside the slot.
      const arc = Math.max(0, Math.abs(d - (c + 0.5) * s.step) - s.step / 2);
      if (arc > slopA) continue;
      for (let l = rim.lanes - 1; l >= 0; l--) {
        const i = list[c * rim.lanes + l];
        if (i === undefined || !o.eligible(i)) continue;
        const r0 = RIM.R + h * l;
        const r1 = RIM.R + h * (l + 1);
        const reach = outer + o.out(i);
        // Beyond the band every lane's spike starts at the band's edge.
        const off =
          r > outer
            ? Math.max(0, r - reach)
            : r < r0
              ? r0 - r
              : r > r1
                ? r - r1
                : 0;
        if (off > o.slop) continue;
        const sc = off * 4 + arc * r;
        if (sc < score) {
          score = sc;
          best = i;
        }
      }
    }
  });
  return best;
}
