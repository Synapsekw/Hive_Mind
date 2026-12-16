"use server";
import { inCurrentHive } from "../current-target";

// The vault's writes, and the one read that opens a note, as server actions. These are public
// HTTP endpoints: each one signs in as the person behind the session cookie (never a service
// key), checks its arguments (in `write.ts`, `validate.ts`) before any query, and lets the
// database decide. No session, no Supabase configuration or an unexpected failure answers
// `{ ok: false }` / `null`.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ImportNote } from "../../import/plan";
import type {
  Review,
  Decision,
  BatchResult,
  ConnectResult,
  WorkspaceMade,
} from "../../import/types";
import { createServerSupabase } from "../../lib/supabase/server";
import type { AttachResult } from "../../topics/types";
import type {
  OpenAnswer,
  Result,
  SharePreview,
  TopicChange,
} from "../../vault/types";
import { attachBatchIn } from "./attach";
import { connectBatchIn } from "./connect";
import { ownHive } from "../own-hive";
import {
  createImportWorkspaceIn,
  reviewBatchIn,
  importBatchIn,
} from "./import";
import { openNoteIn } from "./load-vault";
import {
  addTopicIn,
  createNoteIn,
  deleteNoteIn,
  deletePreviewIn,
  historyIn,
  recentlyDeletedIn,
  restoreIn,
  detachTopicIn,
  previewIn,
  releaseIn,
  reviewIn,
  saveFolderIn,
  saveNoteIn,
  unlinkIn,
} from "./write";

async function withSession<T>(
  fallback: T,
  run: (db: SupabaseClient) => Promise<T>,
): Promise<T> {
  try {
    return await run(await createServerSupabase());
  } catch (e) {
    console.error("vault action failed", e instanceof Error ? e.name : "");
    return fallback;
  }
}

/**
 * One note for the preview, read under the session like every other action: its row, body,
 * links and topics, never the hive's index. Not a write; the vault opens notes with it in place
 * of reloading the page.
 */
export async function openNote(id: string): Promise<OpenAnswer> {
  return withSession<OpenAnswer>({ ok: false }, async (db) => {
    return openNoteIn(db, id, async (hive) => {
      try {
        await db.rpc("touch_memory", { p_hive: hive, p_note: id });
      } catch {
        /* Activity is optional. */
      }
    });
  });
}

export async function createNote(
  hiveId: string,
  workspaceId: string,
  id: string,
  title: string,
  body: string,
): Promise<Result> {
  return withSession<Result>({ ok: false }, (db) =>
    createNoteIn(db, hiveId, workspaceId, id, title, body),
  );
}

export async function saveNote(
  noteId: string,
  choice: unknown,
): Promise<Result> {
  return withSession<Result>({ ok: false }, (db) =>
    inCurrentHive(db, "notes", noteId, () => saveNoteIn(db, noteId, choice)),
  );
}

export async function saveFolder(
  workspaceId: string,
  path: string,
  choice: unknown,
): Promise<Result> {
  return withSession<Result>({ ok: false }, (db) =>
    inCurrentHive(db, "workspaces", workspaceId, () =>
      saveFolderIn(db, workspaceId, path, choice),
    ),
  );
}

export async function reviewNote(noteId: string) {
  return withSession(null, (db) => reviewIn(db, noteId));
}
export async function release(noteId: string, token: string): Promise<Result> {
  return withSession<Result>({ ok: false }, (db) =>
    releaseIn(db, noteId, token),
  );
}

export async function deletePreview(id: string) {
  return withSession(null, (db) => deletePreviewIn(db, id));
}
export async function recentlyDeleted(
  workspace: string,
  after: import("../../vault/types").ArchivedNote | null,
) {
  return withSession(null, (db) => recentlyDeletedIn(db, workspace, after));
}
export async function history(
  id: string,
  archived: boolean,
  version: number | null,
) {
  return withSession(null, (db) => historyIn(db, id, archived, version));
}
export async function restore(id: string, archived: boolean, version: number) {
  return withSession(null, (db) => restoreIn(db, id, archived, version));
}
export async function deleteNote(
  noteId: string,
  token: string,
  keep: boolean,
): Promise<Result> {
  return withSession<Result>({ ok: false }, (db) =>
    deleteNoteIn(db, noteId, token, keep),
  );
}

