import { memberLabels } from "../lib/member-labels";
// Gallery text and file dates. Session times retain the UTC convention used in the vault.
import { shortDate } from "../vault/format";
import { dateOf } from "./filters";
import { kindLabel } from "./kind";
import type {
  Audience,
  GalleryFile,
  GalleryFolder,
  GallerySession,
} from "./types";

const UNITS = ["KB", "MB", "GB", "TB"];

/** "512 B", "340 KB", "1.2 MB"; "" when the size is unknown (0) or not a size. */
export function sizeText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  let value = bytes;
  let unit = -1;
  let text = "";
  do {
    value /= 1024;
    unit += 1;
    // Whole kilobytes; one decimal from megabytes up, without a trailing ".0".
    text = unit === 0 ? String(Math.round(value)) : String(+value.toFixed(1));
  } while (Number(text) >= 1024 && unit < UNITS.length - 1);
  return `${text} ${UNITS[unit]}`;
}

export const HOME_FROM_VAULT = "Home note set by your vault";
export const VAULT_GROUP = "From your vault";
export const VAULT_HEAD = "Vault";
/** Under the Vault tree when the database answered as many folders as it gives. */
export const VAULT_FOLDERS_CAPPED = "More folders not shown";

/** The viewer's web page frame: the button that fills the screen with it. */
export const FULL_SCREEN = "Full screen";
/** The viewer, for a page or a PDF copy past what it draws. */
export const TOO_BIG = "Too big to preview. Download to open it.";

/** "1 file", "3 files". */
export const filesText = (n: number): string =>
  `${n} ${n === 1 ? "file" : "files"}`;

/** The name of a section's list of files. */
export const filesLabel = (title: string): string => `Files from ${title}`;

/** The heading of a section of the grid by vault folder. */
export function sectionTitle(folder: string | null): string {
  if (folder === null) return "Not from the vault";
  return folder === "" ? "Top of the vault" : folder;
}

export function audienceText(a?: Audience) {
  if (!a) return "Access unavailable";
  if (a.held) return "Only you while on hold";
  if (a.scope === "group") return "Everyone in this hive";
  if (!a.readers.length) return "Only you";
  const labels = memberLabels(
    a.readers.map((r) => ({ id: r.id, display_name: r.name })),
    true,
  );
  return (
    "You and " +
    a.readers
      .map((r) => labels.get(r.id)! + (r.linked ? " (linked)" : ""))
      .join(", ")
  );
}

export function homeSharing(note: GalleryFile["note"]): GalleryFile["sharing"] {
  if (!note) return "private";
  if (!note.access) return "unknown";
  return note.access.scope === "group" || note.access.readers.length > 0
    ? "through-note"
    : "private";
}

/** One line on who can read the file. */
export function sharingText(f: GalleryFile): string {
  switch (f.sharing) {
    case "unknown":
      return "Access unavailable";
    case "private":
      return "Private";
    case "through-note":
      if (f.note?.access)
        return audienceText(f.note.access) + " · " + f.note.title;
      return f.note
        ? `Shared through ${f.note.title}`
        : "Shared through a note";
    case "shared-with-me":
      return `Shared with you by ${f.owner}`;
  }
}

/** Keep server markup deterministic. After hydration, labels and filter boundaries
 * both use the local calendar, including the offset on the day of the file. */
export function fileDate(f: GalleryFile, now: number, local = true) {
  const stamp = dateOf(f);
  if (!local) return shortDate(stamp, now);
  const day = new Date(stamp);
  if (!Number.isFinite(day.getTime())) return "";
  const here = (d: Date) => d.getTime() - d.getTimezoneOffset() * 60000;
  return shortDate(new Date(here(day)).toISOString(), here(new Date(now)));
}

/** "PDF · 1.2 MB · 3 Nov": type, size and the file's own date (a vault file's date on disk),
 * leaving out a part that is unknown. */
export function metaLine(f: GalleryFile, now: number): string {
  return [kindLabel(f.kind, f.name), sizeText(f.size), fileDate(f, now)]
    .filter((part) => part !== "")
    .join(" · ");
}

/** The panel's sentence on who can read a file. */
export function whoCanRead(f: GalleryFile): string {
  if (!f.mine) return `Shared with you by ${f.owner}.`;
  if (f.sharing === "unknown")
    return "Access unavailable. Refresh before changing this file.";
  if (f.note?.access) return audienceText(f.note.access) + ".";
  if (!f.note) return "Only you. It has no home note.";
  return f.sharing === "through-note"
    ? `Whoever can read “${f.note.title}”.`
    : `Only you, for now: it follows “${f.note.title}”, which is private.`;
}

const hhmm = (d: Date) => d.toISOString().slice(11, 16);

/** A session's time span: "22 Nov, 09:00–10:20", across days with both dates, or
 * "22 Nov, from 09:00" while it is open. UTC, like every date on the screen. */
export function spanText(s: GallerySession, now: number): string {
  const start = new Date(s.started_at);
  if (Number.isNaN(start.getTime())) return "";
  const day = shortDate(s.started_at, now);
  const end = s.ended_at ? new Date(s.ended_at) : null;
  if (!end || Number.isNaN(end.getTime())) return `${day}, from ${hhmm(start)}`;
  if (s.started_at.slice(0, 10) === end.toISOString().slice(0, 10))
    return `${day}, ${hhmm(start)}–${hhmm(end)}`;
  return `${day} ${hhmm(start)} – ${shortDate(end.toISOString(), now)} ${hhmm(end)}`;
}

/** The title an upload batch carries until the server names it: "Upload · 2026-11-22". */
export function uploadTitle(iso: string): string {
  return `Upload · ${iso.slice(0, 10)}`;
}

/** "Harbour / Proposals" for a sub-folder, "Harbour" for a top-level one. */
export function folderPath(id: string, folders: GalleryFolder[]): string {
  const folder = folders.find((f) => f.id === id);
  if (!folder) return "";
  const parent = folder.parent_id
    ? folders.find((f) => f.id === folder.parent_id)
    : undefined;
  return parent ? `${parent.name} / ${folder.name}` : folder.name;
}
