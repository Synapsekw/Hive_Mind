// A private reservation exists before signing. A retry verifies the same slot and only
// requests another PUT when Storage confirms the object is missing.
import type { SupabaseClient } from "@supabase/supabase-js";
import { mimeFor } from "../../gallery/mime";
import type { Result, UploadStart, UploadFinish } from "../../gallery/types";
import { ownHive } from "../own-hive";
import {
  BUCKET,
  FILE_COLUMNS,
  notesFor,
  thumbsFor,
  toFile,
  validStamp,
} from "./load-gallery";
import {
  cleanUploadRequest,
  isUuid,
  safeFilename,
  MAX_UPLOAD_BYTES,
} from "./validate";
export { MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES } from "./validate";
type Db = Pick<SupabaseClient, "from" | "auth" | "storage" | "rpc">;
const dir = (member: string, workspace: string, batch: string) =>
  [member, workspace, "uploads", batch].join("/");
const retry: UploadFinish = { state: "retry" };
async function sign(db: Db, key: string) {
  try {
    const { data, error } = await db.storage
      .from(BUCKET)
      .createSignedUploadUrl(key);
    return !error && data?.signedUrl ? data.signedUrl : null;
  } catch {
    return null;
  }
}

export async function startUploadIn(
  db: Db,
  raw: unknown,
  displayed?: string,
): Promise<UploadStart | null> {
  const req = cleanUploadRequest(raw);
  if (!req) return null;
  const stamp = (raw as { stamp?: unknown }).stamp ?? null;
  if (req.noteId ? !validStamp(stamp) : stamp !== null) return null;
  const uid = (await db.auth.getUser()).data.user?.id;
  if (!uid) return null;
  const hive = await ownHive(db, uid);
  if (
    !hive ||
    hive === "error" ||
    (displayed !== undefined && displayed !== hive.id)
  )
    return null;
  // No home is private under files_select, even if someone already shares an Uploads.md.
  const dest = req.noteId
    ? await db
        .from("notes")
        .select("workspace_id")
        .eq("member_id", hive.memberId)
        .eq("id", req.noteId)
        .limit(1)
    : await db
        .from("workspaces")
        .select("id")
        .eq("member_id", hive.memberId)
        .order("created_at", { ascending: true })
        .limit(1);
  const row = dest.data?.[0];
  const workspace = row && ("workspace_id" in row ? row.workspace_id : row.id);
  if (dest.error || !isUuid(workspace)) return null;
  const { data, error } = await db.rpc("gallery_begin", {
    p_hive: hive.id,
    p_workspace: workspace,
    p_note: req.noteId,
    p_stamp: stamp,
    p_files: req.files.map((f) => ({ ...f, mime: mimeFor(f.name) })),
  });
  if (
    error ||
    !isUuid(data?.batch) ||
    !Array.isArray(data.ids) ||
    data.ids.length !== req.files.length ||
    !data.ids.every(isUuid)
  )
    return null;
  const batch = data.batch;
  const base = dir(hive.memberId, workspace, batch);
  const slots = await Promise.all(
    req.files.map(async ({ name }, i) => {
      const id: string = data.ids[i];
      return { name, id, url: await sign(db, base + "/" + id) };
    }),
  );
  return { batch, noteId: req.noteId, slots };
}

export async function finishUploadIn(
  db: Db,
  batch: unknown,
  slot: unknown,
  name: unknown,
  folder: unknown,
  displayed?: string,
): Promise<UploadFinish> {
  if (
    !isUuid(batch) ||
    !isUuid(slot) ||
    !safeFilename(name) ||
    (folder !== null && !isUuid(folder))
  )
    return { state: "invalid" };
  const uid = (await db.auth.getUser()).data.user?.id;
  if (!uid) return retry;
  const hive = await ownHive(db, uid, { profile: true });
  if (
    !hive ||
    hive === "error" ||
    (displayed !== undefined && displayed !== hive.id)
  )
    return retry;
  const session = await db
    .from("sessions")
    .select("hive_id,member_id,workspace_id")
    .eq("id", batch)
    .eq("member_id", hive.memberId)
    .limit(1);
  const s = session.data?.[0];
  if (
    session.error ||
    !isUuid(s?.workspace_id) ||
    s.member_id !== hive.memberId ||
    s.hive_id !== hive.id
  )
    return retry;
  const base = dir(hive.memberId, s.workspace_id, batch);
  const mime = mimeFor(name);
  const bucket = db.storage.from(BUCKET);
  const listed = await bucket.list(base, { search: slot });
  if (listed.error) return retry;
  const object = listed.data?.find((o) => o.name === slot);
  const size = object?.metadata?.size;
  const stored = String(object?.metadata?.mimetype ?? "")
    .split(";")[0]!
    .trim()
    .toLowerCase();
  if (
    object &&
    (typeof size !== "number" ||
      !Number.isSafeInteger(size) ||
      size < 0 ||
      size > MAX_UPLOAD_BYTES ||
      !["application/octet-stream", mime].includes(stored))
  )
    return { state: "invalid" };
  const { data: id, error } = await db.rpc("gallery_record", {
    p_hive: hive.id,
    p_batch: batch,
    p_slot: slot,
    p_size: object ? size : null,
    p_mime: mime,
    p_folder: folder,
  });
  if (error) return error.code === "P0002" ? { state: "changed" } : retry;
  if (id === null && !object) {
    const url = await sign(db, base + "/" + slot);
    return url ? { state: "missing", url } : retry;
  }
  if (!isUuid(id)) return retry;
  const saved = await db
    .from("files")
    .select(FILE_COLUMNS)
    .eq("id", id)
    .eq("session_id", batch)
    .limit(1);
  const row = saved.data?.[0];
  if (
    saved.error ||
    !row ||
    row.member_id !== hive.memberId ||
    row.storage_path !== base + "/" + slot
  )
    return retry;
  const [notes, thumbs, joined] = await Promise.all([
    notesFor(db, [row.note_id]),
    thumbsFor(db, [row]),
    folder
      ? db
          .from("gallery_folder_files")
          .select("folder_id")
          .eq("folder_id", folder)
          .eq("file_id", id)
          .limit(1)
      : null,
  ]);
  if (!notes) return retry;
  const inFolder =
    folder && joined?.data?.[0]?.folder_id === folder ? [folder] : [];
  return {
    state: "recorded",
    file: toFile(row, {
      mine: new Set([hive.memberId]),
      names: new Map([[hive.memberId, hive.displayName]]),
      notes,
      thumbs,
      folders: new Map([[id, inFolder]]),
    }),
  };
}

export async function endUploadIn(
  db: Db,
  batch: unknown,
  noteId: unknown,
  member?: string,
): Promise<Result> {
  if (!isUuid(batch) || (noteId !== null && !isUuid(noteId)))
    return { ok: false };
  if (member) {
    const s = await db
      .from("sessions")
      .select("id")
      .eq("id", batch)
      .eq("member_id", member)
      .limit(1);
    if (s.error || !s.data?.length) return { ok: false };
  }
  const { error } = await db.rpc("upload_session_end", {
    p_session: batch,
    p_note: noteId,
  });
  if (error) {
    console.error("closing upload failed", error.code);
    return { ok: false };
  }
  return { ok: true };
}
