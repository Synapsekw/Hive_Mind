import type { LocalItem, SyncIssue } from "./syncReview.ts";
export type LocalPreview = {
  manifest: LocalItem[];
  excluded: string[];
  id: string;
};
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
  lastAt: string | null; // ISO, last fully successful run
  keyId?: string;
  failed?: number;
  tooBig?: number;
  deferred?: number;
  issues?: SyncIssue[];
  held: number; // deletions held back on the last run
  progress: { done: number; total: number } | null;
};

export type SaveResult =
  | "ok"
  | "pending"
  | "no-folder"
  | "bad-key"
  | "refused"
  | "unreachable"
  | "not-stored";

export interface HiveDesktop {
  version: 2;
  chooseFolder(): Promise<string | null>;
  scan(): Promise<LocalPreview>;
  saveKey(
    key: string,
    workspaceId: string,
    previewId: string,
  ): Promise<SaveResult>;
  status(): Promise<DesktopStatus>;
  syncNow(): Promise<void>;
  confirmDeletes(): Promise<void>;
  stop(): Promise<void>;
  onStatus(cb: (s: DesktopStatus) => void): () => void;
}

export const CHANNELS = {
  chooseFolder: "hive:choose-folder",
  scan: "hive:scan",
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
  "scan",
  "saveKey",
  "status",
  "syncNow",
  "confirmDeletes",
  "stop",
  "onStatus",
] as const;

/** A workspace can already have another device before this Mac polls again. */
export function keyToRevoke<
  K extends { id: string; status: string; workspaceId: string },
>(st: DesktopStatus, keys: readonly K[]): K | "skip" | null {
  if (!st.workspaceId) return null;
  if (!st.keyId || st.state === "signed-out") return "skip";
  return (
    keys.find(
      (k) =>
        k.id === st.keyId &&
        k.status === "active" &&
        k.workspaceId === st.workspaceId,
    ) ?? "skip"
  );
}

export function getDesktop(
  w: unknown = typeof window === "undefined" ? undefined : window,
): HiveDesktop | null {
  const d = (w as { hiveDesktop?: Record<string, unknown> } | undefined)
    ?.hiveDesktop;
  if (!d || d.version !== 2) return null;
  return CALLS.every((c) => typeof d[c] === "function")
    ? (d as unknown as HiveDesktop)
    : null;
}
