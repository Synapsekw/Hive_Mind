// What the gallery's server actions do, given a client signed in as the person. Each checks its
// argument before any query and answers only a link, `{ ok }` or nothing. The database decides
// which rows can be read and deleted: a file the caller cannot read and one that does not exist
// both come back as no row, and are answered the same way. A file's place in storage is used to
// sign or remove it and is never returned. Only an error's code and message are logged. Moving a
// file's home note uses `gallery_move`, which checks the reviewed audiences and ownership.
import type { SupabaseClient } from "@supabase/supabase-js";
import { canPreviewSource, OFFICE } from "../../gallery/kind";
import type {
  MoveResult,
  Kind,
  NoteChoice,
  OpenLink,
  Result,
} from "../../gallery/types";
import { ownHive } from "../own-hive";
import {
  checkedAudience,
  validStamp,
  BUCKET,
  kindOf,
  LINK_SECONDS,
} from "./load-gallery";
import { cleanQuery, isUuid, safeFilename } from "./validate";

type Db = Pick<SupabaseClient, "from" | "auth" | "storage" | "rpc">;
type Row = Record<string, unknown>;
type Res = { data: unknown; error: { code?: string; message: string } | null };

const NO: Result = { ok: false };
const YES: Result = { ok: true };

const text = (v: unknown): string => (typeof v === "string" ? v : "");

function failed(what: string, res: Res): boolean {
  if (!res.error) return false;
  console.error(`${what} failed`, res.error.code, res.error.message);
  return true;
}

/** A storage error has a status in place of a code. */
function storageFailed(what: string, error: unknown): boolean {
  if (!error) return false;
  const e = error as { statusCode?: unknown; message?: unknown };
  console.error(`${what} failed`, e.statusCode, e.message);
  return true;
}

type FileRow = {
  member_id: string;
  path: string;
  name: string;
  kind: Kind;
  /** The import's preview copy, when there is one. Never returned. */
  copy: { path: string; as: "pdf" | "html" } | null;
};

/** The row as the caller's session may read it, or null: missing and unreadable look the same. */
async function readable(db: Db, id: string): Promise<FileRow | null> {
  const res = (await db
    .from("files")
    .select("id,member_id,storage_path,name,kind,preview_path")
    .eq("id", id)
    .limit(1)) as Res;
  if (failed("file query", res)) return null;
  const r = Array.isArray(res.data) ? (res.data[0] as Row | undefined) : null;
  if (!r) return null;
  const path = text(r.storage_path);
  if (!path) return null;
  const preview = text(r.preview_path);
  const as = preview.endsWith(".pdf")
    ? "pdf"
    : preview.endsWith(".html")
      ? "html"
      : null;
  return {
    member_id: text(r.member_id),
    path,
    name: text(r.name),
    // Stored on insert from the name and the declared type (public.file_kind).
    kind: kindOf(r),
    copy: as ? { path: preview, as } : null,
  };
}

/** Shown by the viewer from a plain link: drawn as pixels, or fetched and checked as text or PDF. */
const INLINE = new Set<Kind>(["image", "pdf", "text", "csv"]);
const NOTE_CHOICES = 20;

/**
 * A link that saves the file under its name if someone opens it on its own. A name that could
 * inject a header is left out (the browser then names it).
 */
const saving = (url: string, name: string) =>
  `${url}${url.includes("?") ? "&" : "?"}download=${encodeURIComponent(safeFilename(name) ? name : "")}`;

/** A ten-minute link to the object. */
async function sign(db: Db, path: string): Promise<string | null> {
  const { data, error } = await db.storage
    .from(BUCKET)
    .createSignedUrl(path, LINK_SECONDS);
  if (storageFailed("signing", error)) return null;
  return data?.signedUrl || null;
}

/** A link to show the file, what it is, and whether it is the import's preview copy. The copy
 * is chosen by the file's kind, never by the copy's ending alone: an Office file shows only a
 * PDF copy and a web page only an HTML copy, so a copy of the wrong sort is never shown. */
export async function openIn(db: Db, id: unknown): Promise<OpenLink | null> {
  if (!isUuid(id)) return null;
  const file = await readable(db, id);
  if (!file) return null;
  // Prefer the imported PDF, including for legacy Office formats.
  if (OFFICE.has(file.kind) && file.copy) {
    if (file.copy?.as !== "pdf") return null;
    const url = await sign(db, file.copy.path);
    return url ? { url, kind: file.kind, copy: "pdf" } : null;
  }
  // A web page (or its bundled copy) is fetched by the viewer and shown in a sandboxed frame.
  // Its link carries the download disposition, so opened on its own it is saved, never shown
  // as a page; fetch() ignores the disposition.
  if (file.kind === "web") {
    const copy = file.copy?.as === "html" ? file.copy : null;
    const url = await sign(db, copy ? copy.path : file.path);
    if (!url) return null;
    return copy
      ? { url: saving(url, file.name), kind: "web", copy: "html" }
      : { url: saving(url, file.name), kind: "web" };
  }
  // Read supported document originals as data. Opening the URL itself must download
  // the file, regardless of the MIME type a sender may have declared.
  if (canPreviewSource(file)) {
    const url = await sign(db, file.path);
    return url ? { url: saving(url, file.name), kind: file.kind } : null;
  }
  // Video and audio play from the link. Their kind comes from the extension alone, whatever
  // type was declared, so the link carries the download disposition too: opened on its own it is
  // saved, never rendered as a page. <video> and <audio> ignore the disposition.
  if (file.kind === "video" || file.kind === "audio") {
    const url = await sign(db, file.path);
    return url ? { url: saving(url, file.name), kind: file.kind } : null;
  }
  // Only what the viewer shows gets a link without the download disposition: anything else
  // (a page, a drawing, a mislabelled file) could be rendered by the browser if opened inline.
  // Text and CSV are kinds only when declared as text/plain, text/markdown or text/csv, which a
  // browser shows as text; the viewer fetches them and never renders them as HTML.
  if (!INLINE.has(file.kind)) return null;
  const url = await sign(db, file.path);
  return url ? { url, kind: file.kind } : null;
}

