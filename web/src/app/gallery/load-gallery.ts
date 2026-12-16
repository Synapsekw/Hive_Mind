// What `/gallery` reads, given a client signed in as the person. Row-level security decides
// every row; nothing here decides who may see a file. A file's place in storage is read to sign
// its thumbnail and stops here: `toFile` builds what the browser gets from named values only.
import type { SupabaseClient } from "@supabase/supabase-js";
import { KINDS, OFFICE, PDF_THUMB_MAX, THUMB_MAX } from "../../gallery/kind";
import type {
  Audience,
  Cursor,
  GalleryData,
  GalleryFile,
  GalleryFolder,
  GalleryPage,
  GallerySession,
  Kind,
  NoteRef,
  ServerFilter,
} from "../../gallery/types";
import { homeSharing } from "../../gallery/text";
import { memberLabels } from "../../lib/member-labels";
import { VAULT_FOLDERS_MAX } from "../../gallery/vault-tree";
import { ownHive, sessionUserId } from "../own-hive";

export type GalleryLoad =
  | { state: "ok"; data: GalleryData }
  | { state: "no-hive" }
  | { state: "error" };

type Db = Pick<SupabaseClient, "from" | "auth" | "storage">;
/** The page loader also reads the vault's folder counts, through the database's function. */
type PageDb = Db & Pick<SupabaseClient, "rpc">;
type Row = Record<string, unknown>;
type Res = { data: unknown; error: { code?: string; message: string } | null };
const VAULT_FOLDERS = "gallery_vault_folders";

/**
 * A vault folder as a LIKE prefix: its own `\`, `%` and `_` escaped (LIKE's default escape is
 * the backslash), then everything below it. The folder has passed `cleanVaultFolder`.
 */
const likePrefix = (folder: string) => `${folder.replace(/[\\%_]/g, "\\$&")}/%`;

/** The file index. `storage_path`, `preview_path`, `source_path`, `workspace_id` and `member_id`
 * are used here and not returned as they are. */
export const FILE_COLUMNS =
  "id,member_id,workspace_id,note_id,storage_path,name,mime,size_bytes,created_at,kind,session_id,vault_path,source_path,dated_at,preview_path,index_version,gallery_text(status)";
export const NOTE_COLUMNS = "id,title,member_id,access:gallery_access";
/** Never `client_key`: it is the agent's own handle on the session. */
const SESSION_COLUMNS =
  "id,title,agent_name,started_at,ended_at,note_id,member_id";

export const BUCKET = "files";
/** Signed links live ten minutes. */
export const LINK_SECONDS = 600;
const PAGE = 200;
const INDEX_PAGE = 20;
const IDS_PER_REQUEST = 50;
/** The most folder memberships the first page reads; a person with more sees the newest files'. */
const MEMBERSHIPS = 5000;
const FOLDERS = 1000;
const OPEN_SESSION = "Open session";

/** No server filter: the newest files of the hive. */
export const NO_FILTER: ServerFilter = {
  kinds: [],
  session: null,
  owner: null,
  agent: null,
  folder: null,
  vault: null,
  from: null,
  to: null,
};

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const rows = (res: Res): Row[] => (Array.isArray(res.data) ? res.data : []);
const chunks = <T>(all: T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < all.length; i += IDS_PER_REQUEST)
    out.push(all.slice(i, i + IDS_PER_REQUEST));
  return out;
};

/** Only the error's code and message, never a payload. */
function failed(what: string, res: Res): boolean {
  if (!res.error) return false;
  console.error(`${what} failed`, res.error.code, res.error.message);
  return true;
}

/** The stored kind; a value the gallery does not know is shown as "other". */
export function kindOf(r: Row): Kind {
  const k = r.kind;
  return typeof k === "string" && KINDS.includes(k as Kind)
    ? (k as Kind)
    : "other";
}

