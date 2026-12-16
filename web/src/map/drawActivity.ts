import { direction, type MemoryActor } from "./activity";
import type { Palette } from "./renderer";
import { RIM } from "./rim";
import { agentMark } from "./ringSignals";

type Point = [number, number];
const TAU = Math.PI * 2;
/** All geometry stays in the same coordinate space as the actual note slots. */
export function drawActivity(
  ctx: CanvasRenderingContext2D,
  pal: Palette,
  actor: MemoryActor,
  angle: number | undefined,
  px: number,
  clock: number,
  still: boolean,
  dim: boolean,
) {
  const { CX: x, CY: y, R: r, BAND: w } = RIM;
  const t = still ? 1.4 : clock;
  const p = Math.min(px, 1.9);
  const tint = actor.agent
    ? pal.hue[actor.slot === 2 ? 0 : 3]
    : pal.hue[actor.slot === 0 ? 6 : 4];
  const origin = [-2.52, -0.68, 2.38, 0.75][actor.slot];
  const polar = (a: number, d: number): Point => [
    x + d * Math.cos(a),
    y + d * Math.sin(a),
  ];
  const at = polar(origin, r * 0.49);
  const circle = (
    pos: Point,
    radius: number,
    color: string,
    fill = true,
    width = 1,
  ) => {
    ctx.beginPath();
    ctx.arc(...pos, radius * p, 0, TAU);
    if (fill) {
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.lineWidth = width * p;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
  };
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const alpha = dim ? 0.23 : 1;
  ctx.globalAlpha = alpha;
  const read = direction(actor.kind) === -1;
  const col = (read ? pal.readSignal : pal.writeSignal) ?? pal.accent;
  if (angle !== undefined && actor.note) {
    const end = polar(angle, r);
    const control = polar(angle + (actor.slot % 2 ? -0.47 : 0.47), r * 0.68);
    const point = (progress: number): Point => {
      const a = read ? 1 - progress : progress;
      const coord = (k: number) =>
        (1 - a) * (1 - a) * at[k] +
        2 * a * (1 - a) * control[k] +
        a * a * end[k];
      return [coord(0), coord(1)];
    };
    ctx.strokeStyle = col;
    ctx.lineWidth = (read ? 1.55 : 1.9) * p;
    if (read) ctx.setLineDash([2 * p, 4 * p]);
    ctx.beginPath();
    ctx.moveTo(...at);
    ctx.quadraticCurveTo(...control, ...end);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.shadowColor = col;
    ctx.shadowBlur = still ? 0 : 9;
    ctx.fillStyle = col;
    ctx.globalAlpha = alpha * 0.71;
    ctx.fillRect(r, -2.5 * p, w, 5 * p);
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2.25 * p;
    ctx.beginPath();
    ctx.arc(0, 0, r + w + 2, -0.095, 0.095);
    ctx.stroke();
    const cycle = still ? 0.55 : (clock / (read ? 2.1 : 2.65)) % 1;
    if (!read) {
      const wave = ((cycle + 0.17) % 1) * 2.8;
      if (wave < 1) {
        ctx.globalAlpha = alpha * (1 - wave);
        circle([r + w, 0], 5 + 22 * wave, col, false, 1.7);
      }
    } else {
      ctx.globalAlpha = alpha * (0.9 - 0.8 * cycle);
      circle([r, 0], 11 + 12 * (1 - cycle), col, false, 1.3);
    }
    ctx.restore();
    const u = still ? 0.72 : read ? cycle : Math.min(1, cycle / 0.83);
    ctx.shadowColor = col;
    ctx.shadowBlur = still ? 0 : 8;
    for (let i = 0; i < 6; i++) {
      const v = u - 0.035 * i;
      if (v < 0) break;
      circle(point(v), 3 - i * 0.36, col);
    }
    ctx.shadowBlur = 0;
    const h = point(0.54),
      d = point(0.57);
    ctx.save();
    ctx.translate(...h);
    ctx.rotate(Math.atan2(d[1] - h[1], d[0] - h[0]));
    ctx.beginPath();
    ctx.moveTo(-4 * p, -4 * p);
    ctx.lineTo(1 * p, 0);
    ctx.lineTo(-4 * p, 4 * p);
    ctx.strokeStyle = pal.bg;
    ctx.lineWidth = 4 * p;
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = 2 * p;
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(...end);
    ctx.scale(p, p);
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = col;
    ctx.fillStyle = pal.bg;
    ctx.beginPath();
    if (read) ctx.arc(0, 0, 9.3, 0, TAU);
    else ctx.roundRect(-8.5, -8.5, 17, 17, 4);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    if (read) {
      ctx.ellipse(0, 0, 6, 3.7, 0, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 1.8, 0, TAU);
      ctx.fillStyle = col;
      ctx.fill();
    } else {
      ctx.rotate(0.75);
      ctx.fillStyle = col;
      ctx.fillRect(-1.8, -6, 3.6, 1.2);
      ctx.fillRect(-1.8, -3.7, 3.6, 7);
      ctx.moveTo(-1.8, 4);
      ctx.lineTo(1.8, 4);
      ctx.lineTo(0, 6.3);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.translate(...at);
  ctx.scale(p, p);
  const tone = tint || pal.fg;
  ctx.fillStyle = pal.bg;
  ctx.strokeStyle = tone;
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  if (actor.agent) {
    for (let j = 0; j < 6; j++) {
      const a = (TAU * j) / 6;
      ctx.lineTo(Math.sin(a) * 13, Math.cos(a) * 13);
    }
    ctx.closePath();
  } else ctx.arc(0, 0, 12, 0, TAU);
  ctx.fill();
  ctx.stroke();
  if (actor.agent) {
    const mark = agentMark(actor.id),
      a = mark.phase + mark.spin * t * 0.52;
    for (let j = 0; j < mark.arcs; j++) {
      const offset = a + (j * TAU) / mark.arcs;
      ctx.beginPath();
      ctx.arc(0, 0, 15, offset, offset + (TAU * 0.51) / mark.arcs);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(2, -2);
    ctx.lineTo(6, 0);
    ctx.lineTo(2, 2);
    ctx.lineTo(0, 6);
    ctx.lineTo(-2, 2);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-2, -2);
    ctx.closePath();
    ctx.fillStyle = tone;
    ctx.fill();
  } else {
    const k = (t / 2.1) % 1;
    ctx.globalAlpha = alpha * (1 - k) * 0.56;
    ctx.beginPath();
    ctx.arc(0, 0, 13 + k * 9, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = alpha;
    ctx.font = "600 12px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = tone;
    ctx.fillText(Array.from(actor.name)[0]?.toUpperCase() ?? "", 0, 0, 15);
    ctx.fillStyle = pal.presence ?? pal.fg;
    ctx.beginPath();
    ctx.arc(9, 8, 3.2, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}
