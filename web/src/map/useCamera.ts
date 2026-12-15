"use client";
// The map's camera as a hook: the transform lives in a ref (the canvas reads it every frame, so
// it is not React state). `version` is state only for the zoom percentage and for settling.
// Wheel zooms toward the cursor, a drag of 4 px or more pans, double-click zooms x2, and glides
// tween the camera over 650 ms (instant under reduced motion). Maths: camera.ts.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { RefObject } from "react";
import {
  clampK,
  fit,
  frame,
  keepView,
  NO_INSET,
  pinchCam,
  sameOnScreen,
  sizeOf,
  wheelFactor,
  zoomAt,
  type Cam,
  type Inset,
  type StageSize,
} from "./camera";
import { foldAware } from "./foldResize";

export type CameraApi = {
  zoomBy(f: number): void;
  fitView(): void;
  frameOn(points: [number, number][], kMin?: number, kMax?: number): void;
  /** What covers the stage's edges; the map fits into what is left free. */
  setInset(inset: Inset): void;
  panBy(dx: number, dy: number): void;
  /**
   * The zoom to show (the zoom control, `data-k`, a pick's zoom): the camera's, except during the
   * glide that follows a new inset, when it is where that glide is going. The glide starts from
   * a stand-in camera that only looks the same on screen (`sameOnScreen`), whose k is not a zoom
   * anyone chose.
   */
  k(): number;
  /** Where node `i` is drawn now, in client px (the peek's anchor for a focused dot). */
  screenOf(i: number): { x: number; y: number } | null;
};

/** The camera itself; MapCanvas adds `screenOf`, which needs the drawn positions. */
type CamOnly = Omit<CameraApi, "screenOf">;

/**
 * While set (the Orbit view), the stage's wheel and drag go here instead of to the camera: the
 * wheel zooms the sphere and a drag turns it.
 */
export type Gesture = {
  wheel(deltaY: number): void;
  /** Horizontal movement since the last call, css px. */
  drag(dx: number): void;
  end(): void;
};

/** sw x sh: the stage, css px; w x h: the 1000 x 760 box fitted at k = 1. */
export type Size = StageSize;

const GLIDE_MS = 650;
const DRAG_PX = 4;
const SETTLE_MS = 60;

/**
 * `--ease` is cubic-bezier(0.16, 1, 0.3, 1); `1 - (1 - t)^4` is its close equivalent (the same
 * fast start and long settle) and needs no solver.
 */
const ease = (t: number) => 1 - (1 - t) ** 4;

export function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

