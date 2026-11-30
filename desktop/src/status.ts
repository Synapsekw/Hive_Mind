import type { Report } from "../../sync/src/run.ts";
import {
  FolderMissing,
  KeyRefused,
  Unreachable,
} from "../../sync/src/store.ts";
import type { DesktopState } from "../../web/src/settings/desktop.ts";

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