type NoteInfo = { title: string; access?: Audience };
export function checkedAudience(value: unknown): Audience | undefined {
  if (!value || typeof value !== "object") return undefined;
  const a = value as Audience;
  if (
    !Array.isArray(a.readers) ||
    !a.readers.every(
      (r) =>
        r &&
        typeof r.id === "string" &&
        typeof r.name === "string" &&
        typeof r.linked === "boolean",
    ) ||
    (a.rule !== null && typeof a.rule !== "string") ||
    typeof a.held !== "boolean" ||
    !["group", "members", "private"].includes(a.scope) ||
    !validStamp(a.stamp)
  )
    return undefined;
  return a;
}
export const validStamp = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{32}$/.test(v);

/** What a page of rows is read against: whose they are and what could be looked up for them. */
export type Context = {
  /** The caller's own member ids. */
  mine: ReadonlySet<string>;
  /** Member id to display name. */
  names: ReadonlyMap<string, string>;
  /** The attached notes the caller may read, by id. */
  notes: ReadonlyMap<string, NoteInfo>;
  /** Storage path to signed thumbnail link. */
  thumbs: ReadonlyMap<string, string>;
  /** File id to the notes referencing it that the caller may read. */
  refs?: ReadonlyMap<string, NoteRef[]>;
  /** File id to the caller's folders holding it. */
  folders?: ReadonlyMap<string, string[]>;
};

/** What the import's preview copy is, read from its key's ending; the key itself stays here. */
export function previewOf(r: Row): "pdf" | "html" | null {
  const p = text(r.preview_path);
  return p.endsWith(".pdf") ? "pdf" : p.endsWith(".html") ? "html" : null;
}

/** The folder part of an imported file's vault path ("" at the vault's top); null otherwise. */
export function vaultDirOf(r: Row): string | null {
  const p = r.source_path;
  if (typeof p !== "string" || p === "") return null;
  const cut = p.lastIndexOf("/");
  return cut === -1 ? "" : p.slice(0, cut);
}

/**
 * The object a card's thumbnail is drawn from: an image up to 2 MB or a PDF up to 5 MB is its
 * own; an Office file with a PDF copy shows the copy's first page. Null for anything else.
 */
export function thumbPath(r: Row): string | null {
  const kind = kindOf(r);
  if (OFFICE.has(kind) && previewOf(r) === "pdf")
    return text(r.preview_path) || null;
  const size = r.size_bytes;
  if (typeof size !== "number" || size < 0) return null;
  const own =
    (kind === "image" && size <= THUMB_MAX) ||
    (kind === "pdf" && size <= PDF_THUMB_MAX);
  return own ? text(r.storage_path) || null : null;
}

/** True when the row has a card thumbnail. */
export const hasThumb = (r: Row): boolean => thumbPath(r) !== null;

const MB = 1024 * 1024;
const SOURCE_TEXT =
  /\.(?:txt|md|markdown|html?|jsonl?|tsv|xml|log|ya?ml|jsx?|tsx?|css|sql|py|sh|ini|toml|rtf)$/i;

/** One signed source per file. Media players/readers request only the ranges they need. */
function samplePath(r: Row): string | null {
  if (thumbPath(r)) return null;
  const kind = kindOf(r);
  const path = text(r.storage_path) || null;
  const size = r.size_bytes;
  if (typeof size !== "number" || !Number.isFinite(size) || size < 0)
    return null;
  if (kind === "audio" || kind === "video") return path;
  if (kind === "image" && size <= 10 * MB) return path;
  if (kind === "pdf" && size <= 12 * MB) return path;
  if (
    (OFFICE.has(kind) || /\.(zip|odt|ods|odp|rtf)$/i.test(text(r.name))) &&
    size <= 8 * MB
  )
    return path;
  if (
    size <= 2 * MB &&
    (kind === "text" ||
      kind === "csv" ||
      kind === "web" ||
      (kind === "other" && SOURCE_TEXT.test(text(r.name))))
  )
    return path;
  return null;
}

/** The default files query embeds one status. The search RPC projects it directly. */
function textStatus(r: Row): GalleryFile["textStatus"] {
  const status = r.text_status ?? (r.gallery_text as Row | null)?.status;
  return status === "ready" || status === "partial" || status === "unavailable"
    ? status
    : null;
}

