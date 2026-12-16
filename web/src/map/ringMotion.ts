// Drawn in the ring's coordinates. Only the curves between fixed hit targets
// move. The core and web carry no activity information, so they stay neutral.
import type { Palette } from "./renderer";
import type { AgentMark } from "./ringSignals";
import { RIM } from "./rim";

const { CX, CY, R } = RIM;
const TAU = 2 * Math.PI;
export const TRAIL_TRAVEL_MS = 1500;
const WAVE_MS = 1550;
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

// The study's 17 closed filaments, with the same phase and 7.6 second breath.
// Geometry is in rim units. Line widths and particle radii stay in screen pixels.
export function drawCore(ctx: Ctx, pal: Palette, px: number, t: number) {
  const { sin, cos } = Math;
  const beat = sin((TAU * t) / 7.6),
    gr = R * (0.29 + 0.042 * beat),
    k = t * 0.28;
  glow(ctx, CX, CY, gr * 1.9, pal.fg, 0.105 + 0.03 * beat);
  ctx.lineWidth = 0.65 * px;
  ctx.strokeStyle = pal.fg;
  for (let j = 0; j < 17; j++) {
    const phase = (j * TAU) / 17;
    ctx.beginPath();
    for (let l = 0; l <= 86; l++) {
      const a = (l * TAU) / 86,
        rr =
          gr *
          (0.75 +
            0.18 * sin(3 * a + phase + k) +
            0.1 * cos(a * 2 - k * 1.4 + phase * 2)),
        b = a + k * 0.28;
      const x = CX + rr * cos(b),
        y = CY + rr * sin(b) * (0.86 + 0.13 * sin(phase + k * 0.4));
      if (l) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.globalAlpha = 0.12 + 0.045 * sin(phase + k * 2);
    ctx.stroke();
  }
  ctx.fillStyle = pal.fg;
  for (let j = 0; j < 245; j++) {
    const a = j * 2.39996 + k * (0.26 + (j % 9) / 21),
      rr = gr * (0.19 + ((j % 43) / 42) * 0.97 + 0.11 * cos(k * 2.5 + j));
    ctx.globalAlpha = 0.22 + (0.38 * (sin(j + k * 2) + 1)) / 2;
    ctx.beginPath();
    ctx.arc(
      CX + cos(a) * rr,
      CY + sin(a) * rr,
      (0.4 + (j % 7) * 0.089) * px,
      0,
      TAU,
    );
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
    const age = (elapsed - 260 * j) / TRAIL_TRAVEL_MS;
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

// A fine outline between the band and the start of the data spikes. It
// belongs to the wheel itself, so its intensity never implies a write.
const EDGE = 2.4;
export function drawRimEdge(
  ctx: Ctx,
  pal: Palette,
  px: number,
  x: number,
  y: number,
  radius: number,
  from: number,
  to: number,
  opacity = 1,
) {
  ctx.strokeStyle = pal.accent;
  ctx.globalAlpha = 0.46 * opacity;
  ctx.lineWidth = 1.2 * px;
  ctx.beginPath();
  ctx.arc(x, y, radius + EDGE, from, to);
  ctx.stroke();
  ctx.globalAlpha = 0.065 * opacity;
  ctx.lineWidth = 5 * px;
  ctx.stroke();
}

// The first arriving particle sends light along the circumference. The two
// fronts ease apart and fade. The longer arm follows the writing agent's spin.
// Both renderers pass the centre and angle in their own drawing coordinates.
export function drawRimWave(
  ctx: Ctx,
  pal: Palette,
  px: number,
  x: number,
  y: number,
  radius: number,
  angle: number,
  mark: AgentMark,
  elapsed: number,
  opacity = 1,
) {
  const age = (elapsed - TRAIL_TRAVEL_MS) / WAVE_MS;
  if (age < 0 || age >= 1) return false;
  const r = radius + EDGE;
  const reach = Math.min(0.47, (125 * px) / r);
  const alpha = opacity * (1 - age * age);
  const progress = 1 - (1 - age) ** 2;
  const originX = x + r * Math.cos(angle),
    originY = y + r * Math.sin(angle);
  glow(ctx, originX, originY, 23 * px, pal.glow, 0.78 * alpha * (1 - age));
  ctx.lineCap = "round";
  for (const sign of [-1, 1]) {
    const span = sign * reach * (sign * mark.spin > 0 ? 1 : 0.64);
    const head = angle + span * progress;
    const tail = angle + span * progress * progress;
    ctx.strokeStyle = pal.accent;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, r, Math.min(head, tail), Math.max(head, tail));
    ctx.lineWidth = 2.6 * px;
    ctx.stroke();
    ctx.globalAlpha = 0.22 * alpha;
    ctx.lineWidth = 8 * px;
    ctx.stroke();
    const hx = x + r * Math.cos(head),
      hy = y + r * Math.sin(head);
    glow(ctx, hx, hy, 12 * px, pal.glow, 0.8 * alpha);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pal.fg;
    ctx.beginPath();
    ctx.arc(hx, hy, 1.95 * px, 0, TAU);
    ctx.fill();
  }
  ctx.lineCap = "butt";
  return true;
}