export function useCamera(
  stage: RefObject<HTMLElement | null>,
  onChange: () => void,
  gesture?: RefObject<Gesture | null>,
  /** The person moved the camera on the stage: wheel, drag, pinch or double-click. */
  onUser?: () => void,
) {
  const cam = useRef<Cam>({ k: 1, tx: 0, ty: 0 });
  const size = useRef<Size>({ sw: 0, sh: 0, w: 0, h: 0 });
  const inset = useRef<Inset>(NO_INSET);
  /** True from the moment a pointer-down moves 4 px until the next pointer-down. */
  const dragged = useRef(false);
  const dragging = useRef(false);
  const [version, setVersion] = useState(0);
  const [settled, setSettled] = useState(0);
  const glide = useRef<number | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const user = useRef(onUser);
  user.current = onUser;
  /** True while the running glide is the one `setInset` started; cleared by any other change. */
  const insetGlide = useRef(false);

  const settle = useCallback((ms: number) => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => setSettled((v) => v + 1), ms);
  }, []);

  const set = useCallback((c: Cam) => {
    cam.current = c;
    setVersion((v) => v + 1);
    change.current();
  }, []);

  const stop = useCallback(() => {
    if (glide.current !== null) cancelAnimationFrame(glide.current);
    glide.current = null;
    insetGlide.current = false;
  }, []);

  const jump = useCallback(
    (c: Cam) => {
      stop();
      set(c);
      settle(SETTLE_MS);
    },
    [set, settle, stop],
  );

  // The running glide's ends and start time, so a resize mid-glide can carry them to the new size.
  const path = useRef<{ from: Cam; to: Cam; t0: number } | null>(null);
  const glideTo = useCallback(
    (to: Cam, inset = false) => {
      stop();
      if (reducedMotion()) return jump(to);
      const g = { from: cam.current, to, t0: performance.now() };
      path.current = g;
      insetGlide.current = inset;
      const step = (now: number) => {
        const p = Math.min(1, (now - g.t0) / GLIDE_MS);
        const e = ease(p);
        const { from, to } = g;
        if (p >= 1) insetGlide.current = false;
        set(
          p >= 1
            ? to
            : {
                k: from.k + (to.k - from.k) * e,
                tx: from.tx + (to.tx - from.tx) * e,
                ty: from.ty + (to.ty - from.ty) * e,
              },
        );
        glide.current = p < 1 ? requestAnimationFrame(step) : null;
      };
      glide.current = requestAnimationFrame(step);
      settle(GLIDE_MS);
    },
    [jump, set, settle, stop],
  );

  /** A glide under way carries on toward its target at the new size; true when there was one. */
  const carryGlide = useCallback((a: Size, b: Size): boolean => {
    const g = glide.current !== null ? path.current : null;
    if (!g) return false;
    g.from = keepView(g.from, a, b);
    g.to = keepView(g.to, a, b);
    cam.current = keepView(cam.current, a, b);
    change.current();
    return true;
  }, []);

  /** The camera as it is to be shown: an inset glide's target while one runs. */
  const shownCam = (): Cam =>
    insetGlide.current && glide.current !== null && path.current
      ? path.current.to
      : cam.current;

  const api = useRef<CamOnly>(null as unknown as CamOnly);
  api.current = {
    zoomBy(f) {
      const { sw, sh } = size.current;
      const i = inset.current;
      // From the zoom shown, so + and - during an inset glide step from the real zoom.
      jump(
        zoomAt(
          shownCam(),
          f,
          i.left + (sw - i.left - i.right) / 2,
          i.top + (sh - i.top - i.bottom) / 2,
        ),
      );
    },
    fitView() {
      const { w, h, sw, sh } = size.current;
      glideTo(fit(w, h, sw, sh, inset.current));
    },
    frameOn(points, kMin = 1, kMax = 3) {
      const { w, h, sw, sh } = size.current;
      glideTo(frame(points, w, h, sw, sh, inset.current, kMin, kMax));
    },
    setInset(next) {
      const p = inset.current;
      if (
        p.top === next.top &&
        p.right === next.right &&
        p.bottom === next.bottom &&
        p.left === next.left
      )
        return;
      inset.current = next;
      const a = size.current;
      if (a.sw === 0) return;
      const b = sizeOf(a.sw, a.sh, next);
      size.current = b;
      if (carryGlide(a, b)) return;
      // Look the same at the new box size first, so the first frame does not jump; then glide.
      const to = keepView(cam.current, a, b);
      const from = sameOnScreen(cam.current, a, b);
      cam.current = from;
      if (
        Math.abs(to.k - from.k) > 0.001 ||
        Math.abs(to.tx - from.tx) > 0.5 ||
        Math.abs(to.ty - from.ty) > 0.5
      )
        glideTo(to, true);
      else {
        stop();
        set(from);
        settle(SETTLE_MS);
      }
    },
    panBy(dx, dy) {
      const c = cam.current;
      jump({ k: c.k, tx: c.tx + dx, ty: c.ty + dy });
    },
    k: () => shownCam().k,
  };

  // Size: the box fitted to the stage. The first measure fits; a later resize (a rail folding)
  // keeps the view (keepView: a fitted camera stays fitted, a zoomed one keeps its zoom and the
  // map point at the centre). A glide under way carries on toward its target at the new size.
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const sw = r.width;
      const sh = r.height;
      const a = size.current;
      const b = sizeOf(sw, sh, inset.current);
      if (a.sw === b.sw && a.sh === b.sh) return;
      size.current = b;
      if (carryGlide(a, b)) return;
      stop();
      set(keepView(cam.current, a, b));
      settle(SETTLE_MS);
    };
    measure();
    // A rail fold resizes the stage on every frame of its transition: the canvas keeps its
    // bitmap (stretched by CSS) meanwhile and the stage is measured once, when it ends.
    const fold = foldAware(measure, document.documentElement);
    const ro = new ResizeObserver(fold.onResize);
    ro.observe(el);
    return () => {
      ro.disconnect();
      fold.dispose();
    };
  }, [stage, set, settle, stop, carryGlide]);

  // Wheel, drag and double-click on the stage. Overlays (`data-map-overlay`) are left alone.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const local = (e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const onOverlay = (e: Event) =>
      e.target instanceof Element && !!e.target.closest("[data-map-overlay]");

    const wheel = (e: WheelEvent) => {
      if (onOverlay(e)) return;
      e.preventDefault();
      if (gesture?.current) return gesture.current.wheel(e.deltaY);
      user.current?.();
      const [x, y] = local(e);
      jump(zoomAt(cam.current, wheelFactor(e.deltaY, e.ctrlKey), x, y));
    };
    let start: {
      x: number;
      y: number;
      tx: number;
      ty: number;
      id: number;
      lastX: number;
    } | null = null;
    // Touch pointers in stage pixels. With two, the gesture is a pinch (zoom about the midpoint,
    // pan with it); once a gesture has pinched, a remaining finger never pans on its own.
    const touches = new Map<number, [number, number]>();
    let pinched = false;
    const down = (e: PointerEvent) => {
      if (onOverlay(e)) return;
      if (e.pointerType === "touch") {
        const [x, y] = local(e);
        touches.set(e.pointerId, [x, y]);
        if (touches.size === 1) pinched = false;
        if (touches.size >= 2) {
          user.current?.();
          pinched = true;
          dragged.current = true; // a pinch is never a click
          dragging.current = false;
          start = null;
          stop();
          return;
        }
      } else if (e.button !== 0) return;
      dragged.current = false;
      start = {
        x: e.clientX,
        y: e.clientY,
        tx: cam.current.tx,
        ty: cam.current.ty,
        id: e.pointerId,
        lastX: e.clientX,
      };
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch" && touches.has(e.pointerId)) {
        const [x, y] = local(e);
        const ids = [...touches.keys()].slice(0, 2);
        if (touches.size >= 2 && ids.includes(e.pointerId)) {
          const [a0, b0] = ids.map((i) => touches.get(i)!) as [
            [number, number],
            [number, number],
          ];
          touches.set(e.pointerId, [x, y]);
          const [a1, b1] = ids.map((i) => touches.get(i)!) as [
            [number, number],
            [number, number],
          ];
          set(pinchCam(cam.current, a0, b0, a1, b1));
          return;
        }
        touches.set(e.pointerId, [x, y]);
        if (pinched) return;
      }
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!dragging.current && Math.hypot(dx, dy) < DRAG_PX) return;
      if (!dragging.current) {
        dragging.current = true;
        dragged.current = true;
        if (!gesture?.current) user.current?.();
        stop();
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // The pointer may already be gone.
        }
      }
      if (gesture?.current) {
        gesture.current.drag(e.clientX - start.lastX);
        start.lastX = e.clientX;
        return;
      }
      set({ k: cam.current.k, tx: start.tx + dx, ty: start.ty + dy });
    };
    const up = (e: PointerEvent) => {
      if (touches.delete(e.pointerId) && pinched) {
        start = null;
        if (touches.size === 0) pinched = false;
        change.current();
        settle(SETTLE_MS);
        return;
      }
      if (!start || e.pointerId !== start.id) return;
      start = null;
      if (dragging.current) {
        dragging.current = false;
        gesture?.current?.end();
        change.current();
        settle(SETTLE_MS);
      }
    };
    const dbl = (e: MouseEvent) => {
      if (onOverlay(e) || gesture?.current) return;
      user.current?.();
      const [x, y] = local(e);
      const to = zoomAt(cam.current, 2, x, y);
      to.k = clampK(to.k);
      glideTo(to);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("dblclick", dbl);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("dblclick", dbl);
    };
  }, [stage, jump, glideTo, set, settle, stop, gesture]);

  useEffect(
    () => () => {
      stop();
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    [stop],
  );

  return { cam, size, api, version, settled, dragged, dragging };
}
