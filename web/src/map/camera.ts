// The map's camera: one transform (translate tx, ty, then scale k) over a world of w x h
// pixels that shows the 1000 x 760 box. Pure maths; the hook in useCamera.ts drives it.
export type Cam = { k: number; tx: number; ty: number };
export const K_MIN = 0.6;
export const K_MAX = 8;

export const clampK = (k: number): number =>
  Math.max(K_MIN, Math.min(K_MAX, k));

export function zoomAt(c: Cam, factor: number, px: number, py: number): Cam {
  const k = clampK(c.k * factor);
  return {
    k,
    tx: px - ((px - c.tx) * k) / c.k,
    ty: py - ((py - c.ty) * k) / c.k,
  };
}

/**
 * A two-finger pinch step: fingers moved from (a0, b0) to (a1, b1), in stage pixels. Zooms about
 * the old midpoint by the change in distance, then pans by the midpoint's movement.
 */
export function pinchCam(
  c: Cam,
  a0: [number, number],
  b0: [number, number],
  a1: [number, number],
  b1: [number, number],
): Cam {
  const d0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]);
  const d1 = Math.hypot(b1[0] - a1[0], b1[1] - a1[1]);
  const m0x = (a0[0] + b0[0]) / 2;
  const m0y = (a0[1] + b0[1]) / 2;
  const m1x = (a1[0] + b1[0]) / 2;
  const m1y = (a1[1] + b1[1]) / 2;
  const z = zoomAt(c, d0 > 0 && d1 > 0 ? d1 / d0 : 1, m0x, m0y);
  return { k: z.k, tx: z.tx + m1x - m0x, ty: z.ty + m1y - m0y };
}

export function wheelFactor(deltaY: number, ctrlKey: boolean): number {
  return Math.exp(-deltaY * (ctrlKey ? 0.01 : 0.0025));
}

/** What covers the stage's edges (the rail, the bars, the panels), in css px. */
export type Inset = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};
export const NO_INSET: Inset = { top: 0, right: 0, bottom: 0, left: 0 };

/** A stage in css px, and the 1000 x 760 box fitted at k = 1 into what its inset leaves free. */
export type StageSize = {
  sw: number;
  sh: number;
  w: number;
  h: number;
  inset?: Inset;
};

export function sizeOf(
  sw: number,
  sh: number,
  inset: Inset = NO_INSET,
): StageSize {
  const aw = Math.max(1, sw - inset.left - inset.right);
  const ah = Math.max(1, sh - inset.top - inset.bottom);
  const s0 = Math.min(aw / 1000, ah / 760);
  return { sw, sh, w: 1000 * s0, h: 760 * s0, inset };
}

/** The centre of the free area. */
function centre(sw: number, sh: number, i: Inset): [number, number] {
  return [
    i.left + (sw - i.left - i.right) / 2,
    i.top + (sh - i.top - i.bottom) / 2,
  ];
}

export function fit(
  w: number,
  h: number,
  sw: number,
  sh: number,
  inset: Inset = NO_INSET,
): Cam {
  const [cx, cy] = centre(sw, sh, inset);
  return { k: 1, tx: cx - w / 2, ty: cy - h / 2 };
}

/** How far (px, and in k) a camera may sit from the fit and still count as fitted. */
const FIT_PX = 1;
const FIT_K = 0.001;

/**
 * The camera after the stage, or what covers it, changes from `a` to `b`. A fitted camera stays
 * fitted. Any other view keeps its zoom relative to the fit (k: the box is refitted, so k = 1 is
 * always the fit) and keeps the same map point under the centre of the free area.
 */
export function keepView(c: Cam, a: StageSize, b: StageSize): Cam {
  const ib = b.inset ?? NO_INSET;
  const fb = fit(b.w, b.h, b.sw, b.sh, ib);
  if (a.w <= 0 || a.h <= 0) return fb;
  const ia = a.inset ?? NO_INSET;
  const fa = fit(a.w, a.h, a.sw, a.sh, ia);
  if (
    Math.abs(c.k - fa.k) < FIT_K &&
    Math.abs(c.tx - fa.tx) < FIT_PX &&
    Math.abs(c.ty - fa.ty) < FIT_PX
  )
    return fb;
  const [ax, ay] = centre(a.sw, a.sh, ia);
  const [bx, by] = centre(b.sw, b.sh, ib);
  // The centre as a share of the box (0..1 across, 0..1 down), then back out at the new size.
  const u = (ax - c.tx) / c.k / a.w;
  const v = (ay - c.ty) / c.k / a.h;
  const k = clampK(c.k);
  return { k, tx: bx - u * b.w * k, ty: by - v * b.h * k };
}

/**
 * The camera that draws the same picture on screen after the box changes from `a` to `b`: the
 * same on-screen scale (`w * k`) and the same translation. The k is not clamped: it is a
 * transient, the first frame of a glide toward the real target.
 */
export function sameOnScreen(c: Cam, a: StageSize, b: StageSize): Cam {
  if (b.w <= 0) return c;
  return { k: (c.k * a.w) / b.w, tx: c.tx, ty: c.ty };
}

export function toScreen(
  c: Cam,
  x: number,
  y: number,
  w: number,
  h: number,
): [number, number] {
  return [(x / 1000) * w * c.k + c.tx, (y / 760) * h * c.k + c.ty];
}

export function frame(
  points: [number, number][],
  w: number,
  h: number,
  sw: number,
  sh: number,
  inset: Inset = NO_INSET,
  kMin = 1,
  /** The closest it may come; at least `kMin`. */
  kMax = 3,
): Cam {
  if (points.length === 0) return fit(w, h, sw, sh, inset);
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [px, py] of points) {
    const x = (px / 1000) * w;
    const y = (py / 760) * h;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const aw = Math.max(1, sw - inset.left - inset.right);
  const ah = Math.max(1, sh - inset.top - inset.bottom);
  // Within the camera's range too, whatever floor the caller asks for.
  const k = clampK(
    Math.max(kMin, Math.min(kMax, aw / (x1 - x0 + 120), ah / (y1 - y0 + 120))),
  );
  const [cx, cy] = centre(sw, sh, inset);
  return { k, tx: cx - ((x0 + x1) / 2) * k, ty: cy - ((y0 + y1) / 2) * k };
}
