// Draws Rings as the instrument ring: the web of links inside, the rim band cut into one sector
// per group with a tick or a title for every note, a spike outside the rim for each note's
// writes in the last 24 hours, and the group names beyond. A fine accent outside the band brightens
// at the arrival of an agent write. Geometry that only changes with the scene, the filter or the
// zoom step is kept as Path2Ds; a frame is a few dozen strokes and the titles that have room.
import type { Animating, FrameState, Palette } from "./renderer";
import { RIM, STUB, spikeLength, type RimLayout } from "./rim";
import type { Scene } from "./scene";
import {
  drawCore,
  drawMark,
  drawRimEdge,
  drawRimWave,
  drawTrail,
  traceWire,
  wire,
  type Wire,
} from "./ringMotion";
import { drawActivity } from "./drawActivity";
import { agentMark } from "./ringSignals";
import type { MapModel } from "./types";
import { hotCounts } from "./writes";

const TAU = Math.PI * 2;
/** At most this many links are drawn at rest. */
const WEB_MAX = 2000;
/** Only these links need moving control points. The remainder stay cached. */
const MOVING_LINKS = 360;
/** Neighbouring titles are at least this far apart on screen (px). */
const TITLE_GAP = 15;
const DIM = 0.12;
/** A node outside the preview/hover keep-set. */
const SOFT = 0.32;
/** At most this many forced horizontal titles per frame. */
const FORCED_MAX = 40;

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
  /** Notes outside the soft keep-set: ticks and spikes, drawn at SOFT. */
  soft: Path2D;
  softSpikes: Path2D;
  /** Per group: the longest spike drawn (the stub when there is none). */
  longest: number[];
  hotSpikes: { path: Path2D; width: number }[]; // per group
  /** Per group: does any of its notes stay lit? */
  groupOn: boolean[];
};

type Cache = {
  web: Path2D;
  resting: Path2D;
  wires: Map<number, Wire>;
  byId: Map<string, number>;
  bands: Path2D[];
  hotBand: boolean[];
  paths: Paths | null;
  every: number[];
  lit: boolean[] | null;
  soft: Set<number> | null | undefined;
  /**
   * The busy sector (writes.ts `hotCounts`: the most notes written to now): the scene's `busy`
   * group when it has a hot note, so the glow is where the Today button zooms in; else the one
   * with the most (lowest index on a tie); -1 for none.
   */
  glow: number;
  /** The hubs and the agents, in index order: drawn every frame, so found once per scene. */
  offRim: number[];
};

/** A node's "written to now" mark; a note the viewer cannot read is never hot. */
const isHot = (scene: Scene, model: MapModel, i: number) =>
  scene.marks?.hot[i] === 1 && !model.nodes[i]!.locked;

/** For tests only: the cached paths, hot sectors and glow sector of a scene. */
export function pathsOf(
  scene: Scene,
): { paths: Paths | null; hotBand: boolean[]; glow: number } | undefined {
  const c = caches.get(scene);
  return c && { paths: c.paths, hotBand: c.hotBand, glow: c.glow };
}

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

// The same curve is used in both directions, including during hover.
function edgeKey(model: MapModel, u: number, v: number) {
  return Math.min(u, v) * model.nodes.length + Math.max(u, v);
}

