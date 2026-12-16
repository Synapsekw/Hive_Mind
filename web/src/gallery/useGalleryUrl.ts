"use client";

// The filters live in the address, so a view can be reloaded or sent to someone. They are read
// once, from the request's query (the server renders the same view), and written back with
// `history.replaceState`: no navigation, no request, no history entry per keystroke. Query keys
// that are not filters (a dev page's switches) are kept as they are. The page names its own first
// view (`defaultView`); the address carries the view only when it is another one.
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { fromQuery, toQuery } from "./filters";
import type { Filters, View } from "./types";

const KEYS = [
  "view",
  "scope",
  "folder",
  "kinds",
  "date",
  "from",
  "to",
  "session",
  "agent",
  "owner",
  "q",
  "sort",
  "ext",
  "in",
];

export function useGalleryUrl(
  defaultView: View = "grid",
): [Filters, (next: Filters) => void] {
  const params = useSearchParams();
  const [filters, setFilters] = useState<Filters>(() =>
    fromQuery(new URLSearchParams(params?.toString() ?? ""), defaultView),
  );
  useEffect(() => {
    if (new URLSearchParams(location.search).has("view")) return;
    try {
      const saved = localStorage.getItem("gallery-view");
      if (saved === "focus" || saved === "session" || saved === "list")
        setFilters((f) => ({ ...f, view: saved }));
    } catch {
      /* storage optional */
    }
  }, []);
  const update = useCallback(
    (next: Filters) => {
      if (next.view !== filters.view) {
        try {
          localStorage.setItem("gallery-view", next.view);
        } catch {
          /* storage optional */
        }
      }
      setFilters(next);
      const p = new URLSearchParams(window.location.search);
      for (const key of KEYS) p.delete(key);
      for (const [key, value] of new URLSearchParams(
        toQuery(next, defaultView),
      ))
        p.set(key, value);
      if (
        params?.has("view") &&
        next.view === defaultView &&
        next.view === filters.view
      )
        p.set("view", next.view);
      const query = p.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}`,
      );
    },
    [defaultView, filters.view, params],
  );
  return [filters, update];
}
