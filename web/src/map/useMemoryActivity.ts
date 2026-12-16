"use client";
import { useEffect, useMemo, useState } from "react";
import type { MapPayload } from "./types";
import { createBrowserSupabase } from "../lib/supabase/browser";
import { activityRows } from "./activity";
export function useMemoryActivity(
  payload: MapPayload,
  sample?: unknown,
  enabled = true,
) {
  const member = payload.members.find((m) => m.is_me)?.id;
  const [feed, setFeed] = useState<{ member: string; data: unknown }>();
  useEffect(() => {
    if (!enabled || !member) return;
    const db = createBrowserSupabase();
    let active = true,
      busy = false,
      last = Date.now(),
      next: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    const done = new Set<string>();
    const arrivals = new Map<string, number>();
    const awake = () => {
      last = Date.now();
    };
    const poll = async () => {
      if (!active || busy || document.hidden) return;
      busy = true;
      const req = new AbortController();
      controller = req;
      const timeout = setTimeout(() => req.abort(), 5500);
      let retry = false;
      try {
        const r = await db
          .rpc("memory_activity", {
            p_member: member,
            p_present: Date.now() - last < 55000,
          })
          .abortSignal(req.signal);
        retry = !!r.error;
        if (active && !document.hidden) {
          const rows = !r.error && Array.isArray(r.data) ? r.data : [];
          if (
            rows.some(
              (v) =>
                v?.kind === "write" &&
                v.note &&
                v.event &&
                !done.has(v.note + v.event),
            )
          ) {
            window.dispatchEvent(new Event("hive-memory-write"));
            for (const v of rows)
              if (v?.kind === "write" && v.note && v.event)
                done.add(v.note + v.event);
            while (done.size > 128) done.delete(done.values().next().value!);
          }
          const data = rows.map((row) => {
            if (!row?.event || !row.note) return row;
            const id = [row.agent || row.member, row.note, row.event].join("/");
            if (!arrivals.has(id)) arrivals.set(id, performance.now());
            return { ...row, started: arrivals.get(id) };
          });
          while (arrivals.size > 128)
            arrivals.delete(arrivals.keys().next().value!);
          setFeed({ member, data });
        }
      } catch {
        if (active) setFeed(undefined);
        retry = true;
      } finally {
        clearTimeout(timeout);
        busy = false;
        if (active && !document.hidden)
          next = setTimeout(poll, retry ? 30000 : 4000);
      }
    };
    const resume = () => {
      clearTimeout(next);
      if (document.hidden) {
        controller?.abort();
        setFeed(undefined);
      } else {
        awake();
        void poll();
      }
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    const events = ["pointerdown", "keydown", "wheel", "focus"];
    events.forEach((n) => window.addEventListener(n, awake, { passive: true }));
    void poll();
    return () => {
      active = false;
      controller?.abort();
      clearTimeout(next);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      events.forEach((n) => window.removeEventListener(n, awake));
    };
  }, [member, enabled]);
  const raw = sample ?? (feed?.member === member ? feed?.data : undefined);
  return useMemo(() => activityRows(payload, raw), [payload, raw]);
}