/** A link that saves the file under its own name. */
export async function downloadIn(
  db: Db,
  id: unknown,
): Promise<{ url: string } | null> {
  if (!isUuid(id)) return null;
  const file = await readable(db, id);
  if (!file) return null;
  // The download parameter is added here, not through the client library's option, which
  // encodes the name a second time ("R&D.pdf" would be saved as "R%26D.pdf"). The parameter is
  // not part of what is signed. An empty value saves the file under the object's own name.
  const url = await sign(db, file.path);
  return url ? { url: saving(url, file.name) } : null;
}

/** The caller's member id in their own hive, read now; null when it cannot be told. */
export async function myMember(
  db: Pick<SupabaseClient, "from" | "auth">,
): Promise<string | null> {
  const { data } = await db.auth.getUser();
  const uid = data.user?.id;
  if (!uid) return null;
  const hive = await ownHive(db, uid);
  return hive === "error" || hive === null ? null : hive.memberId;
}

/**
 * Deletes the caller's own file. A file shared with the caller is readable but not theirs, so it
 * is refused here, before storage is touched. The stored object and its preview copy go first, so the content is
 * certainly gone if the second step fails; the row that is then left can be deleted again, which
 * is why an object that is already gone does not stop the row delete.
 */
export async function deleteIn(db: Db, id: unknown): Promise<Result> {
  if (!isUuid(id)) return NO;
  const mine = await myMember(db);
  if (!mine) return NO;
  const file = await readable(db, id);
  if (!file || file.member_id !== mine) return NO;

  // The copy goes with the file, in the same call.
  const objects = file.copy ? [file.path, file.copy.path] : [file.path];
  const removed = await db.storage.from(BUCKET).remove(objects);
  if (storageFailed("removing the object", removed.error)) return NO;

  // By id alone: the database refuses a row that is not the caller's.
  const res = (await db
    .from("files")
    .delete()
    .eq("id", id)
    .select("id")) as Res;
  if (failed("deleteFile", res)) return NO;
  return Array.isArray(res.data) && res.data.length > 0 ? YES : NO;
}

/**
 * Moves the caller's file to another of their own notes, or to none (`noteId` null): who may
 * read a file follows its home note. The database checks both are the caller's and logs it.
 */
export async function setHomeIn(
  db: Db,
  hive: unknown,
  fileId: unknown,
  noteId: unknown,
  before: unknown,
  after: unknown,
): Promise<MoveResult> {
  if (
    !isUuid(hive) ||
    !isUuid(fileId) ||
    (noteId !== null && !isUuid(noteId)) ||
    (before !== null && !validStamp(before)) ||
    (noteId === null ? after !== null : !validStamp(after))
  )
    return { ok: false };
  const res = await db.rpc("gallery_move", {
    p_hive: hive,
    p_file: fileId,
    p_note: noteId,
    p_before: before,
    p_after: after,
  });
  if (res.error || !res.data) return { ok: false };
  if (noteId === null && res.data.note === null)
    return { ok: true, note: null };
  const n = res.data.note;
  const access = checkedAudience(n?.access);
  return n?.id === noteId && access && access.stamp === after
    ? { ok: true, note: { id: n.id, title: text(n.title), access } }
    : { ok: false };
}

/** The query as a case-blind "contains" pattern; `*` is PostgREST's own wildcard, so it goes. */
const pattern = (q: string) =>
  `%${q.replace(/\*/g, "").replace(/[\\%_]/g, "\\$&")}%`;

/**
 * Up to 20 of the caller's own notes in their hive whose title contains `query`, newest first:
 * the choices for a file's home note and an upload's. An empty query lists the newest.
 */
export async function findNotesIn(
  db: Db,
  query: unknown,
): Promise<NoteChoice[]> {
  const q = cleanQuery(query);
  if (q === null) return [];
  const mine = await myMember(db);
  if (!mine) return [];
  let search = db
    .from("notes")
    .select("id,title,path,access:gallery_access")
    .in("member_id", [mine]);
  if (q) search = search.ilike("title", pattern(q));
  const res = (await search
    .order("updated_at", { ascending: false })
    .limit(NOTE_CHOICES)) as Res;
  if (failed("note search", res)) return [];
  return (Array.isArray(res.data) ? (res.data as Row[]) : []).map((n) => ({
    id: text(n.id),
    title: text(n.title),
    path: text(n.path),
    access: checkedAudience(n.access),
  }));
}