/** A file row as the gallery shows it. */
export function toFile(r: Row, ctx: Context): GalleryFile {
  const id = text(r.id);
  const owner = text(r.member_id);
  const mine = ctx.mine.has(owner);
  const noteId = text(r.note_id);
  const found = noteId ? ctx.notes.get(noteId) : undefined;
  const note = found
    ? {
        id: noteId,
        title: found.title,
        ...(mine && found.access ? { access: found.access } : {}),
      }
    : null;
  const size = r.size_bytes;
  const sample = samplePath(r);
  const sampleUrl = sample && ctx.thumbs.get(sample);
  return {
    id,
    ...(sampleUrl && { sampleUrl }),
    ...(mine && { indexVersion: text(r.index_version) || id }),
    ...(typeof r.excerpt === "string" && { excerpt: r.excerpt }),
    textStatus: textStatus(r),
    name: text(r.name),
    kind: kindOf(r),
    size:
      typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 0,
    created_at: text(r.created_at),
    owner: ctx.names.get(owner) ?? "",
    owner_id: owner,
    mine,
    note,
    sharing: !mine
      ? "shared-with-me"
      : noteId && !note
        ? "unknown"
        : homeSharing(note),
    thumb: ((path) => (path && ctx.thumbs.get(path)) || null)(thumbPath(r)),
    session_id: text(r.session_id) || null,
    // Only the caller's own files say so; a colleague's are sent as plain files.
    fromVault: mine && typeof r.vault_path === "string",
    refs: ctx.refs?.get(id) ?? [],
    folders: ctx.folders?.get(id) ?? [],
    date: text(r.dated_at) || text(r.created_at),
    vaultDir: vaultDirOf(r),
    preview: previewOf(r),
  };
}

/** The notes of these ids the caller may read; null when a query failed. */
export async function notesFor(
  db: Db,
  ids: string[],
): Promise<Map<string, NoteInfo> | null> {
  const notes = new Map<string, NoteInfo>();
  const distinct = [...new Set(ids.filter(Boolean))];
  if (distinct.length === 0) return notes;
  // In parallel requests of IDS_PER_REQUEST: 200 ids in one request line come within a few
  // hundred bytes of the 8 KB a gateway may refuse.
  const answers = await Promise.all(
    chunks(distinct).map(
      (chunk) =>
        db
          .from("notes")
          .select(NOTE_COLUMNS)
          .in("id", chunk) as unknown as Promise<Res>,
    ),
  );
  for (const res of answers) {
    if (failed("notes query", res)) return null;
    for (const n of rows(res))
      notes.set(text(n.id), {
        title: text(n.title),
        access: checkedAudience(n.access),
      });
  }
  return notes;
}

/**
 * The notes referencing each file that the caller may read. A note the caller may not read comes
 * back as no note and is left out. A failure costs the references, not the page.
 */
async function refsFor(
  db: Db,
  fileIds: string[],
): Promise<Map<string, NoteRef[]>> {
  const refs = new Map<string, NoteRef[]>();
  if (fileIds.length === 0) return refs;
  const answers = await Promise.all(
    chunks(fileIds).map(
      (chunk) =>
        db
          .from("file_references")
          .select("file_id, notes(id,title)")
          .in("file_id", chunk) as unknown as Promise<Res>,
    ),
  );
  for (const res of answers) {
    if (failed("references query", res)) return new Map();
    for (const r of rows(res)) {
      const n = r.notes;
      if (typeof n !== "object" || n === null || Array.isArray(n)) continue;
      const note = n as Row;
      const id = text(note.id);
      if (!id) continue;
      const fileId = text(r.file_id);
      const list = refs.get(fileId) ?? [];
      list.push({ id, title: text(note.title) });
      refs.set(fileId, list);
    }
  }
  for (const list of refs.values())
    list.sort((a, b) => a.title.localeCompare(b.title));
  return refs;
}

/** The sessions of these ids the caller may read; a failure costs the sessions, not the page. */
async function sessionsFor(db: Db, ids: string[]): Promise<Row[]> {
  if (ids.length === 0) return [];
  const answers = await Promise.all(
    chunks(ids).map(
      (chunk) =>
        db
          .from("sessions")
          .select(SESSION_COLUMNS)
          .in("id", chunk) as unknown as Promise<Res>,
    ),
  );
  const out: Row[] = [];
  for (const res of answers) {
    if (failed("sessions query", res)) return [];
    out.push(...rows(res));
  }
  return out;
}

