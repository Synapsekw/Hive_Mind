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
  keyId?: string;
  last: State["last"];
} | null;

/** What the page and the menu bar are shown: idle whenever the Mac is not set up. */
export function statusOf(mem: DesktopStatus, s: SetUp): DesktopStatus {
  if (!s) return { ...IDLE };
  const last = s.last;
  const partial = !!(
    last?.failed ||
    last?.tooBig ||
    last?.refused ||
    last?.deferred
  );
  const saved: DesktopState = !last
    ? "syncing"
    : (last.stopped ?? (partial ? "needs-you" : last.ok ? "synced" : "error"));
  return {
    ...mem,
    folder: s.folder,
    workspaceId: s.workspaceId,
    keyId: s.keyId,
    lastAt: last?.successAt ?? (last?.ok && !partial ? last.at : null),
    held: last?.refused ?? 0,
    failed: last?.failed ?? 0,
    tooBig: last?.tooBig ?? 0,
    deferred: last?.deferred ?? 0,
    issues: last?.issues ?? [],
    state: mem.state === "idle" ? saved : mem.state,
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
    return o.report.refusedDeletes ||
      o.report.failed.length ||
      o.report.tooBig.length ||
      o.report.counts.too_big ||
      o.report.deferred
      ? "needs-you"
      : "synced";
  if (o.error instanceof KeyRefused) return "signed-out";
  if (o.error instanceof FolderMissing) return "folder-missing";
  if (o.error instanceof Unreachable) return "offline";
  return "error";
}
