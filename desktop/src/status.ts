import type { Report } from "../../sync/src/run.ts";
import {
  FolderMissing,
  KeyRefused,
  Unreachable,
} from "../../sync/src/store.ts";
import type { State } from "../../sync/src/config.ts";
import {
  IDLE,
  type DesktopState,
  type DesktopStatus,
} from "../../web/src/settings/desktop.ts";

/** What the files on this Mac say about its setup; null when there is no config or no key. */
export type SetUp = {
  folder: string; // display form, "~/…"
  workspaceId: string | null;
  last: State["last"];
} | null;

/** What the page and the menu bar are shown: idle whenever the Mac is not set up. */
export function statusOf(mem: DesktopStatus, s: SetUp): DesktopStatus {
  if (!s) return { ...IDLE };
  return {
    ...mem,
    folder: s.folder,
    workspaceId: s.workspaceId,
    lastAt: s.last?.at ?? null,
    held: s.last?.refused ?? 0,
    state:
      mem.state !== "idle"
        ? mem.state
        : !s.last
          ? "syncing"
          : s.last.refused > 0
            ? "needs-you"
            : "synced",
  };
}

/**
 * What to do with a run that just finished. Stop (or a new setup) bumps the generation, so a run
 * that started before it is never shown; after a Stop, what it wrote is removed again.
 */
export function afterRun(o: {
  startedGen: number;
  gen: number;
  setUp: boolean;
}): "show" | "refresh" | "clear" | "idle" {
  if (o.gen !== o.startedGen) return o.setUp ? "refresh" : "clear";
  return o.setUp ? "show" : "idle";
}

export type Outcome =
  | { kind: "not-set-up" }
  | { kind: "skipped" }
  | { kind: "ok"; report: Report }
  | { kind: "error"; error: unknown };

export function stateOf(o: Outcome, before: DesktopState): DesktopState {
  if (o.kind === "not-set-up") return "idle";
  if (o.kind === "skipped") return before;
  if (o.kind === "ok")
    return o.report.refusedDeletes > 0 ? "needs-you" : "synced";
  if (o.error instanceof KeyRefused) return "signed-out";
  if (o.error instanceof FolderMissing) return "folder-missing";
  if (o.error instanceof Unreachable) return "offline";
  return "error";
}