function cacheFor(scene: Scene, model: MapModel, rim: RimLayout): Cache {
  let c = caches.get(scene);
  if (c) return c;
  const web = new Path2D();
  const resting = new Path2D();
  const wires = new Map<number, Wire>();
  let drawn = 0;
  for (const [u, v] of model.edges) {
    if (drawn >= WEB_MAX) break;
    if (!onRim(model, u) || !onRim(model, v)) continue;
    const a = rim.angle[u]!,
      b = rim.angle[v]!;
    if (drawn < MOVING_LINKS) {
      wires.set(edgeKey(model, u, v), wire(a, b, drawn));
      curve(resting, a, b);
    } else curve(web, a, b);
    drawn++;
  }
  const bands = rim.sectors.map((s) => {
    const p = new Path2D();
    wedge(p, s.a0, s.a1, RIM.R, RIM.R + RIM.BAND);
    return p;
  });
  const counts = scene.marks
    ? hotCounts(model, scene.marks)
    : rim.order.map(() => 0);
  const hotBand = rim.order.map((_, t) => (counts[t] ?? 0) > 0);
  const top = Math.max(0, ...counts);
  const busy = scene.busy ?? -1;
  const glow =
    top === 0 ? -1 : (counts[busy] ?? 0) > 0 ? busy : counts.indexOf(top);
  const offRim: number[] = [];
  const byId = new Map<string, number>();
  for (const n of model.nodes) {
    if (n.kind === "hub" || n.kind === "agent") offRim.push(n.i);
    if (n.id !== null) byId.set(n.id, n.i);
  }
  c = {
    web,
    resting,
    wires,
    byId,
    bands,
    hotBand,
    paths: null,
    every: [],
    lit: null,
    soft: undefined,
    glow,
    offRim,
  };
  caches.set(scene, c);
  return c;
}

function build(
  scene: Scene,
  model: MapModel,
  rim: RimLayout,
  lit: boolean[],
  every: number[],
  soft: Set<number> | null,
): Paths {
  const ticks = Array.from({ length: 8 }, () => new Path2D());
  const dim = new Path2D();
  const hotTicks = new Path2D();
  const spikes = new Path2D();
  const softTicks = new Path2D();
  const softSpikes = new Path2D();
  const longest = rim.order.map(() => STUB);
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
      const hot = isHot(scene, model, i);
      const dimmed = soft !== null && !soft.has(i);
      const titled = every[t]! > 0 && j % every[t]! === 0 && !n.locked;
      if (!titled) {
        const [r0, r1] = laneSpan(rim, rim.lane[i]!);
        const level = n.locked ? 0 : (scene.fresh[i] ?? 0);
        const len = (r1 - r0) * (0.25 + (0.6 * level) / 7);
        const p = !on
          ? dim
          : dimmed
            ? softTicks
            : hot
              ? hotTicks
              : ticks[level]!;
        p.moveTo(...polar(r0, a));
        p.lineTo(...polar(r0 + len, a));
      }
      if (!on) return;
      const reach = n.locked ? 0 : (scene.marks?.spike[i] ?? 0);
      const len = spikeLength(reach) * (hot ? 0.62 : 0.4);
      if (len > longest[t]!) longest[t] = len;
      const p = dimmed ? softSpikes : hot ? hotSpikes[t]!.path : spikes;
      p.moveTo(...polar(out, a));
      p.lineTo(...polar(out + len, a));
    });
  });
  return {
    ticks,
    dim,
    hotTicks,
    spikes,
    soft: softTicks,
    softSpikes,
    longest,
    hotSpikes,
    groupOn,
  };
}

const cuts = new Map<string, string>();
/** The room a title is cut to goes in steps of this many px, so a zoom does not miss the cache. */
const ROOM_STEP = 8;

/**
 * `text` cut to fit `room` px (rounded down to a ROOM_STEP), with an ellipsis; "" when not even
 * one letter fits. Measured once per font, room step and text.
 */
export function cutText(
  ctx: CanvasRenderingContext2D,
  text: string,
  roomPx: number,
): string {
  const room = Math.floor(roomPx / ROOM_STEP) * ROOM_STEP;
  // The weight and the family are part of ctx.font, which the caller has set.
  const key = `${ctx.font}|${room}|${text}`;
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

/** A rounded label on the page colour, so text stays readable over ticks and links. */
function pill(
  ctx: CanvasRenderingContext2D,
  pal: Palette,
  text: string,
  x: number,
  y: number,
  align: "left" | "right",
) {
  const w = ctx.measureText(text).width + 12;
  const x0 = align === "left" ? x : x - w;
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = pal.bg;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x0, y - 10, w, 20, 8);
  else ctx.rect(x0, y - 10, w, 20);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = pal.fg;
  ctx.textAlign = align;
  ctx.fillText(text, align === "left" ? x + 6 : x - 6, y);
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
  // Whatever is set here must not leak into the other views.
  ctx.save();
  try {
    return paint(ctx, dpr, scene, model, rim, f, pal, font);
  } finally {
    ctx.restore();
  }
}

