"use client";

// Tells the camera what covers the canvas: every element marked `data-inset="left|top|right|
// bottom"` inside the map's root (the rail, the strip and the bar, the side panel, the panels).
// It applies only where the canvas runs under them: the root sets `--bleed: 1` in the
// fit-the-screen layout; elsewhere the inset is zero. The same figures are set on the root as
// `--inset-top`, `--inset-right` and `--inset-bottom`, so the zoom control and its legend stay
// in the free area.
//
// While the rail folds (the map holds it shut when it zooms in, in a layout effect that runs
// before this one) nothing is measured: one measure lands when the fold ends, with the rail and
// the panels both in place, so the camera glides once.
import { useLayoutEffect, type RefObject } from "react";
import { NO_INSET, type Inset } from "./camera";
import { foldAware } from "./foldResize";
import type { CameraApi } from "./useCamera";

const GAP = 8;
type Side = "top" | "right" | "bottom" | "left";

/** How far the marked elements reach in from each edge of `r`, plus a gap; 0 where none do. */
export function insetsOf(root: HTMLElement): Inset {
  const r = root.getBoundingClientRect();
  const edge = (side: Side): number => {
    let v = 0;
    root.querySelectorAll(`[data-inset="${side}"]`).forEach((n) => {
      const b = n.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) return;
      const reach =
        side === "left"
          ? b.right - r.left
          : side === "right"
            ? r.right - b.left
            : side === "top"
              ? b.bottom - r.top
              : r.bottom - b.top;
      if (reach > v) v = reach;
    });
    return v > 0 ? Math.round(v + GAP) : 0;
  };
  return {
    top: edge("top"),
    right: edge("right"),
    bottom: edge("bottom"),
    left: edge("left"),
  };
}

export function useInsets(
  root: RefObject<HTMLElement | null>,
  camera: RefObject<CameraApi | null>,
  /** Anything that adds or removes a covering element: the zoom state, the open panel. */
  key: string,
): void {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const bleed =
        getComputedStyle(el).getPropertyValue("--bleed").trim() === "1";
      const inset = bleed ? insetsOf(el) : NO_INSET;
      el.style.setProperty("--inset-left", `${inset.left}px`);
      el.style.setProperty("--inset-top", `${inset.top}px`);
      el.style.setProperty("--inset-right", `${inset.right}px`);
      el.style.setProperty("--inset-bottom", `${inset.bottom}px`);
      camera.current?.setInset(inset);
    };
    // A rail fold animates the rail's width: measure once, when it ends (as the stage does).
    const fold = foldAware(measure, document.documentElement);
    fold.onResize();
    const ro = new ResizeObserver(fold.onResize);
    ro.observe(el);
    el.querySelectorAll("[data-inset]").forEach((n) => ro.observe(n));
    return () => {
      ro.disconnect();
      fold.dispose();
    };
  }, [root, camera, key]);
}
