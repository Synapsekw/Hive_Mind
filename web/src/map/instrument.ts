// Draws Rings as the instrument ring: the web of links inside, the rim band cut into one sector
// per group with a tick or a title for every note, a spike outside the rim for each note's
// writes in the last 24 hours, and the group names beyond. Grey at rest; the accent only where a
// note is being written to now. Geometry that only changes with the scene, the filter or the
// zoom step is kept as Path2Ds; a frame is a few dozen strokes and the titles that have room.
import type { Animating, FrameState, Palette } from "./renderer";
import { RIM, type RimLayout } from "./rim";
import type { Scene } from "./scene";
import type { MapModel } from "./types";

const TAU = Math.PI * 2;
/** At most this many links are drawn at rest. */
const WEB_MAX = 2000;
/** Neighbouring titles are at least this far apart on screen (px). */
const TITLE_GAP = 13;
/** A note with no writes still shows where its spike would be. */
const STUB = 3;
const DIM = 0.12;

const polar = (r: number, a: number): [number, number] => [
  RIM.CX + r * Math.cos(a),
  RIM.CY + r * Math.sin(a),
];

/** The inner and outer radius of a lane, with a little air on both sides. */
function laneSpan(rim: RimLayout, lane: number): [number, number] {
  const h = RIM.BAND / rim.lanes;
  const pad = Math.min(3, h * 0.2);
  return [RIM.R + h * lane + pad, RIM.R + h * (lane + 1) - pad];
}

/**
 * Every how-many-th note of a group gets its title at scale `s` (screen px per box unit): 1
 * when every title has room, more when they are dense, 0 when the band is cut into lanes.
 */
export function titleEvery(rim: RimLayout, group: number, s: number): number {
  if (rim.lanes > 1) return 0;
  const stepPx = rim.sectors[group]!.step * (RIM.R + RIM.BAND / 2) * s;
  return stepPx > 0 ? Math.max(1, Math.ceil(TITLE_GAP / stepPx)) : 0;
}

type Paths = {
  ticks: Path2D[]; // per freshness level
  dim: Path2D; // filtered-out notes
  hotTicks: Path2D;
  spikes: Path2D;
  hotSpikes: { path: Path2D; width: number }[]; // per group
  /** Per group: does any of its notes stay lit? */
  groupOn: boolean[];
};

type Cache = {
  web: Path2D;
  bands: Path2D[];
  hotBand: boolean[];
  paths: Paths | null;
  every: number[];
  lit: boolean[] | null;
};

const caches = new WeakMap<Scene, Cache>();

function wedge(p: Path2D, a0: number, a1: number, r0: number, r1: number) {
  p.moveTo(...polar(r1, a0));
  p.arc(RIM.CX, RIM.CY, r1, a0, a1);
  p.lineTo(...polar(r0, a1));
  p.arc(RIM.CX, RIM.CY, r0, a1, a0, true);
  p.closePath();
}

/** A link: a curve between two slots, bowed toward the centre. */
function curve(p: Path2D, a: number, b: number) {
  const [x1, y1] = polar(RIM.R - 2, a);
  const [x2, y2] = polar(RIM.R - 2, b);
  p.moveTo(x1, y1);
  p.quadraticCurveTo(
    RIM.CX + ((x1 + x2) / 2 - RIM.CX) * 0.25,
    RIM.CY + ((y1 + y2) / 2 - RIM.CY) * 0.25,
    x2,
    y2,
  );
}

const onRim = (model: MapModel, i: number) => {
  const k = model.nodes[i]?.kind;
  return k === "note" || k === "file";
};

function cacheFor(scene: Scene, model: MapModel, rim: RimLayout): Cache {
  let c = caches.get(scene);
  if (c) return c;
  const web = new Path2D();
  let drawn = 0;
  for (const [u, v] of model.edges) {
    if (drawn >= WEB_MAX) break;
    if (!onRim(model, u) || !onRim(model, v)) continue;
    curve(web, rim.angle[u]!, rim.angle[v]!);
    drawn++;
  }
  const bands = rim.sectors.map((s) => {
    const p = new Path2D();
    wedge(p, s.a0, s.a1, RIM.R, RIM.R + RIM.BAND);
    return p;
  });
  const hotBand = rim.order.map((list) =>
    list.some((i) => scene.marks?.hot[i] === 1),
  );
  c = { web, bands, hotBand, paths: null, every: [], lit: null };
  caches.set(scene, c);
  return c;
}

