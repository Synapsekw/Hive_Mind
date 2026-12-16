import type { SupabaseClient } from "@supabase/supabase-js";
import { EMPTY_WRITES, type MapPayload, type MapWrites } from "../map/types";
import { ownHive } from "./own-hive";

export type MapLoad =
  | {
      state: "ok";
      payload: MapPayload;
      writes: MapWrites;
      historyUnavailable?: true;
    }
  | { state: "no-hive" }
  | { state: "error" };

/** The answer as `MapWrites`, or nothing when it does not have the three parts. */
function asWrites(data: unknown): MapWrites {
  const d = data as Partial<MapWrites> | null;
  return d &&
    typeof d.counts === "object" &&
    d.counts !== null &&
    Array.isArray(d.recent) &&
    Array.isArray(d.days)
    ? (d as MapWrites)
    : EMPTY_WRITES;
}

// The caller's own hive (the one of their oldest membership), then the map and its write
// history for it, asked together. One bounded query and two function calls. Only an error's
// code and message are logged, never a payload. A database from before map_writes, or a failed
// call, gives a map with no write history; only map_graph failing is an error.
export async function loadMap(
  db: Pick<SupabaseClient, "from" | "rpc" | "auth">,
): Promise<MapLoad> {
  const hive = await ownHive(db);
  if (hive === "error") return { state: "error" };
  if (hive === null) return { state: "no-hive" };

  const [graph, writes] = await Promise.all([
    db.rpc("map_graph", { p_hive: hive.id }),
    db.rpc("map_writes", { p_hive: hive.id }),
  ]);
  if (graph.error || !graph.data) {
    if (graph.error) {
      console.error("map_graph failed", graph.error.code, graph.error.message);
    }
    return { state: "error" };
  }
  if (writes.error) {
    console.error("map_writes failed", writes.error.code, writes.error.message);
  }
  return {
    state: "ok",
    payload: graph.data as MapPayload,
    writes: writes.error ? EMPTY_WRITES : asWrites(writes.data),
    ...(writes.error ? { historyUnavailable: true as const } : {}),
  };
}
