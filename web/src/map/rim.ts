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
