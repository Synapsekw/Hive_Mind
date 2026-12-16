"use client";

// Refresh visible maps independently of gestures. Never queue overlapping reads.
import { useRouter } from "next/navigation";
import { useEffect, useTransition, useRef } from "react";

const MIN_GAP_MS = 30_000;

export function Refresher() {
  const router = useRouter();
  const [pending, transition] = useTransition();
  const busy = useRef(false);
  busy.current = pending;
  useEffect(() => {
    let last = Date.now();
    const refresh = (gap = MIN_GAP_MS) => {
      const t = Date.now();
      if (document.hidden || busy.current || t - last < gap) return;
      last = t;
      transition(() => router.refresh());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    let pendingWrite: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      if (pendingWrite) return;
      pendingWrite = setTimeout(
        () => {
          pendingWrite = undefined;
          refresh(0);
        },
        Math.max(300, 4000 - (Date.now() - last)),
      );
    };
    const normal = () => refresh();
    const timer = window.setInterval(normal, MIN_GAP_MS);
    window.addEventListener("hive-memory-write", changed);
    window.addEventListener("focus", normal);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      clearTimeout(pendingWrite);
      window.removeEventListener("hive-memory-write", changed);
      window.removeEventListener("focus", normal);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, transition]);
  return null;
}
