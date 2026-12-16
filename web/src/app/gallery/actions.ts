"use server";

// The gallery's server actions. These are public HTTP endpoints: each one signs in as the person
// behind the session cookie (never a service key), checks its arguments before any query, and
// lets the database decide. No session, no Supabase configuration or an unexpected failure
// answers `null` / `{ ok: false }` / `[]`, the same as a file that is not there.
import type {
  Review,
  Approval,
  Listing,
  Passage,
  Target,
} from "../../gallery/approved";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Cursor,
  IndexedText,
  UploadFinish,
  UploadRequest,
  MoveResult,
  GalleryFolder,
  GalleryPage,
  NoteChoice,
  OpenLink,
  Result,
  ServerFilter,
  UploadStart,
} from "../../gallery/types";
import { createServerSupabase } from "../../lib/supabase/server";
import {
  addToFolderIn,
  createFolderIn,
  deleteFolderIn,
  removeFromFolderIn,
  renameFolderIn,
} from "./folders";
import { loadIndexPage, loadPage as loadPageIn } from "./load-gallery";
import { endUploadIn, finishUploadIn, startUploadIn } from "./upload";
import { ownHive } from "../own-hive";
import { cleanCursor, cleanIndex, isUuid, cleanServerFilter } from "./validate";
import { deleteIn, downloadIn, findNotesIn, openIn, setHomeIn } from "./write";

const NO: Result = { ok: false };

async function withSession<T>(
  displayed: string,
  fallback: T,
  run: (db: SupabaseClient, member: string) => Promise<T>,
  folder?: string,
): Promise<T> {
  try {
    if (!isUuid(displayed)) return fallback;
    const db = await createServerSupabase();
    const hive = await ownHive(db);
    if (!hive || hive === "error" || hive.id !== displayed) return fallback;
    if (folder !== undefined) {
      if (!isUuid(folder)) return fallback;
      const found = await db
        .from("gallery_folders")
        .select("id")
        .eq("id", folder)
        .eq("member_id", hive.memberId)
        .limit(1);
      if (found.error || !found.data?.length) return fallback;
    }
    return await run(db, hive.memberId);
  } catch (e) {
    console.error("gallery action failed", e instanceof Error ? e.name : "");
    return fallback;
  }
}

export async function openFile(id: string) {
  try {
    return await openIn(await createServerSupabase(), id);
  } catch {
    return null;
  }
}
export async function downloadFile(id: string) {
  try {
    return await downloadIn(await createServerSupabase(), id);
  } catch {
    return null;
  }
}

export async function deleteFile(
  displayed: string,
  id: string,
): Promise<Result> {
  return withSession<Result>(displayed, NO, (db) => deleteIn(db, id));
}

/** Up to 200 files matching the server filter, after `cursor` when given. */
export async function loadPage(
  displayed: string,
  filter: ServerFilter,
  cursor: Cursor | null,
): Promise<GalleryPage | null> {
  const clean = cleanServerFilter(filter);
  if (!clean) return null;
  let after: Cursor | null = null;
  if (cursor !== null) {
    after = cleanCursor(cursor, clean.sort);
    if (!after) return null;
  }
  return withSession<GalleryPage | null>(displayed, null, (db) =>
    loadPageIn(db, clean, after),
  );
}

export async function indexPage(displayed: string, after: string | null) {
  if (after !== null && !isUuid(after)) return null;
  return withSession(displayed, null, (db, member) =>
    loadIndexPage(db, displayed, member, after),
  );
}

export async function saveIndex(
  displayed: string,
  id: string,
  value: IndexedText & { version?: string },
): Promise<Result> {
  const clean = cleanIndex(value);
  if (!isUuid(id) || !clean) return NO;
  return withSession<Result>(displayed, NO, async (db) => {
    const { error, data } = await db.rpc("gallery_save_index", {
      p_hive: displayed,
      p_file: id,
      p_version: clean.version,
      p_text: clean.text,
      p_status: clean.status,
    });
    return { ok: !error && data === true };
  });
}

export async function setHome(
  displayed: string,
  fileId: string,
  noteId: string | null,
  before: string | null,
  after: string | null,
): Promise<MoveResult> {
  return withSession<MoveResult>(displayed, { ok: false }, (db) =>
    setHomeIn(db, displayed, fileId, noteId, before, after),
  );
}

export async function findMyNotes(
  displayed: string,
  query: string,
): Promise<NoteChoice[]> {
  return withSession<NoteChoice[]>(displayed, [], (db) =>
    findNotesIn(db, query),
  );
}

export async function createFolder(
  displayed: string,
  name: string,
  parentId: string | null,
): Promise<GalleryFolder | null> {
  return withSession<GalleryFolder | null>(displayed, null, (db) =>
    createFolderIn(db, name, parentId),
  );
}