function build(
  scene: Scene,
  model: MapModel,
  rim: RimLayout,
  lit: boolean[],
  every: number[],
): Paths {
  const ticks = Array.from({ length: 8 }, () => new Path2D());
  const dim = new Path2D();
  const hotTicks = new Path2D();
  const spikes = new Path2D();
  const hotSpikes = rim.sectors.map((s) => ({
    path: new Path2D(),
    width: Math.min(5, Math.max(0.6, s.step * (RIM.R + RIM.BAND) * 0.6)),
  }));
  const groupOn = rim.order.map(() => false);
  const out = RIM.R + RIM.BAND + 4;
  rim.order.forEach((list, t) => {
    list.forEach((i, j) => {
      const n = model.nodes[i]!;
      const a = rim.angle[i]!;
      const on = lit[i] !== false;
      if (on) groupOn[t] = true;
      const hot = scene.marks?.hot[i] === 1;
      const titled = every[t]! > 0 && j % every[t]! === 0 && !n.locked;
      if (!titled) {
        const [r0, r1] = laneSpan(rim, rim.lane[i]!);
        const level = scene.fresh[i] ?? 0;
        const len = (r1 - r0) * (0.25 + (0.6 * level) / 7);
        const p = !on ? dim : hot ? hotTicks : ticks[level]!;
        p.moveTo(...polar(r0, a));
        p.lineTo(...polar(r0 + len, a));
      }
      if (!on) return;
      const reach = scene.marks?.spike[i] ?? 0;
      const len = reach > 0 ? STUB + (RIM.SPIKE - STUB) * reach : STUB;
      const p = hot ? hotSpikes[t]!.path : spikes;
      p.moveTo(...polar(out, a));
      p.lineTo(...polar(out + len, a));
    });
  });
  return { ticks, dim, hotTicks, spikes, hotSpikes, groupOn };
}

const cuts = new Map<string, string>();

/** `text` cut to fit `room` px, with an ellipsis; measured once per font, room and text. */
function cutText(
  ctx: CanvasRenderingContext2D,
  text: string,
  room: number,
  fontPx: number,
): string {
  const key = `${fontPx}|${Math.round(room)}|${text}`;
  const hit = cuts.get(key);
  if (hit !== undefined) return hit;
  let out = text;
  if (ctx.measureText(text).width > room) {
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(`${text.slice(0, mid)}…`).width <= room) lo = mid;
      else hi = mid - 1;
    }
    out = lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : "";
  }
  if (cuts.size > 20_000) cuts.clear();
  cuts.set(key, out);
  return out;
}