/** Nodes that are not on the rim: the index, the hubs and the agents. */
const offRim = (model: MapModel, i: number) => {
  const k = model.nodes[i]?.kind;
  return k === "hub" || k === "agent" || k === "root";
};

function paint(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  scene: Scene,
  model: MapModel,
  rim: RimLayout,
  f: FrameState,
  pal: Palette,
  font: string,
): Animating {
  const s = (f.world.w / 1000) * f.cam.k;
  const px = 1 / s;
  const cssW = ctx.canvas.width / dpr;
  const cssH = ctx.canvas.height / dpr;
  const c = cacheFor(scene, model, rim);
  const radius = RIM.R * s;
  const fontPx = Math.min(12, Math.max(8, radius * 0.042));
  const wanted = rim.sectors.map((sector) =>
    f.labelsOn === false || rim.lanes > 1 || radius < 115
      ? 0
      : Math.max(
          1,
          Math.ceil(
            (fontPx * 1.25) / (sector.step * (RIM.R + RIM.BAND / 2) * s),
          ),
        ),
  );
  const focus = f.hot === null ? -1 : (model.nodes[f.hot]?.topic ?? -1);
  // While the camera moves the titles keep the step they had; they are chosen again at rest.
  const stale =
    !c.paths ||
    c.lit !== f.lit ||
    c.soft !== f.soft ||
    (!f.moving && wanted.some((v, t) => v !== c.every[t]));
  if (stale) {
    c.paths = build(scene, model, rim, f.lit, wanted, f.soft ?? null);
    c.every = wanted;
    c.lit = f.lit;
    c.soft = f.soft;
  }
  const paths = c.paths!;
  const soft = f.soft ?? null;
  const hot = (i: number) => isHot(scene, model, i);
  const posOf = (i: number): [number, number] =>
    model.nodes[i]!.kind === "root"
      ? [RIM.CX, RIM.CY]
      : (f.pos[i] ?? rim.pos[i]!);
  const radiusOf = (i: number) => {
    const k = model.nodes[i]!.kind;
    if (k === "root") return (i === f.hot || i === f.sel ? 13 : 10) * s;
    return (k === "hub" ? 4.5 : 3.2) * (i === f.hot ? 1.4 : 1) * s;
  };

  ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * f.cam.tx, dpr * f.cam.ty);
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";

  // The glow behind the sector with the most notes being written to now.
  if (c.glow >= 0) {
    const [gx, gy] = polar(
      RIM.R + RIM.BAND + RIM.SPIKE / 2,
      rim.sectors[c.glow]!.mid,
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

  const overview = f.full || f.cam.k < 1.8;
  const active = overview && !f.reducedMotion && f.sel === null;
  const seconds = active ? (f.clock ?? f.time) / 1000 : 0;
  const web = active && c.wires.size > 0;

  // The web of links, then the links of the hovered and the selected note, bright.
  ctx.globalAlpha = focus >= 0 ? 0.05 : 0.105;
  ctx.strokeStyle = pal.fg;
  ctx.lineWidth = 0.64 * px;
  ctx.stroke(c.web);
  if (web) {
    ctx.beginPath();
    for (const w of c.wires.values()) traceWire(ctx, w, seconds);
    ctx.stroke();
  } else ctx.stroke(c.resting);
  for (const i of [f.sel, f.hot]) {
    if (i === null || !onRim(model, i)) continue;
    const p = new Path2D();
    ctx.beginPath();
    for (const j of model.nodes[i]!.nb) {
      if (!onRim(model, j)) continue;
      const w = web ? c.wires.get(edgeKey(model, i, j)) : undefined;
      if (w) traceWire(ctx, w, seconds);
      else curve(p, rim.angle[i]!, rim.angle[j]!);
    }
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 1.2 * px;
    ctx.stroke(p);
    ctx.stroke();
  }

  // The band, sector by sector.
  ctx.lineWidth = px;
  c.bands.forEach((band, t) => {
    const busy = c.hotBand[t] || t === focus;
    ctx.fillStyle = busy ? pal.accent : pal.fg;
    ctx.globalAlpha = t === focus ? 0.096 : busy ? 0.065 : 0.045;
    ctx.fill(band);
    ctx.strokeStyle = busy ? pal.accent : pal.fg;
    ctx.globalAlpha = (busy ? 0.75 : 0.22) * (paths.groupOn[t] ? 1 : 0.4);
    ctx.stroke(band);
  });
  for (const { a0, a1 } of rim.sectors)
    drawRimEdge(ctx, pal, px, RIM.CX, RIM.CY, RIM.R + RIM.BAND, a0, a1);
  ctx.lineWidth = px;
  // A hovered or selected hub: its links are its sector.
  for (const i of [f.hot, f.sel]) {
    if (i === null || model.nodes[i]?.kind !== "hub") continue;
    const band = c.bands[model.nodes[i]!.topic];
    if (!band) continue;
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = pal.fg;
    ctx.stroke(band);
  }

  // Ticks by freshness, then the spikes.
  ctx.globalAlpha = focus >= 0 ? 0.45 : 0.78;
  paths.ticks.forEach((p, level) => {
    ctx.strokeStyle = pal.fresh[level]!;
    ctx.stroke(p);
  });
  ctx.globalAlpha = DIM;
  ctx.strokeStyle = pal.fresh[3]!;
  ctx.stroke(paths.dim);
  ctx.globalAlpha = SOFT;
  ctx.stroke(paths.soft);
  ctx.strokeStyle = pal.fresh[5]!;
  ctx.stroke(paths.softSpikes);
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

  // Keep the same core and agent identities in the reduced-motion frame.
  if (overview) drawCore(ctx, pal, px, seconds);
  if (scene.agents.length) {
    ctx.globalAlpha = 0.12;
    ctx.strokeStyle = pal.fg;
    ctx.lineWidth = 0.8 * px;
    ctx.beginPath();
    ctx.arc(RIM.CX, RIM.CY, RIM.AGENT, 0, TAU);
    ctx.stroke();
  }

  // Hubs, agents and the index.
  for (const i of c.offRim) {
    const n = model.nodes[i]!;
    const [x, y] = posOf(n.i);
    const alpha = f.lit[i] === false ? DIM : soft && !soft.has(i) ? SOFT : 1;
    const mark =
      n.kind === "agent" && n.id ? f.signals?.live.get(n.id) : undefined;
    if (mark) {
      drawMark(ctx, pal, x, y, px, mark, seconds, alpha);
      continue;
    }
    ctx.globalAlpha = alpha * (n.kind === "agent" ? 0.8 : 1);
    ctx.fillStyle =
      n.kind !== "hub"
        ? pal.fg2
        : !f.full
          ? pal.hub
          : c.hotBand[n.topic] || n.topic === focus
            ? pal.accent
            : pal.fg2;
    ctx.beginPath();
    ctx.arc(
      x,
      y,
      (n.kind === "hub" ? (n.topic === focus ? 4 : 3) : 2.1) * px,
      0,
      TAU,
    );
    ctx.fill();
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

  // Resolve both endpoints against this layout. A different grouping can
  // omit the target, or paint a different note in its slot.
  let flying = false;
  if (active && f.signals) {
    for (const trail of f.signals.trails) {
      const from = c.byId.get(trail.agentId),
        to = c.byId.get(trail.noteId);
      if (from === undefined || to === undefined || !f.lit[from] || !f.lit[to])
        continue;
      const agent = model.nodes[from]!,
        note = model.nodes[to]!;
      if (
        agent.kind !== "agent" ||
        !agent.mine ||
        note.kind !== "note" ||
        note.locked ||
        !note.mine
      )
        continue;
      const angle = rim.angle[to]!;
      const dest =
        rim.lanes === 1 ? polar(RIM.R + RIM.BAND + 6, angle) : posOf(to);
      const mark =
        f.signals.live.get(trail.agentId) ?? agentMark(trail.agentId);
      const elapsed = f.time - trail.t0;
      if (drawTrail(ctx, pal, px, mark, posOf(from), angle, dest, elapsed))
        flying = true;
      if (
        drawRimWave(
          ctx,
          pal,
          px,
          RIM.CX,
          RIM.CY,
          RIM.R + RIM.BAND,
          angle,
          mark,
          elapsed,
        )
      )
        flying = true;
    }
  }

  // The slot of the hovered, the selected and the keyboard-focused note.
  const marked: [number | null, string, number][] = [
    [f.hot, pal.accent, 1],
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
      rim.angle[i]! - step * (i === f.hot ? 0.77 : 0.5),
      rim.angle[i]! + step * (i === f.hot ? 0.77 : 0.5),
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

  // Titles, rings and group names, in screen pixels.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textBaseline = "middle";
  const screen = (x: number, y: number): [number, number] => [
    x * s + f.cam.tx,
    y * s + f.cam.ty,
  ];

  if (overview && f.signals?.actors?.length) {
    ctx.save();
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * f.cam.tx, dpr * f.cam.ty);
    for (const a of f.signals.actors) {
      const idx = a.note ? c.byId.get(a.note) : undefined;
      const angle =
        idx !== undefined && f.lit[idx] && !model.nodes[idx].locked
          ? rim.angle[idx]
          : undefined;
      drawActivity(
        ctx,
        pal,
        a,
        angle,
        px,
        seconds,
        !active,
        !!f.signals.focus && a.id !== f.signals.focus,
      );
    }
    ctx.restore();
  }
  // A ring round the selected or keyboard-focused hub, agent or index.
  for (const [i, colour] of [
    [f.sel, pal.fg],
    [f.focusRing, pal.accent],
  ] as [number | null, string][]) {
    if (i === null || !offRim(model, i)) continue;
    const [x, y] = screen(...posOf(i));
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, radiusOf(i) + 4, 0, TAU);
    ctx.stroke();
  }

  // A slot's tick, in screen px (the titles' pass), drawn as `build` draws it.
  const tick = (i: number, a: number) => {
    const [r0, r1] = laneSpan(rim, rim.lane[i]!);
    const level = scene.fresh[i] ?? 0;
    const len = (r1 - r0) * (0.25 + (0.6 * level) / 7);
    const [x0, y0] = screen(...polar(r0, a));
    const [x1, y1] = screen(...polar(r0 + len, a));
    ctx.globalAlpha =
      f.lit[i] === false ? DIM : soft && !soft.has(i) ? SOFT : 1;
    ctx.strokeStyle =
      f.lit[i] === false
        ? pal.fresh[3]!
        : hot(i)
          ? pal.accent
          : pal.fresh[level]!;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  const wantsLabel = (i: number) =>
    i === f.hot || i === f.sel || (f.labels.has(i) && f.labelsOn !== false);
  const room = (RIM.BAND - 12) * s;
  rim.order.forEach((list, t) => {
    const every = c.every[t]!;
    if (every === 0) return;
    list.forEach((i, j) => {
      const n = model.nodes[i]!;
      const forced = wantsLabel(i);
      if (n.locked || !(j % every === 0 || forced)) return;
      const a = rim.angle[i]!;
      const [x, y] = screen(...polar(RIM.R + 6, a));
      if (x < -room || x > cssW + room || y < -room || y > cssH + room) return;
      ctx.font = `${forced ? 600 : 400} ${fontPx}px ${font}`;
      const chars = Math.max(
        4,
        Math.floor((RIM.BAND * s - 11) / (fontPx * 0.55)),
      );
      const text =
        n.title.length > chars ? n.title.slice(0, chars - 1) + "…" : n.title;
      // A slot is a tick or a title, never neither: a titled slot whose title has no room gets
      // the tick `build` left out for it.
      if (!text) {
        if (j % every === 0) tick(i, a);
        return;
      }
      const flip = Math.cos(a) < 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(flip ? a + Math.PI : a);
      ctx.textAlign = flip ? "right" : "left";
      ctx.globalAlpha =
        f.lit[i] === false
          ? DIM
          : forced
            ? 1
            : soft && !soft.has(i)
              ? SOFT
              : (0.35 + (0.6 * (scene.fresh[i] ?? 0)) / 7) *
                (focus !== -1 && focus !== t ? 0.53 : 1);
      ctx.fillStyle = i === f.hot ? pal.bg : hot(i) ? pal.accent : pal.fg;
      ctx.fillText(text, 0, 0, Math.max(1, RIM.BAND * s - 10));
      ctx.restore();
    });
  });

  // Horizontal titles: forced notes in a big hive (no radial titles), hot and selected first.
  ctx.font = `600 12px ${font}`;
  if (rim.lanes > 1) {
    const ids = [
      ...new Set(
        [f.hot, f.sel, ...f.labels].filter((i): i is number => i !== null),
      ),
    ].filter(
      (i) => onRim(model, i) && !model.nodes[i]!.locked && wantsLabel(i),
    );
    for (const i of ids.slice(0, FORCED_MAX)) {
      const a = rim.angle[i]!;
      const [x, y] = screen(...polar(RIM.R + RIM.BAND + 10, a));
      if (x < -200 || x > cssW + 200 || y < -20 || y > cssH + 20) continue;
      pill(
        ctx,
        pal,
        cutText(ctx, model.nodes[i]!.title, 220),
        x,
        y,
        Math.cos(a) >= 0 ? "left" : "right",
      );
    }
  }
  // Names of the index, hubs and agents that are hovered, selected or asked for. Only those
  // candidates are walked (not every node), in index order as before.
  const named = new Set<number>(f.labels);
  if (f.hot !== null) named.add(f.hot);
  if (f.sel !== null) named.add(f.sel);
  for (const i of [...named].sort((a, b) => a - b)) {
    const n = model.nodes[i];
    if (!n || !offRim(model, i) || n.locked || !wantsLabel(i)) continue;
    const [x, y] = screen(...posOf(i));
    const r = radiusOf(i) + 6;
    const right = x <= cssW * 0.75;
    pill(ctx, pal, n.title, right ? x + r : x - r, y, right ? "left" : "right");
  }

  if (f.labelsOn !== false) {
    const compact = cssW < 680 || cssH < 510;
    scene.groupLabels.forEach((g, t) => {
      const sec = rim.sectors[t];
      if (!sec) return;
      ctx.font =
        (focus === t ? "600 " : "500 ") +
        (compact ? 10.5 : 12.5) +
        "px " +
        font;
      const [x, gy] = screen(...polar(RIM.R * 1.61, sec.mid));
      const width = ctx.measureText(g.text).width;
      const gx = Math.min(
        cssW - width / 2 - 10,
        Math.max(width / 2 + 10, x + Math.cos(sec.mid) * width * 0.32),
      );
      ctx.textAlign = "center";
      ctx.globalAlpha = paths.groupOn[t] ? 0.92 : 0.4;
      ctx.fillStyle = c.hotBand[t] || t === focus ? pal.accent : pal.fg;
      if (compact) {
        // Follow the rim on small screens so adjacent labels stay apart.
        const room = Math.max(0, radius * 1.61 * (sec.a1 - sec.a0) - 5);
        if (room < 18) return;
        ctx.save();
        ctx.translate(x, gy);
        ctx.rotate(sec.mid + ((Math.sin(sec.mid) > 0 ? -1 : 1) * Math.PI) / 2);
        ctx.fillText(cutText(ctx, g.text, room), 0, 0, room);
        ctx.restore();
      } else ctx.fillText(g.text, gx, gy);
    });
  }
  ctx.globalAlpha = 1;
  return flying ? "motion" : active ? "ambient" : false;
}
