import { describe, expect, it } from "vitest";
import {
  clampK,
  fit,
  frame,
  keepView,
  K_MAX,
  K_MIN,
  NO_INSET,
  pinchCam,
  sameOnScreen,
  sizeOf,
  toScreen,
  wheelFactor,
  zoomAt,
  type Cam,
} from "./camera";

describe("camera", () => {
  it("keeps the point under the cursor fixed when zooming", () => {
    const c = { k: 1, tx: 40, ty: 20 };
    const before = (300 - c.tx) / c.k;
    const z = zoomAt(c, 2, 300, 200);
    expect((300 - z.tx) / z.k).toBeCloseTo(before);
    expect((200 - z.ty) / z.k).toBeCloseTo((200 - c.ty) / c.k);
  });
  it("clamps the zoom", () => {
    expect(clampK(100)).toBe(K_MAX);
    expect(clampK(0.01)).toBe(K_MIN);
    expect(zoomAt({ k: 7, tx: 0, ty: 0 }, 4, 0, 0).k).toBe(K_MAX);
  });
  it("zooms in on a negative wheel delta, faster for a pinch", () => {
    expect(wheelFactor(-100, false)).toBeGreaterThan(1);
    expect(wheelFactor(100, false)).toBeLessThan(1);
    expect(wheelFactor(-10, true)).toBeCloseTo(Math.exp(0.1));
  });
  it("fits the world centred at 100%", () => {
    expect(fit(800, 608, 1000, 700)).toEqual({ k: 1, tx: 100, ty: 46 });
  });
  it("never frames closer than K_MAX, whatever floor it is given", () => {
    const inset = { top: 40, right: 0, bottom: 200, left: 60 };
    const c = frame([[500, 380]], 800, 608, 1000, 700, inset, 20);
    expect(c.k).toBe(K_MAX);
  });
  it("frames no points as a plain fit", () => {
    expect(frame([], 800, 608, 1000, 700)).toEqual(fit(800, 608, 1000, 700));
  });
  it("frames points inside the stage, never closer than 3x", () => {
    const c = frame(
      [
        [500, 380],
        [510, 390],
      ],
      1000,
      760,
      1000,
      760,
    );
    expect(c.k).toBe(3);
    const [x, y] = toScreen(c, 505, 385, 1000, 760);
    expect(x).toBeCloseTo(500);
    expect(y).toBeCloseTo(380);
  });
});

describe("keepView", () => {
  // A stage sized the way useCamera measures it: the box fitted at k = 1.
  const stage = (sw: number, sh: number) => {
    const s0 = Math.min(sw / 1000, sh / 760);
    return { sw, sh, w: 1000 * s0, h: 760 * s0 };
  };
  // The map point (0..1000, 0..760) at the centre of the stage.
  const centre = (c: Cam, s: ReturnType<typeof stage>) => [
    ((s.sw / 2 - c.tx) / c.k / s.w) * 1000,
    ((s.sh / 2 - c.ty) / c.k / s.h) * 760,
  ];
  const a = stage(1200, 800);

  it("keeps a fitted camera fitted for the new size", () => {
    for (const b of [stage(960, 800), stage(1440, 800), stage(1200, 500)]) {
      const c = keepView(fit(a.w, a.h, a.sw, a.sh), a, b);
      expect(c.k).toBeCloseTo(1);
      expect(c.tx).toBeCloseTo(fit(b.w, b.h, b.sw, b.sh).tx);
      expect(c.ty).toBeCloseTo(fit(b.w, b.h, b.sw, b.sh).ty);
    }
  });
  it("treats a camera a hair off the fit as fitted", () => {
    const f = fit(a.w, a.h, a.sw, a.sh);
    const b = stage(960, 800);
    const c = keepView({ k: 1.0001, tx: f.tx + 0.2, ty: f.ty - 0.2 }, a, b);
    expect(c).toEqual(fit(b.w, b.h, b.sw, b.sh));
  });
  it("keeps a 2x zoom and the point at the centre when the stage narrows or widens", () => {
    // Zoom 2x on the map point (300, 200).
    const f = fit(a.w, a.h, a.sw, a.sh);
    const [px, py] = toScreen(f, 300, 200, a.w, a.h);
    const z = zoomAt(f, 2, px, py);
    // Pan so (300, 200) sits at the centre.
    const zc = {
      k: z.k,
      tx: z.tx + a.sw / 2 - px,
      ty: z.ty + a.sh / 2 - py,
    };
    expect(centre(zc, a)[0]).toBeCloseTo(300);
    for (const b of [stage(a.sw - 240, a.sh), stage(a.sw + 240, a.sh)]) {
      const c = keepView(zc, a, b);
      expect(c.k).toBeCloseTo(2);
      const [cx, cy] = centre(c, b);
      expect(cx).toBeCloseTo(300);
      expect(cy).toBeCloseTo(200);
    }
  });
  it("keeps an off-centre zoom's centre point too", () => {
    const zc = { k: 3, tx: -900, ty: -400 };
    const before = centre(zc, a);
    const b = stage(a.sw - 240, a.sh);
    const after = centre(keepView(zc, a, b), b);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });
  it("respects the zoom limits", () => {
    const b = stage(960, 800);
    expect(keepView({ k: 20, tx: 0, ty: 0 }, a, b).k).toBe(K_MAX);
    expect(keepView({ k: 0.1, tx: 0, ty: 0 }, a, b).k).toBe(K_MIN);
  });
  it("fits when there was no earlier size", () => {
    const b = stage(960, 800);
    expect(keepView({ k: 2, tx: 5, ty: 5 }, stage(0, 0), b)).toEqual(
      fit(b.w, b.h, b.sw, b.sh),
    );
  });
});

