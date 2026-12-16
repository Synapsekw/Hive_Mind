// What the folder import's two server actions answer, and the pair of them as the import screen
// takes it. Types only: safe to import anywhere.
import type { ImportNote } from "./plan";
import type { AttachResult } from "../topics/types";

import type { Audience } from "../gallery/types";
export type ImportChoice = "private" | "inherit" | "skip" | "copy";
export type Decision = { choice: ImportChoice; stamp: string };
export type Review = {
  path: string;
  status: "new" | "identical" | "conflict";
  copy: string | null;
  access: Audience;
  stamp: string;
};
export type Outcome =
  "skipped" | "changed" | "created" | "updated" | "unchanged" | "failed";

/** One outcome per path of the batch, in the order sent; `ok: false` when the batch was refused. */
export type BatchResult =
  { ok: true; outcomes: { path: string; outcome: Outcome }[] } | { ok: false };

export type WorkspaceMade =
  | { ok: true; id: string }
  | { ok: false; reason: "name" | "taken" | "limit" | "failed" };

export type ImportActions = {
  /** Bound to the shown hive on the server. */
  createWorkspace(name: string): Promise<WorkspaceMade>;
  reviewBatch(
    workspaceId: string,
    notes: ImportNote[],
  ): Promise<Review[] | null>;
  importBatch(
    workspaceId: string,
    notes: (ImportNote & Partial<Decision>)[],
  ): Promise<BatchResult>;
  /** One step of turning the workspace's wiki links into links, from the cursor `after`. */
  connect(workspaceId: string, after: string | null): Promise<ConnectResult>;
  /** One step of attaching the workspace's notes to the hive's topics, from the cursor `after`. */
  attach(workspaceId: string, after: string | null): Promise<AttachResult>;
};

/**
 * One step of connecting a workspace's wiki links. `next` is the cursor for the step after, null
 * when the workspace is done. `total` is the workspace's notes; `scanned` this step's.
 */
export type ConnectResult =
  | {
      ok: true;
      next: string | null;
      total: number;
      scanned: number;
      linked: number;
      already: number;
      missing: number;
      failed: number;
    }
  | { ok: false };