function toSession(
  r: Row,
  mine: ReadonlySet<string>,
  notes: ReadonlyMap<string, NoteInfo>,
): GallerySession {
  const noteId = text(r.note_id);
  const note = noteId ? notes.get(noteId) : undefined;
  return {
    id: text(r.id),
    title: text(r.title) || OPEN_SESSION,
    agent: text(r.agent_name),
    started_at: text(r.started_at),
    ended_at: text(r.ended_at) || null,
    note: note ? { id: noteId, title: note.title } : null,
    mine: mine.has(text(r.member_id)),
  };
}

/** One storage call signing every thumbnail or sample. A failure leaves the page usable. */
export async function thumbsFor(
  db: Db,
  files: Row[],
): Promise<Map<string, string>> {
  const thumbs = new Map<string, string>();
  const paths = [
    ...new Set(
      files
        .map((r) => thumbPath(r) ?? samplePath(r))
        .filter((p): p is string => !!p),
    ),
  ];
  if (paths.length === 0) return thumbs;
  try {
    const { data, error } = await db.storage
      .from(BUCKET)
      .createSignedUrls(paths, LINK_SECONDS);
    if (error) {
      console.error(
        "thumbnail signing failed",
        (error as { statusCode?: unknown }).statusCode,
        error.message,
      );
      return thumbs;
    }
    for (const s of data ?? [])
      if (!s.error && s.path && s.signedUrl) thumbs.set(s.path, s.signedUrl);
  } catch (e) {
    console.error("thumbnail signing failed", e instanceof Error ? e.name : "");
  }
  return thumbs;
}

/** Keep the simple date-ordered read for browsing. Combined queries are a
 * single typed RPC so text, metadata, scope and sorting apply before LIMIT. */