describe("pinchCam", () => {
  it("zooms about the midpoint by the change in finger distance", () => {
    const c = { k: 1, tx: 0, ty: 0 };
    const z = pinchCam(c, [100, 100], [200, 100], [50, 100], [250, 100]);
    expect(z.k).toBeCloseTo(2);
    // The world point under the midpoint (150, 100) stays under it.
    expect((150 - z.tx) / z.k).toBeCloseTo(150);
    expect((100 - z.ty) / z.k).toBeCloseTo(100);
  });
  it("pans by the midpoint's movement when the distance is unchanged", () => {
    const z = pinchCam(
      { k: 2, tx: 10, ty: 20 },
      [100, 100],
      [200, 100],
      [130, 140],
      [230, 140],
    );
    expect(z).toEqual({ k: 2, tx: 40, ty: 60 });
  });
  it("clamps the zoom and ignores a zero start distance", () => {
    expect(
      pinchCam({ k: 7, tx: 0, ty: 0 }, [0, 0], [10, 0], [0, 0], [100, 0]).k,
    ).toBe(K_MAX);
    expect(
      pinchCam({ k: 1, tx: 0, ty: 0 }, [5, 5], [5, 5], [5, 5], [50, 5]).k,
    ).toBe(1);
  });
});

describe("insets", () => {
  const inset = { top: 100, right: 0, bottom: 300, left: 200 };

  it("fits the box into what the insets leave free, centred there", () => {
    const z = sizeOf(1400, 1000, inset);
    // Free area 1200 x 600: the box is height-bound, 600 / 760.
    expect(z.h).toBeCloseTo(600);
    expect(z.w).toBeCloseTo((1000 * 600) / 760);
    const c = fit(z.w, z.h, z.sw, z.sh, inset);
    expect(c.k).toBe(1);
    expect(c.tx).toBeCloseTo(200 + (1200 - z.w) / 2);
    expect(c.ty).toBeCloseTo(100);
  });

  it("is the old fit with no inset", () => {
    const z = sizeOf(1000, 760);
    expect(fit(z.w, z.h, z.sw, z.sh)).toEqual(
      fit(z.w, z.h, z.sw, z.sh, NO_INSET),
    );
    expect(fit(z.w, z.h, z.sw, z.sh)).toEqual({ k: 1, tx: 0, ty: 0 });
  });

  it("keeps a fitted camera fitted when the insets change", () => {
    const a = sizeOf(1400, 1000);
    const b = sizeOf(1400, 1000, inset);
    expect(keepView(fit(a.w, a.h, a.sw, a.sh), a, b)).toEqual(
      fit(b.w, b.h, b.sw, b.sh, inset),
    );
  });

  it("keeps the same map point at the centre of the free area when zoomed", () => {
    const a = sizeOf(1400, 1000);
    const b = sizeOf(1400, 1000, inset);
    const c = zoomAt(fit(a.w, a.h, a.sw, a.sh), 2, 700, 500);
    const d = keepView(c, a, b);
    expect(d.k).toBeCloseTo(2);
    // The box's centre was at the stage's centre; it is now at the free area's centre.
    const [x, y] = toScreen(d, 500, 380, b.w, b.h);
    expect(x).toBeCloseTo(200 + 600);
    expect(y).toBeCloseTo(100 + 300);
  });

  it("frames points in the free area and never below the floor it is given", () => {
    const z = sizeOf(1400, 1000, inset);
    const wide: [number, number][] = [
      [0, 0],
      [1000, 760],
    ];
    expect(frame(wide, z.w, z.h, z.sw, z.sh, inset).k).toBe(1);
    expect(frame(wide, z.w, z.h, z.sw, z.sh, inset, 1.8).k).toBe(1.8);
    // A ceiling: a single point would come in to 3; it stops at the one given.
    expect(frame([[500, 380]], z.w, z.h, z.sw, z.sh, inset).k).toBe(3);
    expect(frame([[500, 380]], z.w, z.h, z.sw, z.sh, inset, 1.8, 2.4).k).toBe(
      2.4,
    );
    const c = frame([[500, 380]], z.w, z.h, z.sw, z.sh, inset);
    const [x, y] = toScreen(c, 500, 380, z.w, z.h);
    expect(x).toBeCloseTo(800);
    expect(y).toBeCloseTo(400);
  });
});

describe("sameOnScreen", () => {
  const a = sizeOf(1200, 800);
  const b = sizeOf(1200, 800, { top: 0, right: 0, bottom: 0, left: 300 });
  it("draws every map point where it was drawn before the box changed", () => {
    const c: Cam = { k: 2.5, tx: -140, ty: 33 };
    const to = sameOnScreen(c, a, b);
    for (const [x, y] of [
      [120, 80],
      [900, 700],
    ] as const) {
      const [sx, sy] = toScreen(c, x, y, a.w, a.h);
      const [ux, uy] = toScreen(to, x, y, b.w, b.h);
      expect(ux).toBeCloseTo(sx);
      expect(uy).toBeCloseTo(sy);
    }
  });
  it("is the same camera when the box does not change size", () => {
    const c: Cam = { k: 1.7, tx: 10, ty: -20 };
    const same = sizeOf(1200, 800, { top: 0, right: 0, bottom: 0, left: 0 });
    expect(sameOnScreen(c, a, same)).toEqual(c);
  });
});
