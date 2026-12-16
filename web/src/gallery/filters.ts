// The gallery's filter model. Pure: chips, scope, folder and view are client state backed by the
// URL, and over the loaded files they make no request. `needsServer` says when the loaded set
// cannot answer (more exist and a server-side filter is on). The folder filter is either one of
// the person's own folders (its id) or a folder of the vault (`vault:<path>`).
import { KINDS, OFFICE, PDF_VIEW_MAX } from "./kind";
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

const VIEWS: View[] = ["session", "grid"];
const SCOPES: Scope[] = ["all", "mine", "shared"];
const DATES: DatePreset[] = ["any", "today", "week", "month", "range"];
const DAY = 86_400_000;
// Ids are uuids in the database; the filter model only needs a safe token (tests use short ids).
const ID = /^[0-9A-Za-z_-]{1,64}$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** The date a file is shown and sorted by: its own (a vault file's date on disk), else when it
 * was saved. */
export const dateOf = (f: GalleryFile): string => f.date ?? f.created_at;

export const DEFAULT_FILTERS: Filters = {
  view: "session",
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
  defaultView: View = "session",
): Filters {
  const kinds = (p.get("kinds") ?? "")
    .split(",")
    .filter((k): k is Kind => (KINDS as string[]).includes(k));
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
    view: pick(p.get("view"), VIEWS, defaultView),
    scope: pick(p.get("scope"), SCOPES, "all"),
    folder: folderParam(p.get("folder")),
    kinds,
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
export function toQuery(f: Filters, defaultView: View = "session"): string {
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
  return p.toString();
}

const startOfDay = (t: number) => Math.floor(t / DAY) * DAY;

export function dateBounds(
  f: Filters,
  now: number,
): { from: number; to: number } | null {
  const end = startOfDay(now) + DAY;
  switch (f.date) {
    case "today":
      return { from: end - DAY, to: end };
    case "week":
      return { from: end - 7 * DAY, to: end };
    case "month":
      return { from: end - 30 * DAY, to: end };
    case "range":
      return f.from && f.to
        ? {
            from: Date.parse(`${f.from}T00:00:00Z`),
            to: Date.parse(`${f.to}T00:00:00Z`) + DAY,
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
    if (needle && !x.name.normalize().toLowerCase().includes(needle))
      return false;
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
  if (complete) return false;
  return (
    f.kinds.length > 0 ||
    f.date !== "any" ||
    !!f.session ||
    !!f.agent ||
    !!f.owner ||
    !!f.folder
  );
}

/** Every filter `needsServer` counts, as the server applies it (scope and name stay here). */
export function toServerFilter(f: Filters, now: number): ServerFilter {
  const b = dateBounds(f, now);
  const vault = vaultOf(f.folder);
  return {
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
      return OFFICE.has(f.kind) && f.preview === "pdf";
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