export async function renameFolder(
  displayed: string,
  id: string,
  name: string,
): Promise<Result> {
  return withSession<Result>(
    displayed,
    NO,
    (db) => renameFolderIn(db, id, name),
    id,
  );
}

export async function deleteFolder(
  displayed: string,
  id: string,
): Promise<Result> {
  return withSession<Result>(displayed, NO, (db) => deleteFolderIn(db, id), id);
}

export async function addToFolder(
  displayed: string,
  folderId: string,
  fileIds: string[],
): Promise<Result> {
  return withSession<Result>(
    displayed,
    NO,
    (db) => addToFolderIn(db, folderId, fileIds),
    folderId,
  );
}

export async function removeFromFolder(
  displayed: string,
  folderId: string,
  fileId: string,
): Promise<Result> {
  return withSession<Result>(
    displayed,
    NO,
    (db) => removeFromFolderIn(db, folderId, fileId),
    folderId,
  );
}

export async function startUpload(
  displayed: string,
  req: UploadRequest,
): Promise<UploadStart | null> {
  return withSession<UploadStart | null>(
    displayed,
    null,
    (db) => startUploadIn(db, req, displayed),
    req?.folderId ?? undefined,
  );
}
export async function finishUpload(
  displayed: string,
  batch: string,
  slotId: string,
  name: string,
  folderId: string | null,
): Promise<UploadFinish> {
  return withSession<UploadFinish>(displayed, { state: "retry" }, (db) =>
    finishUploadIn(db, batch, slotId, name, folderId, displayed),
  );
}
export async function endUpload(
  displayed: string,
  batch: string,
  noteId: string | null,
): Promise<Result> {
  return withSession<Result>(displayed, NO, (db, member) =>
    endUploadIn(db, batch, noteId, member),
  );
}

export async function reviewDocument(displayed: string, file: string) {
  if (!isUuid(file)) return null;
  return withSession<Review | null>(displayed, null, async (db) => {
    const { data, error } = await db.rpc("review_document", {
      p_hive: displayed,
      p_file: file,
    });
    return error ? null : data;
  });
}
export async function approveDocument(
  displayed: string,
  file: string,
  stamp: string,
  replace: string | null,
) {
  if (
    !isUuid(file) ||
    typeof stamp !== "string" ||
    !/^[0-9a-f]{64}$/.test(stamp) ||
    (replace !== null && !isUuid(replace))
  )
    return null;
  return withSession<Approval | null>(displayed, null, async (db) => {
    const { data, error } = await db.rpc("approve_document", {
      p_hive: displayed,
      p_file: file,
      p_stamp: stamp,
      p_replace: replace,
    });
    return error ? null : data;
  });
}
export async function withdrawDocument(displayed: string, approval: string) {
  if (!isUuid(approval)) return false;
  return withSession<boolean>(displayed, false, async (db) => {
    const { data, error } = await db.rpc("withdraw_document", {
      p_hive: displayed,
      p_approval: approval,
    });
    return !error && data === true;
  });
}
export async function searchDocuments(
  displayed: string,
  q: string,
  after: string | null,
  mine: boolean,
) {
  if (
    typeof q !== "string" ||
    q.length > 200 ||
    typeof mine !== "boolean" ||
    (after !== null && !isUuid(after))
  )
    return null;
  return withSession<Listing | null>(displayed, null, async (db) => {
    const { data, error } = await db.rpc("search_approved_documents", {
      p_hive: displayed,
      p_query: q.trim(),
      p_after: after,
      p_mine: mine,
    });
    if (error || !Array.isArray(data)) return null;
    return {
      documents: data.slice(0, 20),
      next: data.length > 20 ? data[19].document_id : null,
    };
  });
}
export async function readDocument(displayed: string, target: Target) {
  if (
    !target ||
    !isUuid(target.id) ||
    (target.approval !== null && !isUuid(target.approval)) ||
    !Number.isInteger(target.part) ||
    target.part < 1 ||
    target.part > 9 ||
    (!target.approval && target.part !== 1)
  )
    return null;
  return withSession<Passage | null>(displayed, null, async (db) => {
    const { data, error } = await db.rpc("read_approved_document", {
      p_hive: displayed,
      p_document: target.id,
      p_approval: target.approval,
      p_part: target.part,
    });
    return error ? null : data;
  });
}

// An old citation must never silently download a replacement. Read the
// pinned revision again under the same person's session before signing.
export async function approvedOriginal(
  displayed: string,
  id: string,
  approval: string,
) {
  if (!isUuid(id) || !isUuid(approval)) return null;
  return withSession<{ url: string } | null>(displayed, null, async (db) => {
    const { data, error } = await db.rpc("read_approved_document", {
      p_hive: displayed,
      p_document: id,
      p_approval: approval,
      p_part: 1,
    });
    if (error || !data || !isUuid(data.file_id)) return null;
    return downloadIn(db, data.file_id);
  });
}
