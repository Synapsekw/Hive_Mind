export type DesktopState =
  | "idle"
  | "synced"
  | "syncing"
  | "needs-you"
  | "offline"
  | "folder-missing"
  | "signed-out"
  | "error";

export type DesktopStatus = {
  state: DesktopState;
  folder: string | null; // display form, "~/…"
  workspaceId: string | null;
  lastAt: string | null; // ISO, last finished run
  held: number; // deletions held back on the last run
  progress: { done: number; total: number } | null;
};

export type SaveResult =
  "ok" | "no-folder" | "bad-key" | "refused" | "unreachable" | "not-stored";

export interface HiveDesktop {
  version: 1;
  chooseFolder(): Promise<string | null>;
  saveKey(key: string, workspaceId: string): Promise<SaveResult>;
  status(): Promise<DesktopStatus>;
  syncNow(): Promise<void>;
  confirmDeletes(): Promise<void>;
  stop(): Promise<void>;
  onStatus(cb: (s: DesktopStatus) => void): () => void;
}

export const CHANNELS = {
  chooseFolder: "hive:choose-folder",
  saveKey: "hive:save-key",
  status: "hive:status",
  syncNow: "hive:sync-now",
  confirmDeletes: "hive:confirm-deletes",
  stop: "hive:stop",
  pushStatus: "hive:status-changed",
} as const;

// The Mac app's bridge, as the page sees it. It exists only inside the app, on this site; in a
// browser `getDesktop()` answers null. The bridge never answers a key and never takes a path:
// a folder is chosen in the Mac's own picker and comes back only as "~/…" for showing.
export const IDLE: DesktopStatus = {
  state: "idle",
  folder: null,
  workspaceId: null,
  lastAt: null,
  held: 0,
  progress: null,
};

const CALLS = [
  "chooseFolder",
  "saveKey",
  "status",
  "syncNow",
  "confirmDeletes",
  "stop",
  "onStatus",
] as const;

/**
 * The key Stop revokes: the workspace's live key, or null when it has none. "skip" when the Mac
 * is signed out: its own key was already replaced (by another machine or the CLI), so the live
 * key is that other one's and Stop must leave it working.
 */
export function keyToRevoke<K extends { status: string; workspaceId: string }>(
  st: DesktopStatus,
  keys: readonly K[],
): K | "skip" | null {
  if (st.state === "signed-out") return "skip";
  return (
    keys.find(
      (k) => k.status === "active" && k.workspaceId === st.workspaceId,
    ) ?? null
  );
}

export function getDesktop(
  w: unknown = typeof window === "undefined" ? undefined : window,
): HiveDesktop | null {
  const d = (w as { hiveDesktop?: Record<string, unknown> } | undefined)
    ?.hiveDesktop;
  if (!d || d.version !== 1) return null;
  return CALLS.every((c) => typeof d[c] === "function")
    ? (d as unknown as HiveDesktop)
    : null;
}
