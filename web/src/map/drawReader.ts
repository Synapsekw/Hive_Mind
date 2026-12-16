import { drawRimEdge, drawRimWave, TRAIL_TRAVEL_MS } from "./ringMotion";
import { agentMark, type RingSignals } from "./ringSignals";
import { cutText } from "./instrument";
import { type WheelItem, wrapIndex, wheelOffset } from "./wheel";
import type { MapModel } from "./types";
import type { Scene } from "./scene";
import type { Palette } from "./renderer";
import { NO_INSET, type StageSize } from "./camera";

export type DialPose = {
  x: number;
  y: number;
  radius: number;
  rotation: number;
  opacity: number;
};
export type ReaderFrame = {
  items: WheelItem[];
  at: number;
  slots: ReadonlyMap<number, number>;
};
export type Turn = { position: number; time: number; items: WheelItem[] };

export function readerLayout(w: number, h: number, k: number) {
  const compact = w < 610;
  const radius = Math.max(
    235,
    Math.min(695, w * 0.52, h * 1.11) * Math.min(1.55, k / 2.25),
  );
  const edge = w * (compact ? 0.375 : 0.562);
  const band = Math.min(radius * 0.241, edge * 0.8, 180);
  const pitch = Math.max(15, Math.min(30, (20 * k) / 2.3));
  return {
    radius,
    edge,
    band,
    pitch,
    step: pitch / radius,
    x: edge - radius,
    y: h / 2,
    read: w * (compact ? 0.435 : 0.62),
  };
}
export function hitReader(
  x: number,
  y: number,
  w: number,
  h: number,
  k: number,
) {
  const g = readerLayout(w, h, k),
    dx = x - g.x,
    dy = y - g.y;
  const r = Math.hypot(dx, dy);
  if (r < g.radius - g.band - 6 || r > g.radius + 16 || dx < 0) return null;
  return Math.round(Math.atan2(dy, dx) / g.step);
}

