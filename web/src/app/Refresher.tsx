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
    const refresh = () => {
      const t = Date.now();
      if (document.hidden || busy.current || t - last < MIN_GAP_MS) return;
      last = t;
      transition(() => router.refresh());
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const timer = window.setInterval(refresh, MIN_GAP_MS);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, transition]);
  return null;
}
