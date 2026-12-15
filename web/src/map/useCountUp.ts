"use client";

import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "./useCamera";

export const COUNT_MS = 1100;

/**
 * Counts to `target` with a cubic ease-out while `active`: from 0 the first time, then from the
 * value already shown (a refresh moves the number on, it does not replay the count). Holds its
 * value while inactive. Instant under reduced motion.
 */
export function useCountUp(target: number, active = true): number {
  const [v, setV] = useState(0);
  const shown = useRef(0);
  useEffect(() => {
    if (!active) return;
    const from = shown.current;
    if (from === target || reducedMotion()) {
      shown.current = target;
      setV(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / COUNT_MS);
      const n = Math.round(from + (target - from) * (1 - Math.pow(1 - p, 3)));
      shown.current = n;
      setV(n);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, active]);
  return v;
}