function queryFiles(
  db: PageDb,
  hiveId: string,
  filter: ServerFilter,
  cursor: Cursor | null,
): Promise<Res> {
  if (
    filter.q ||
    filter.extensions?.length ||
    (filter.scope && filter.scope !== "all") ||
    (filter.sort && filter.sort !== "latest")
  ) {
    return db.rpc("gallery_search", {
      p_hive: hiveId,
      p_filter: filter,
      p_after: cursor,
    }) as unknown as Promise<Res>;
  }

  // The agent and folder filters are embedded inner joins on the same one read: a file whose
  // session the caller may read with that agent name, or that the caller's own folder holds
  // (row-level security decides both). Neither bounds how many files match; the page is 200.
  let columns = FILE_COLUMNS;
  if (filter.agent) columns += ",sessions!inner(agent_name)";
  if (filter.folder) columns += ",gallery_folder_files!inner(folder_id)";
  let index = db.from("files").select(columns).eq("hive_id", hiveId);
  if (filter.kinds.length) index = index.in("kind", filter.kinds);
  if (filter.session) index = index.eq("session_id", filter.session);
  if (filter.owner) index = index.eq("member_id", filter.owner);
  if (filter.agent) index = index.eq("sessions.agent_name", filter.agent);
  if (filter.folder)
    index = index.eq("gallery_folder_files.folder_id", filter.folder);
  // A vault folder: the files at or below it, by their vault path's prefix
  // (files_source_path_idx on hive_id, source_path text_pattern_ops).
  if (filter.vault) index = index.like("source_path", likePrefix(filter.vault));
  if (filter.from) index = index.gte("dated_at", filter.from);
  if (filter.to) index = index.lt("dated_at", filter.to);
  // Keyset: strictly after the last file shown, in the same (dated_at, id) order.
  if (cursor)
    index = index.or(
      `dated_at.lt.${cursor.at},and(dated_at.eq.${cursor.at},id.lt.${cursor.id})`,
    );
  return index
    .order("dated_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE + 1) as unknown as Promise<Res>;
}

/** Owner-requested indexing walks only missing entries, regardless of the displayed filters.
 * Use a UUID keyset, so saving text between requests cannot skip the next file. */
export async function loadIndexPage(
  db: Db,
  hiveId: string,
  memberId: string,
  after: string | null,
) {
  let query = db
    .from("files")
    .select(FILE_COLUMNS)
    .eq("hive_id", hiveId)
    .eq("member_id", memberId)
    .is("gallery_text", null);
  if (after) query = query.gt("id", after);
  const result = await query
    .order("id", { ascending: true })
    .limit(INDEX_PAGE + 1);
  if (result.error || !result.data) return null;
  const all = rows(result);
  const shown = all.slice(0, INDEX_PAGE);
  const thumbs = await thumbsFor(db, shown);
  const context: Context = {
    mine: new Set([memberId]),
    names: new Map(),
    notes: new Map(),
    thumbs,
  };
  return {
    files: shown.map((row) => toFile(row, context)),
    next: all.length > INDEX_PAGE ? text(shown[INDEX_PAGE - 1]!.id) : null,
  };
}

/** Both lists are optional context; a failed lookup still leaves the files usable. */
function facetsFor(result: Res): Pick<GalleryData, "extensions" | "agents"> {
  if (result.error || !result.data || typeof result.data !== "object")
    return {};
  const { extensions, agents } = result.data as Row;
  const strings = (values: unknown): values is string[] =>
    Array.isArray(values) && values.every((v) => typeof v === "string");
  return {
    ...(strings(extensions) && { extensions }),
    ...(strings(agents) && { agents }),
  };
}

/**
 * A page of the caller's own hive, newest first, in at most four bounded waves:
 * 1. the hive (the person's own membership);
 * 2. in parallel: its members, the caller's user, up to 201 files (the 201st only says that more
 *    exist), the caller's folder memberships and, for the first page, the caller's folders and
 *    the vault's folder counts (at most 1,000) and extension/agent filters (200 each);
 * 3. in parallel over the 200 shown files: their home notes, references, sessions and one
 *    thumbnail and sample signing call;
 * 4. the titles of the sessions' notes not already read, when there are any.
 */
async function page(
  db: PageDb,
  filter: ServerFilter,
  cursor: Cursor | null,
  first: boolean,
): Promise<GalleryLoad> {
  const hive = await ownHive(db);
  if (hive === "error") return { state: "error" };
  if (hive === null) return { state: "no-hive" };
  const hiveId = hive.id;

  const filesRead = queryFiles(db, hiveId, filter, cursor);
  const none: Promise<Res> = Promise.resolve({ data: [], error: null });
  const [members, user, files, folders, memberships, vault, facets] =
    await Promise.all([
      db
        .from("members")
        .select("id, display_name, user_id")
        .eq("hive_id", hiveId) as unknown as Promise<Res>,
      sessionUserId(db),
      filesRead,
      first
        ? (db
            .from("gallery_folders")
            .select("id,name,parent_id")
            .eq("member_id", hive.memberId)
            .order("created_at", { ascending: true })
            .limit(FOLDERS) as unknown as Promise<Res>)
        : none,
      // Owner only: these are the caller's own memberships. A file goes only into a folder of
      // its own hive, so one of another hive names no file here.
      db
        .from("gallery_folder_files")
        .select("folder_id,file_id")
        .order("added_at", { ascending: false })
        .limit(MEMBERSHIPS) as unknown as Promise<Res>,
      first
        ? (db.rpc(VAULT_FOLDERS, { p_hive: hiveId }) as unknown as Promise<Res>)
        : none,
      first
        ? (db.rpc("gallery_facets", {
            p_hive: hiveId,
          }) as unknown as Promise<Res>)
        : none,
    ]);
  if (failed("members query", members)) return { state: "error" };
  if (failed("files query", files)) return { state: "error" };
  if (failed("folders query", folders)) return { state: "error" };
  if (failed("folder memberships query", memberships))
    return { state: "error" };

  // A failure costs the Vault tree, not the page. As many rows as the database gives means the
  // tree may be missing folders (counted before any row is dropped here).
  const vaultFailed = failed("vault folders query", vault);
  const vaultRows = vaultFailed ? [] : rows(vault);
  const vaultCapped = vaultRows.length >= VAULT_FOLDERS_MAX;
  const vaultFolders = vaultRows
    .map((r) => ({ folder: text(r.folder), n: Number(r.n) || 0 }))
    .filter((r) => r.folder !== "");

  const userId = user;
  if (!userId) return { state: "error" };
  const memberRows = rows(members);
  const mine = new Set(
    memberRows.filter((m) => m.user_id === userId).map((m) => text(m.id)),
  );
  if (mine.size === 0) return { state: "error" };
  const names = memberLabels(
    memberRows.map((m) => ({
      id: text(m.id),
      display_name: text(m.display_name),
    })),
  );

  const inFolders = new Map<string, string[]>();
  const pairs: { folder_id: string; file_id: string }[] = [];
  for (const m of rows(memberships)) {
    const fileId = text(m.file_id);
    const folderId = text(m.folder_id);
    if (!fileId || !folderId) continue;
    pairs.push({ folder_id: folderId, file_id: fileId });
    (inFolders.get(fileId) ?? inFolders.set(fileId, []).get(fileId)!).push(
      folderId,
    );
  }

  const all = rows(files);
  const shown = all.slice(0, PAGE);
  // A folder-filtered file is in that folder even when its membership is older than the
  // MEMBERSHIPS read.
  for (const f of shown) {
    const embedded = f.gallery_folder_files;
    if (!Array.isArray(embedded) && !filter.folder) continue;
    const fileId = text(f.id);
    const list = inFolders.get(fileId) ?? [];
    if (filter.folder && !list.includes(filter.folder))
      list.push(filter.folder);
    for (const m of Array.isArray(embedded) ? (embedded as Row[]) : []) {
      const folderId = text(m.folder_id);
      if (folderId && !list.includes(folderId)) list.push(folderId);
    }
    if (list.length) inFolders.set(fileId, list);
  }
  const sessionIds = [
    ...new Set(shown.map((f) => text(f.session_id)).filter(Boolean)),
  ];
  const [notes, refs, sessionRows, thumbs] = await Promise.all([
    notesFor(
      db,
      shown.map((f) => text(f.note_id)),
    ),
    refsFor(
      db,
      shown.map((f) => text(f.id)),
    ),
    sessionsFor(db, sessionIds),
    thumbsFor(db, shown),
  ]);
  if (!notes) return { state: "error" };

  // The sessions' notes not read with the files'. A failure here costs those notes' titles.
  const missing = sessionRows
    .map((s) => text(s.note_id))
    .filter((id) => id && !notes.has(id));
  if (missing.length) {
    const more = await notesFor(db, missing);
    for (const [id, n] of more ?? []) notes.set(id, n);
  }

  const last = shown[shown.length - 1];
  return {
    state: "ok",
    data: {
      hiveId,
      files: shown.map((r) =>
        toFile(r, { mine, names, notes, thumbs, refs, folders: inFolders }),
      ),
      sessions: sessionRows.map((s) => toSession(s, mine, notes)),
      folders: rows(folders).map((f): GalleryFolder => ({
        id: text(f.id),
        name: text(f.name),
        parent_id: text(f.parent_id) || null,
      })),
      members: memberRows.map((m) => ({
        id: text(m.id),
        name: names.get(text(m.id))!,
      })),
      memberships: first ? pairs : [],
      vaultFolders,
      vaultCapped,
      ...facetsFor(facets),
      next:
        all.length > PAGE && last
          ? {
              at: text(last.dated_at) || text(last.created_at),
              id: text(last.id),
              ...(typeof last.sort_key === "string" && { key: last.sort_key }),
            }
          : null,
    },
  };
}

/** Everything `/gallery` shows first: the newest 200 files the caller may read, and their context. */
export function loadGallery(db: PageDb): Promise<GalleryLoad> {
  return page(db, NO_FILTER, null, true);
}

/**
 * Up to 200 files matching `filter`, after `cursor` when given; both have already passed
 * through their `clean*` check. It is its own request, so the hive, its members and the user
 * are read again. Null on any failure.
 */
export async function loadPage(
  db: PageDb,
  filter: ServerFilter,
  cursor: Cursor | null,
): Promise<GalleryPage | null> {
  const out = await page(db, filter, cursor, false);
  if (out.state !== "ok") return null;
  const { files, sessions, next } = out.data;
  return { files, sessions, next };
}
