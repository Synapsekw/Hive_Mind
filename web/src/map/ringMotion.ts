// Drawn in the ring's coordinates. Only the curves between fixed hit targets
// move. The core and web carry no activity information, so they stay neutral.
import type { Palette } from "./renderer";
import type { AgentMark } from "./ringSignals";
import { RIM } from "./rim";

const { CX, CY, R, AGENT } = RIM;
const TAU = 2 * Math.PI;
type Ctx = CanvasRenderingContext2D;

function glow(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  colour: string,
  opacity: number,
) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, colour);
  g.addColorStop(1, "transparent");
  ctx.fillStyle = g;
  ctx.globalAlpha = opacity;
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
}

// A bounded sample of real links sways. Calculate the fixed endpoints and
// direction of the bow only when the layout changes.
export type Wire = ReturnType<typeof wire>;
export function wire(a: number, b: number, index: number) {
  const ax = (R - 2) * Math.cos(a),
    ay = (R - 2) * Math.sin(a);
  const bx = (R - 2) * Math.cos(b),
    by = (R - 2) * Math.sin(b);
  const mid = Math.atan2(ay + by, ax + bx);
  const i = (index * 0.618034) % 1;
  return {
    ax: CX + ax,
    ay: CY + ay,
    bx: CX + bx,
    by: CY + by,
    angle: mid + 0.48 * (i - 0.5),
    phase: mid * 3 + 1.3 * i,
    radius: 0.39 + 0.44 * ((index * 0.414214) % 1),
  };
}

export function traceWire(ctx: Ctx, w: Wire, t: number) {
  const sway =
    Math.sin(t * 0.74 + w.phase) * 0.14 +
    Math.cos(t * 0.43 + w.angle * 2) * 0.075;
  const r = R * (w.radius + sway),
    a = w.angle + 1.25 * sway;
  ctx.moveTo(w.ax, w.ay);
  ctx.quadraticCurveTo(CX + Math.cos(a) * r, CY + Math.sin(a) * r, w.bx, w.by);
}

/** The filaments are closed paths in a tilted, undulating disc. Their relative
 * depths shift as it turns, changing the projected radius and brightness. */
export function drawCore(ctx: Ctx, pal: Palette, px: number, t: number) {
  const beat = Math.sin((TAU * t) / 7.6),
    size = AGENT * (0.73 + 0.095 * beat),
    turn = t * 0.28;
  glow(ctx, CX, CY, size * 1.9, pal.fg, 0.105 + 0.03 * beat);
  ctx.lineWidth = 0.65 * px;
  ctx.strokeStyle = pal.fg;
  for (let j = 0; j < 17; j++) {
    const phase = (j * TAU) / 17,
      tilt = 0.5 + 0.36 * Math.sin(phase + turn * 0.4);
    const ct = Math.cos(tilt),
      st = Math.sin(tilt);
    ctx.beginPath();
    for (let i = 0; i <= 72; i++) {
      const u = (i * TAU) / 72,
        a = u + turn * 0.28;
      const r =
        size *
        (0.75 +
          0.18 * Math.sin(3 * u + phase + turn) +
          0.1 * Math.cos(u * 2 - turn * 1.4 + phase * 2));
      const y = r * Math.sin(a),
        z = size * 0.11 * Math.cos(2 * u + phase + turn);
      const depth = 1 / (1 - (y * st + z * ct) / (size * 5));
      const x2 = CX + r * Math.cos(a) * depth,
        y2 = CY + (y * ct - z * st) * depth;
      if (i) ctx.lineTo(x2, y2);
      else ctx.moveTo(x2, y2);
    }
    ctx.globalAlpha = 0.13 + 0.05 * Math.sin(phase + turn * 2);
    ctx.stroke();
  }
  // Sparse points in four depth bands keep the fill count constant.
  ctx.fillStyle = pal.fg;
  for (let j = 0; j < 4; j++) {
    ctx.globalAlpha = 0.24 + 0.12 * j;
    ctx.beginPath();
    for (let i = j; i < 200; i += 4) {
      const a = i * 2.39996 + turn * (0.26 + (i % 9) / 21);
      const radius =
        size *
        (0.19 + ((i % 43) / 42) * 0.91 + 0.095 * Math.cos(turn * 2.5 + i));
      const x = CX + radius * Math.cos(a),
        y = CY + radius * Math.sin(a),
        r = (0.4 + 0.16 * j) * px;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, TAU);
    }
    ctx.fill();
  }
}

export function drawMark(
  ctx: Ctx,
  pal: Palette,
  x: number,
  y: number,
  px: number,
  mark: AgentMark,
  t: number,
  alpha: number,
) {
  glow(ctx, x, y, 17 * px, pal.accent, 0.38 * alpha);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 1.5 * px;
  for (let j = 0; j < mark.arcs; j++) {
    const a = mark.phase + t * mark.spin + (j * TAU) / mark.arcs;
    ctx.beginPath();
    ctx.arc(x, y, 7 * px, a, a + (mark.arcs === 1 ? 4.4 : 1.24));
    ctx.stroke();
  }
  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  ctx.arc(x, y, 3.1 * px, 0, TAU);
  ctx.fill();
}

// One or two trains of light along a quadratic curve, ending in a fading
// circle on the exact slot. Elapsed time is measured from observation, not
// from the server timestamp.
export function drawTrail(
  ctx: Ctx,
  pal: Palette,
  px: number,
  mark: AgentMark,
  from: [number, number],
  angle: number,
  to: [number, number],
  elapsed: number,
): boolean {
  const split = mark.arcs > 1;
  const a = angle + (split ? -0.42 : 0.36);
  const qx = CX + R * 0.7 * Math.cos(a),
    qy = CY + R * 0.7 * Math.sin(a);
  let running = false;
  for (let j = 0; j < (split ? 2 : 1); j++) {
    const age = (elapsed - 260 * j) / 1500;
    if (age >= 1.55) continue;
    running = true;
    if (age < 0) continue;
    const end = Math.min(age, 1);
    for (let i = 24; i >= 0; i--) {
      const p = Math.max(0, end - i * 0.014),
        u = 1 - p;
      const x = u * u * from[0] + 2 * u * p * qx + p * p * to[0];
      const y = u * u * from[1] + 2 * u * p * qy + p * p * to[1];
      if (i === 0 && age < 1) glow(ctx, x, y, 18 * px, pal.accent, 0.54);
      ctx.globalAlpha = (1 - i / 24) * Math.min(1, Math.max(0, 1.26 - age));
      ctx.fillStyle = i === 0 ? pal.fg : pal.accent;
      ctx.beginPath();
      ctx.arc(x, y, (2.4 - i * 0.078) * px, 0, TAU);
      ctx.fill();
    }
    if (age >= 1) {
      ctx.globalAlpha = 1 - (age - 1) / 0.55;
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1.45 * px;
      ctx.beginPath();
      ctx.arc(...to, (3 + (age - 1) * 43) * px, 0, TAU);
      ctx.stroke();
    }
  }
  return running;
}