export async function unlink(linkId: string): Promise<Result> {
  return withSession<Result>({ ok: false }, (db) =>
    inCurrentHive(db, "links", linkId, () => unlinkIn(db, linkId)),
  );
}

export async function detachTopic(
  noteId: string,
  topicId: string,
): Promise<Result> {
  return withSession<Result>({ ok: false }, (db) =>
    inCurrentHive(db, "notes", noteId, () =>
      detachTopicIn(db, noteId, topicId),
    ),
  );
}

export async function addTopic(
  noteId: string,
  topicId: string,
): Promise<TopicChange> {
  return withSession<TopicChange>({ ok: false, reason: "failed" }, (db) =>
    inCurrentHive(db, "notes", noteId, () => addTopicIn(db, noteId, topicId)),
  );
}

export async function preview(
  workspaceId: string,
  path: string,
): Promise<SharePreview | null> {
  return withSession<SharePreview | null>(null, (db) =>
    previewIn(db, workspaceId, path),
  );
}

/**
 * A new workspace for a folder import. `hiveId` is the hive the vault was showing; the page
 * binds it, so the browser sends it back sealed. The workspace is made in that hive, under the
 * person's own member there, or not at all. The arguments are checked in `import.ts`.
 */
export async function createImportWorkspace(
  hiveId: string,
  name: string,
): Promise<WorkspaceMade> {
  return withSession<WorkspaceMade>(
    { ok: false, reason: "failed" },
    async (db) =>
      (await activeImportHive(db, hiveId))
        ? createImportWorkspaceIn(db, hiveId, name)
        : { ok: false, reason: "failed" },
  );
}

/**
 * One batch of a folder import: at most 25 notes and 3 MB, checked again in `import.ts`
 * whatever the browser checked. The hive and the member come from the workspace's own row.
 */
async function activeImportHive(db: SupabaseClient, hiveId: string) {
  const hive = await ownHive(db);
  return hive && hive !== "error" && hive.id === hiveId;
}
export async function reviewBatch(
  hiveId: string,
  workspaceId: string,
  notes: ImportNote[],
): Promise<Review[] | null> {
  return withSession<Review[] | null>(null, async (db) =>
    (await activeImportHive(db, hiveId))
      ? reviewBatchIn(db, workspaceId, notes, hiveId)
      : null,
  );
}

export async function importBatch(
  hiveId: string,
  workspaceId: string,
  notes: (ImportNote & Partial<Decision>)[],
): Promise<BatchResult> {
  return withSession<BatchResult>({ ok: false }, async (db) =>
    (await activeImportHive(db, hiveId))
      ? importBatchIn(db, workspaceId, notes, hiveId)
      : { ok: false },
  );
}

/**
 * One step of turning a workspace's wiki links into links: the 40 notes after the cursor. The
 * arguments are checked in `connect.ts`; the hive and the member come from the workspace's row.
 */
export async function connectWikiLinks(
  workspaceId: string,
  after: string | null,
): Promise<ConnectResult> {
  return withSession<ConnectResult>({ ok: false }, (db) =>
    inCurrentHive(db, "workspaces", workspaceId, () =>
      connectBatchIn(db, workspaceId, after),
    ),
  );
}

/**
 * One step of attaching a workspace's notes to the hive's topics: the 40 notes after the
 * cursor. The arguments are checked in `attach.ts`; the hive and the member come from the
 * workspace's row.
 */
export async function attachTopics(
  workspaceId: string,
  after: string | null,
): Promise<AttachResult> {
  return withSession<AttachResult>({ ok: false }, (db) =>
    inCurrentHive(db, "workspaces", workspaceId, () =>
      attachBatchIn(db, workspaceId, after),
    ),
  );
}
