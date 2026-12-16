// The gallery's filter model. Pure: chips, scope, folder and view are client state backed by the
// URL. A complete set of metadata can answer all but content searches. The folder is one of
// the person's own folders (its id) or a folder of the vault (`vault:<path>`).
import {
  canPreviewSource,
  extension,
  KINDS,
  OFFICE,
  PDF_VIEW_MAX,
} from "./kind";
import { indexLimit, textFormat } from "./preview/extract";
import type {
  DatePreset,
  Filters,
  GalleryFile,
  GalleryFolder,
  GallerySession,
  Kind,
  Scope,
  ServerFilter,
  View,
} from "./types";

const VIEWS: View[] = ["session", "grid", "focus", "list"];
const SCOPES: Scope[] = ["all", "mine", "shared"];
const DATES: DatePreset[] = ["any", "today", "week", "month", "range"];
// Ids are uuids in the database; the filter model only needs a safe token (tests use short ids).
const ID = /^[0-9A-Za-z_-]{1,64}$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** The date a file is shown and sorted by: its own (a vault file's date on disk), else when it
 * was saved. */
export const dateOf = (f: GalleryFile): string => f.date ?? f.created_at;

export const DEFAULT_FILTERS: Filters = {
  view: "grid",
  scope: "all",
  folder: null,
  kinds: [],
  date: "any",
  from: null,
  to: null,
  session: null,
  agent: null,
  owner: null,
  q: "",
};

const pick = <T extends string>(
  v: string | null,
  all: readonly T[],
  d: T,
): T => (v !== null && (all as readonly string[]).includes(v) ? (v as T) : d);
const id = (v: string | null) => (v && ID.test(v) ? v : null);

/** A real calendar day as YYYY-MM-DD (rejects 2026-13-45 and 2026-02-31). */
function realDay(v: string): boolean {
  if (!YMD.test(v) || !Number.isFinite(Date.parse(v))) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

/** A vault folder in the gallery's folder filter: `vault:outputs/decks`. */
export const VAULT_PREFIX = "vault:";
const VAULT_MAX = 1024;

/** A vault folder as the address and the server take it: relative, no "." or ".." part, no
 * empty part, no "*" (PostgREST's wildcard), backslash or control character, at most 1,024
 * characters. */
export function cleanVaultFolder(v: unknown): string | null {
  if (typeof v !== "string" || v.length === 0 || v.length > VAULT_MAX)
    return null;
  if (/[*\\\u0000-\u001f]/.test(v)) return null;
  if (v.split("/").some((s) => s === "" || s === "." || s === ".."))
    return null;
  return v;
}

/** The vault folder a folder filter names, or null for one of the person's own folders. */
export function vaultOf(folder: string | null): string | null {
  return folder !== null && folder.startsWith(VAULT_PREFIX)
    ? cleanVaultFolder(folder.slice(VAULT_PREFIX.length))
    : null;
}

/** The file came from that vault folder or one below it. */
export function inVault(f: GalleryFile, folder: string): boolean {
  const d = f.vaultDir;
  return d != null && (d === folder || d.startsWith(`${folder}/`));
}

/** The folder filter as the address carries it: a gallery folder's id or `vault:<path>`. */
const folderParam = (v: string | null): string | null => {
  const vault = vaultOf(v);
  return vault !== null ? `${VAULT_PREFIX}${vault}` : id(v);
};

/** The filters an address names; `defaultView` is the page's own first view. */
export function fromQuery(
  p: URLSearchParams,
  defaultView: View = "grid",
): Filters {
  const kinds = (p.get("kinds") ?? "")
    .split(",")
    .filter((k): k is Kind => (KINDS as string[]).includes(k));
  const extensions = [
    ...new Set(
      (p.get("ext") ?? "")
        .toLowerCase()
        .split(",")
        .filter((x) => /^[a-z0-9]{1,16}$/.test(x)),
    ),
  ].slice(0, 64);
  const searchIn = pick(
    p.get("in"),
    ["all", "name", "content"] as const,
    "all",
  );
  const sort = pick(
    p.get("sort"),
    ["latest", "oldest", "name", "folder"] as const,
    "latest",
  );
  let date = pick(p.get("date"), DATES, "any");
  const from = p.get("from"),
    to = p.get("to");
  const range =
    date === "range" &&
    from &&
    to &&
    realDay(from) &&
    realDay(to) &&
    from <= to;
  if (date === "range" && !range) date = "any";
  return {
    ...(extensions.length ? { extensions } : {}),
    ...(searchIn !== "all" ? { searchIn } : {}),
    ...(sort !== "latest" ? { sort } : {}),
    view: pick(p.get("view"), VIEWS, defaultView),
    scope: pick(p.get("scope"), SCOPES, "all"),
    folder: folderParam(p.get("folder")),
    kinds: [...new Set(kinds)],
    date,
    from: range ? from : null,
    to: range ? to : null,
    session: id(p.get("session")),
    agent: (p.get("agent") ?? "").slice(0, 80) || null,
    owner: id(p.get("owner")),
    q: (p.get("q") ?? "").slice(0, 200),
  };
}

/** The address of these filters; the page's own first view is left out. */
export function toQuery(f: Filters, defaultView: View = "grid"): string {
  const p = new URLSearchParams();
  if (f.view !== defaultView) p.set("view", f.view);
  if (f.scope !== "all") p.set("scope", f.scope);
  if (f.folder) p.set("folder", f.folder);
  if (f.kinds.length) p.set("kinds", f.kinds.join(","));
  if (f.date !== "any") p.set("date", f.date);
  if (f.date === "range" && f.from && f.to) {
    p.set("from", f.from);
    p.set("to", f.to);
  }
  if (f.session) p.set("session", f.session);
  if (f.agent) p.set("agent", f.agent);
  if (f.owner) p.set("owner", f.owner);
  if (f.q) p.set("q", f.q);
  if (f.extensions?.length) p.set("ext", f.extensions.join(","));
  if (f.searchIn && f.searchIn !== "all") p.set("in", f.searchIn);
  if (f.sort && f.sort !== "latest") p.set("sort", f.sort);
  return p.toString();
}

// Calendar boundaries can be 23 or 25 hours apart.
function midnight(t: number, offset = 0) {
  const day = new Date(t);
  day.setDate(day.getDate() + offset);
  return day.setHours(0, 0, 0, 0);
}

export function dateBounds(
  f: Filters,
  now: number,
): { from: number; to: number } | null {
  const end = midnight(now, 1);
  switch (f.date) {
    case "today":
      return { from: midnight(now), to: end };
    case "week":
      return { from: midnight(now, -6), to: end };
    case "month":
      return { from: midnight(now, -29), to: end };
    case "range":
      return f.from && f.to
        ? {
            from: Date.parse(`${f.from}T00:00:00`),
            to: midnight(Date.parse(`${f.to}T00:00:00`), 1),
          }
        : null;
    default:
      return null;
  }
}

export function applyFilters(
  files: GalleryFile[],
  f: Filters,
  sessions: Map<string, GallerySession>,
  folderFiles: (folderId: string) => Set<string>,
  now: number,
): GalleryFile[] {
  const needle = f.q.trim().normalize().toLowerCase();
  const bounds = dateBounds(f, now);
  const vault = vaultOf(f.folder);
  const inFolder = f.folder && vault === null ? folderFiles(f.folder) : null;
  return files.filter((x) => {
    if (f.scope === "mine" && !x.mine) return false;
    if (f.scope === "shared" && x.mine) return false;
    if (inFolder && !inFolder.has(x.id)) return false;
    if (vault !== null && !inVault(x, vault)) return false;
    if (f.extensions?.length && !f.extensions.includes(extension(x.name)))
      return false;
    if (f.kinds.length && !f.kinds.includes(x.kind)) return false;
    if (bounds) {
      const t = Date.parse(dateOf(x));
      if (!(t >= bounds.from && t < bounds.to)) return false;
    }
    if (f.session && x.session_id !== f.session) return false;
    if (
      f.agent &&
      (x.session_id ? sessions.get(x.session_id)?.agent : undefined) !== f.agent
    )
      return false;
    if (f.owner && x.owner_id !== f.owner) return false;
    if (needle) {
      const values =
        f.searchIn === "name"
          ? [x.name]
          : f.searchIn === "content"
            ? [x.excerpt]
            : [
                x.name,
                x.excerpt,
                x.owner,
                x.vaultDir,
                x.session_id && sessions.get(x.session_id)?.agent,
              ];
      return values.some((value) =>
        value?.normalize().toLowerCase().includes(needle),
      );
    }
    return true;
  });
}

const rank = (g: { session: GallerySession | "vault" | null }) =>
  g.session === null ? 2 : g.session === "vault" ? 1 : 0;
const started = (g: { session: GallerySession | "vault" | null }) =>
  typeof g.session === "object" && g.session ? g.session.started_at : "";

export type SessionGroup = {
  session: GallerySession | "vault" | null;
  files: GalleryFile[];
};

/** Newest session first; then files a vault sync keeps and no session saved; then the rest. */
export function groupBySession(
  files: GalleryFile[],
  sessions: Map<string, GallerySession>,
): SessionGroup[] {
  const groups = new Map<string | null, GalleryFile[]>();
  for (const x of files) {
    const key =
      x.session_id && sessions.has(x.session_id)
        ? x.session_id
        : x.mine && x.fromVault
          ? "vault"
          : null;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(x);
  }
  return [...groups.entries()]
    .map(([key, list]): SessionGroup => ({
      session: key === "vault" ? "vault" : key ? sessions.get(key)! : null,
      files: list,
    }))
    .sort((a, b) => rank(a) - rank(b) || started(b).localeCompare(started(a)));
}

export function needsServer(f: Filters, complete: boolean): boolean {
  if (f.q.trim() && f.searchIn !== "name") return true;
  if (complete) return false;
  return (
    !!f.q.trim() ||
    f.scope !== "all" ||
    !!f.extensions?.length ||
    (!!f.sort && f.sort !== "latest") ||
    f.kinds.length > 0 ||
    f.date !== "any" ||
    !!f.session ||
    !!f.agent ||
    !!f.owner ||
    !!f.folder
  );
}

/** Every filter `needsServer` counts, as the server applies it. */
export function toServerFilter(f: Filters, now: number): ServerFilter {
  const b = dateBounds(f, now);
  const vault = vaultOf(f.folder);
  return {
    ...(f.scope !== "all" ? { scope: f.scope } : {}),
    ...(f.q.trim()
      ? {
          q: f.q.trim().normalize(),
          ...(f.searchIn && f.searchIn !== "all"
            ? { searchIn: f.searchIn }
            : {}),
        }
      : {}),
    ...(f.extensions?.length ? { extensions: f.extensions } : {}),
    ...(f.sort && f.sort !== "latest" ? { sort: f.sort } : {}),
    kinds: f.kinds,
    session: f.session,
    owner: f.owner,
    agent: f.agent,
    folder: vault === null ? f.folder : null,
    vault,
    from: b ? new Date(b.from).toISOString() : null,
    to: b ? new Date(b.to).toISOString() : null,
  };
}

export function folderTree(folders: GalleryFolder[]) {
  const byName = (a: GalleryFolder, b: GalleryFolder) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  return folders
    .filter((x) => x.parent_id === null)
    .sort(byName)
    .map((folder) => ({
      folder,
      children: folders.filter((c) => c.parent_id === folder.id).sort(byName),
    }));
}

export function scopeCounts(files: GalleryFile[]): Record<Scope, number> {
  const mine = files.filter((x) => x.mine).length;
  return { all: files.length, mine, shared: files.length - mine };
}

/** Whether opening this file should request a fresh link. Other files still have
 * an in-app summary and can be downloaded. */
export function viewable(f: GalleryFile): boolean {
  switch (f.kind) {
    case "image":
    case "text":
    case "csv":
    case "web": // a page over 60 MB opens to "Too big to preview" and Download
    case "video":
    case "audio":
      return true;
    case "pdf":
      return f.size <= PDF_VIEW_MAX;
    default:
      return (
        (OFFICE.has(f.kind) && f.preview === "pdf") ||
        (canPreviewSource(f) &&
          (textFormat(f) !== null || f.size <= indexLimit(f)))
      );
  }
}

export type FolderSection = { folder: string | null; files: GalleryFile[] };
const topRank = (t: string | null) =>
  t === "outputs" ? 0 : t === "sources" ? 1 : t === null ? 4 : t === "" ? 3 : 2;

/**
 * The grid by vault folder: the deliverables in outputs first, then sources, then the other
 * top folders by name, then files at the vault's top (""), then files from no vault (null).
 * Files keep the order they come in.
 */
export function byVaultFolder(files: GalleryFile[]): FolderSection[] {
  const groups = new Map<string | null, GalleryFile[]>();
  for (const x of files) {
    const top = x.vaultDir == null ? null : x.vaultDir.split("/")[0]!;
    (groups.get(top) ?? groups.set(top, []).get(top)!).push(x);
  }
  return [...groups]
    .map(([folder, list]) => ({ folder, files: list }))
    .sort(
      (a, b) =>
        topRank(a.folder) - topRank(b.folder) ||
        (a.folder ?? "").localeCompare(b.folder ?? "", undefined, {
          sensitivity: "base",
        }),
    );
}

export function sortFiles(
  files: GalleryFile[],
  sort: Filters["sort"],
  folders: GalleryFolder[] = [],
) {
  const names = new Map(folders.map((f) => [f.id, f.name]));
  function key(f: GalleryFile) {
    return (
      sort === "folder"
        ? (f.folders
            .flatMap((id) => names.get(id)?.toLowerCase() ?? [])
            .sort()[0] ??
          f.vaultDir ??
          "")
        : f.name
    ).toLowerCase();
  }
  return [...files].sort((a, b) => {
    if (sort === "name" || sort === "folder")
      return key(a).localeCompare(key(b)) || a.id.localeCompare(b.id);
    const byDate =
      Date.parse(dateOf(a)) - Date.parse(dateOf(b)) || a.id.localeCompare(b.id);
    return sort === "oldest" ? byDate : -byDate;
  });
}