export function drawInstrument(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  scene: Scene,
  model: MapModel,
  f: FrameState,
  pal: Palette,
  font: string,
): Animating {
  const rim = scene.rim;
  if (!rim) return false;
  const s = (f.world.w / 1000) * f.cam.k;
  const px = 1 / s;
  const cssW = ctx.canvas.width / dpr;
  const cssH = ctx.canvas.height / dpr;
  const c = cacheFor(scene, model, rim);
  const wanted = rim.sectors.map((_, t) => titleEvery(rim, t, s));
  // While the camera moves the titles keep the step they had; they are chosen again at rest.
  const stale =
    !c.paths ||
    c.lit !== f.lit ||
    (!f.moving && wanted.some((v, t) => v !== c.every[t]));
  if (stale) {
    c.paths = build(scene, model, rim, f.lit, wanted);
    c.every = wanted;
    c.lit = f.lit;
  }
  const paths = c.paths!;
  const hot = (i: number) => scene.marks?.hot[i] === 1;

  ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * f.cam.tx, dpr * f.cam.ty);
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";

  // The glow behind the busiest sector that is being written to now.
  const lit = c.hotBand.indexOf(true);
  if (lit >= 0) {
    const [gx, gy] = polar(
      RIM.R + RIM.BAND + RIM.SPIKE / 2,
      rim.sectors[lit]!.mid,
    );
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, RIM.SPIKE * 2.4);
    g.addColorStop(0, pal.glow);
    g.addColorStop(1, "transparent");
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = g;
    ctx.fillRect(
      gx - RIM.SPIKE * 2.4,
      gy - RIM.SPIKE * 2.4,
      RIM.SPIKE * 4.8,
      RIM.SPIKE * 4.8,
    );
  }

  // The web of links, then the links of the hovered and the selected note, bright.
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = pal.fg;
  ctx.lineWidth = 0.6 * px;
  ctx.stroke(c.web);
  for (const i of [f.sel, f.hot]) {
    if (i === null || !onRim(model, i)) continue;
    const p = new Path2D();
    for (const j of model.nodes[i]!.nb)
      if (onRim(model, j)) curve(p, rim.angle[i]!, rim.angle[j]!);
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.2 * px;
    ctx.stroke(p);
  }

  // The band, sector by sector.
  ctx.lineWidth = px;
  c.bands.forEach((band, t) => {
    const busy = c.hotBand[t];
    ctx.fillStyle = busy ? pal.accent : pal.fg;
    ctx.globalAlpha = busy ? 0.08 : 0.04;
    ctx.fill(band);
    ctx.strokeStyle = busy ? pal.accent : pal.fg;
    ctx.globalAlpha = (busy ? 0.75 : 0.22) * (paths.groupOn[t] ? 1 : 0.4);
    ctx.stroke(band);
  });

  // Ticks by freshness, then the spikes.
  ctx.globalAlpha = 1;
  paths.ticks.forEach((p, level) => {
    ctx.strokeStyle = pal.fresh[level]!;
    ctx.stroke(p);
  });
  ctx.globalAlpha = DIM;
  ctx.strokeStyle = pal.fresh[3]!;
  ctx.stroke(paths.dim);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = pal.accent;
  ctx.stroke(paths.hotTicks);
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = pal.fresh[5]!;
  ctx.stroke(paths.spikes);
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = pal.accent;
  for (const h of paths.hotSpikes) {
    ctx.lineWidth = Math.max(px, h.width);
    ctx.stroke(h.path);
  }

  // Hubs, agents, the swarm and the index.
  for (const n of model.nodes) {
    if (n.kind !== "hub" && n.kind !== "agent") continue;
    const [x, y] = f.pos[n.i] ?? rim.pos[n.i]!;
    const mine = n.i === f.sel || n.i === f.hot;
    ctx.globalAlpha =
      (f.lit[n.i] === false ? DIM : 1) * (n.kind === "agent" ? 0.8 : 1);
    ctx.fillStyle = n.kind === "hub" ? pal.hub : pal.fg2;
    ctx.beginPath();
    ctx.arc(x, y, (n.kind === "hub" ? 4.5 : 3.2) * (mine ? 1.4 : 1), 0, TAU);
    ctx.fill();
  }
  if (f.cam.k <= 1.8) {
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = pal.brand;
    for (const [x, y] of scene.core) ctx.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = pal.fg;
  ctx.beginPath();
  for (let i = 0; i < 6; i++)
    ctx.lineTo(
      ...polar(f.hot === 0 || f.sel === 0 ? 13 : 10, (i * TAU) / 6 + TAU / 12),
    );
  ctx.closePath();
  ctx.fill();

  // The slot of the hovered, the selected and the keyboard-focused note.
  const marked: [number | null, string, number][] = [
    [f.hot, pal.accent, 0.28],
    [f.sel, pal.fg, 0],
    [f.focusRing, pal.accent, 0],
  ];
  for (const [i, colour, fill] of marked) {
    if (i === null || !onRim(model, i)) continue;
    const step = rim.sectors[model.nodes[i]!.topic]!.step;
    const [r0, r1] = laneSpan(rim, rim.lane[i]!);
    const p = new Path2D();
    wedge(
      p,
      rim.angle[i]! - step / 2,
      rim.angle[i]! + step / 2,
      r0 - 2,
      r1 + 2,
    );
    // A forced title sits on the page colour, so the tick under it does not show through.
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = pal.bg;
    ctx.fill(p);
    if (fill > 0) {
      ctx.globalAlpha = fill;
      ctx.fillStyle = colour;
      ctx.fill(p);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.5 * px;
    ctx.stroke(p);
  }

  // Titles and group names, in screen pixels.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textBaseline = "middle";
  const room = (RIM.BAND - 12) * s;
  rim.order.forEach((list, t) => {
    const every = c.every[t]!;
    if (every === 0) return;
    const stepPx = rim.sectors[t]!.step * (RIM.R + RIM.BAND / 2) * s;
    const fontPx = Math.round(Math.max(9, Math.min(12, stepPx * every * 0.82)));
    list.forEach((i, j) => {
      const n = model.nodes[i]!;
      const forced = i === f.hot || i === f.sel || f.labels.has(i);
      if (n.locked || !(j % every === 0 || forced)) return;
      const a = rim.angle[i]!;
      const [bx, by] = polar(RIM.R + 6, a);
      const x = bx * s + f.cam.tx;
      const y = by * s + f.cam.ty;
      if (x < -room || x > cssW + room || y < -room || y > cssH + room) return;
      ctx.font = `${forced ? 600 : 400} ${fontPx}px ${font}`;
      const text = cutText(ctx, n.title, room, fontPx);
      if (!text) return;
      const flip = Math.cos(a) < 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(flip ? a + Math.PI : a);
      ctx.textAlign = flip ? "right" : "left";
      ctx.globalAlpha = f.lit[i] === false ? DIM : 1;
      ctx.fillStyle = forced
        ? pal.fg
        : hot(i)
          ? pal.accent
          : pal.fresh[Math.max(3, scene.fresh[i] ?? 0)]!;
      ctx.fillText(text, 0, 0);
      ctx.restore();
    });
  });

  if (f.labelsOn !== false) {
    ctx.font = `600 12px ${font}`;
    scene.groupLabels.forEach((g, t) => {
      ctx.textAlign = g.align === "centre" ? "center" : g.align;
      ctx.globalAlpha = paths.groupOn[t] ? 1 : 0.4;
      ctx.fillStyle = c.hotBand[t] ? pal.accent : pal.fg;
      ctx.fillText(g.text, g.x * s + f.cam.tx, g.y * s + f.cam.ty);
    });
  }
  ctx.globalAlpha = 1;
  return false;
}
