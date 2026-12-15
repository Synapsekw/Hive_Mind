"use client";

import { useEffect, useState } from "react";
import { reducedMotion } from "./useCamera";

export const COUNT_MS = 1100;

/** 0 up to `target` with a cubic ease-out; instant under reduced motion. */
export function useCountUp(target: number): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (reducedMotion()) {
      setV(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / COUNT_MS);
      setV(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}