export function drawReader(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  stage: StageSize,
  k: number,
  pal: Palette,
  model: MapModel,
  scene: Scene,
  reader: ReaderFrame,
  turn: { current: Turn | null },
  time: number,
  still: boolean,
  labels: boolean,
  signals?: RingSignals,
  pose?: DialPose,
) {
  const { items, at } = reader,
    n = items.length,
    prev = turn.current;
  const gap =
    prev && prev.items === items ? wheelOffset(prev.position, at, n) : 0;
  const offset =
    still || !prev || Math.abs(gap) < 0.012
      ? 0
      : Math.max(-13, Math.min(13, gap)) *
        Math.exp(-Math.min(32, Math.max(1, time - prev.time)) / 63);
  const position = at + offset;
  turn.current = { position, time, items };
  const inset = stage.inset ?? NO_INSET;
  const w = stage.sw - inset.left - inset.right,
    h = stage.sh - inset.top - inset.bottom;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, stage.sw, stage.sh);
  if (!n || w <= 0 || h <= 0) return false;
  const { radius, step, band, pitch, x, y, read } = readerLayout(w, h, k);
  ctx.save();
  ctx.lineCap = "butt";
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.rect(inset.left, inset.top, w, h);
  ctx.clip();
  if (pose) {
    ctx.translate(pose.x, pose.y);
    ctx.rotate(pose.rotation);
    ctx.scale(pose.radius / radius, pose.radius / radius);
  } else ctx.translate(inset.left + x, inset.top + y);
  const opacity = pose?.opacity ?? 1;
  const r = radius - band;
  const mid = Math.round(position),
    limit = Math.min(Math.ceil(1.49 / step), Math.floor(n / 2));
  const line = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    colour: string,
    alpha: number,
    lw = 1,
  ) => {
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.strokeStyle = colour;
    ctx.lineWidth = lw;
    ctx.globalAlpha = opacity * alpha;
    ctx.stroke();
  };
  const arc = (
    from: number,
    to: number,
    rad: number,
    width: number,
    color: string,
    alpha: number,
  ) => {
    ctx.strokeStyle = color;
    ctx.globalAlpha = opacity * alpha;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(0, 0, rad, from, to);
    ctx.stroke();
  };
  const selected = items[at]!;
  let anim: "motion" | "ambient" | false = offset !== 0 ? "motion" : false;
  const last = Math.min(limit, n - limit - 1);
  let edgeStart = 0;
  for (let d = -limit; d <= last; d++) {
    const j = wrapIndex(mid + d, n),
      slot = items[j]!,
      node = model.nodes[slot.i]!,
      a = (mid + d - position) * step;
    const focus = j === at,
      active = selected.group === slot.group;
    const hot = !!scene.marks?.hot[node.i] && !node.locked;
    const from = step * (slot.rank === 1 ? -0.38 : -0.5),
      to = step * (slot.rank === slot.count ? 0.38 : 0.5);
    // Stroke the edge once per visible group to avoid seams between slots.
    if (d === -limit || slot.rank === 1) edgeStart = a + from;
    if (d === last || slot.rank === slot.count)
      drawRimEdge(ctx, pal, 1, 0, 0, radius, edgeStart, a + to, opacity);
    ctx.save();
    ctx.rotate(a);
    const tint = active ? pal.accent : pal.fg;
    arc(
      from,
      to,
      r + band / 2,
      band,
      tint,
      focus ? 0.18 : active ? 0.075 : 0.042,
    );
    for (const rad of [r, radius])
      arc(from, to, rad, 1, tint, active ? 0.64 : 0.24);
    if (slot.rank === 1 || slot.rank === slot.count) {
      for (const p of [
        slot.rank === 1 ? from : null,
        slot.rank === slot.count ? to : null,
      ]) {
        if (p === null) continue;
        line(
          r * Math.cos(p),
          r * Math.sin(p),
          radius * Math.cos(p),
          radius * Math.sin(p),
          tint,
          0.56,
        );
      }
    }
    if (focus) {
      arc(-step * 0.46, step * 0.46, r + band / 2, band - 3, pal.accent, 0.95);
    }
    if (!node.locked && labels) {
      ctx.font =
        (focus ? "600 " : "450 ") +
        Math.min(12, pitch * 0.65) +
        "px Geist, system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillStyle = focus ? pal.bg : hot ? pal.accent : pal.fg;
      ctx.globalAlpha = opacity * (focus || hot ? 1 : active ? 0.76 : 0.39);
      const text = cutText(ctx, node.title, band - 14);
      ctx.fillText(text, r + 8, 0, band - 14);
    } else line(r + 5, 0, r + band * 0.6, 0, focus ? pal.bg : pal.fg, 0.52);
    if (!focus) {
      const len = node.locked ? 0 : (scene.marks?.spike[node.i] ?? 0);
      line(
        radius + 4,
        0,
        radius + 6 + len * Math.min(46, w * 0.042),
        0,
        hot ? pal.accent : pal.fg,
        len ? 0.74 : 0.24,
        hot ? 2 : 1,
      );
    }
    if (!node.locked && node.kind === "note") {
      const event = signals?.actors?.find((a) => a.note === node.id);
      if (event) {
        const read = event.kind === "read";
        const color = (read ? pal.readSignal : pal.writeSignal) ?? pal.accent;
        ctx.save();
        ctx.globalAlpha = opacity;
        if (!still && event.started !== undefined) {
          const t = (time - event.started) / 1800;
          if (t >= 0 && t < 1) {
            anim = "motion";
            ctx.strokeStyle = color;
            ctx.lineWidth = 2;
            ctx.globalAlpha = opacity * (1 - t);
            ctx.beginPath();
            ctx.arc(radius + 7, 0, 4 + (read ? 1 - t : t) * 24, 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = opacity;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(radius + 4 + 20 * (read ? 1 - t : t), 0, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 2;
        if (read) ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(radius + 3, 0);
        ctx.lineTo(radius + 24, 0);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        if (read) {
          ctx.ellipse(radius + 32, 0, 6, 4, 0, 0, 2 * Math.PI);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(radius + 32, 0, 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.translate(radius + 32, 0);
          ctx.rotate(-Math.PI / 4);
          ctx.fillRect(-6, -2, 12, 4);
          ctx.moveTo(-7, -2);
          ctx.lineTo(-10, 0);
          ctx.lineTo(-7, 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    // Only wake the canvas for a write to a visible slot. Its local rotation
    // keeps the wave attached even when the wheel crosses zero.
    if (
      !still &&
      signals?.trails.length &&
      node.kind === "note" &&
      node.mine &&
      !node.locked &&
      Math.abs(Math.sin(a) * radius) <= h / 2 &&
      x + radius * Math.cos(a) >= 0
    ) {
      for (const trail of signals.trails) {
        if (trail.noteId !== node.id) continue;
        const elapsed = time - trail.t0;
        if (elapsed < TRAIL_TRAVEL_MS) {
          if (!anim) anim = "ambient";
          continue;
        }
        const mark =
          signals.live.get(trail.agentId) ?? agentMark(trail.agentId);
        if (drawRimWave(ctx, pal, 1, 0, 0, radius, 0, mark, elapsed, opacity))
          anim = "motion";
      }
    }
    // Draw only real note/file connections. Pin the endpoint at its current slot.
    let connections = 0;
    if (!node.locked)
      for (const link of node.nb) {
        const target = reader.slots.get(link);
        if (target === undefined || target === j) continue;
        if (++connections > (focus ? 10 : 2)) break;
        const theta = (wheelOffset(target, mid, n) - d) * step;
        const end = r - 4;
        ctx.beginPath();
        ctx.moveTo(end, 0);
        ctx.quadraticCurveTo(
          r * 0.42,
          0,
          end * Math.cos(theta),
          end * Math.sin(theta),
        );
        ctx.lineWidth = focus ? 1.4 : 0.7;
        ctx.globalAlpha = opacity * (focus ? 0.47 : 0.032);
        ctx.strokeStyle = focus ? pal.accent : pal.fg;
        ctx.stroke();
      }
    ctx.restore();
  }
  line(radius + 3, 0, read - x - 9, 0, pal.accent, 0.94);
  ctx.globalAlpha = opacity;
  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  ctx.arc(radius + 4, 0, 2.5, 0, 2 * Math.PI);
  ctx.fill();
  ctx.restore();
  return anim;
}
