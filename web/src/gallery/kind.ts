// What a file is, for showing it. Mirrors public.file_kind after gallery_tidy; both are
// tested against tests/fixtures/kind-cases.json. The loader reads the stored column; this is for
// the fixture and the upload dialog's preview of what a file will be.
import type { Kind } from "./types";

export const THUMB_MAX = 2 * 1024 * 1024;
export const PDF_THUMB_MAX = 5 * 1024 * 1024;
export const PDF_VIEW_MAX = 25 * 1024 * 1024;
export const TEXT_VIEW_MAX = 512 * 1024;

export const KIND_LABEL: Record<Kind, string> = {
  pdf: "PDF",
  image: "Images",
  slides: "Slides",
  sheet: "Sheets",
  doc: "Documents",
  text: "Text",
  csv: "CSV",
  web: "Web",
  video: "Video",
  audio: "Audio",
  other: "Other",
};

export const KINDS = Object.keys(KIND_LABEL) as Kind[];

/** Kinds whose declared type must agree with the extension. */
const CHECKED = new Map<string, [Kind, string[]]>([
  ["png", ["image", ["image/png"]]],
  ["jpg", ["image", ["image/jpeg"]]],
  ["jpeg", ["image", ["image/jpeg"]]],
  ["gif", ["image", ["image/gif"]]],
  ["webp", ["image", ["image/webp"]]],
  ["avif", ["image", ["image/avif"]]],
  ["pdf", ["pdf", ["application/pdf"]]],
  ["md", ["text", ["text/markdown", "text/plain"]]],
  ["txt", ["text", ["text/markdown", "text/plain"]]],
  ["csv", ["csv", ["text/csv", "text/plain"]]],
  // A page only when it was declared one: a browser upload of .html is stored as bytes
  // (mime.ts), so it stays "other" and is only ever downloaded.
  ["html", ["web", ["text/html"]]],
  ["htm", ["web", ["text/html"]]],
]);
/** Kinds the extension alone decides. */
const BY_NAME = new Map<string, Kind>([
  ["pptx", "slides"],
  ["ppt", "slides"],
  ["xlsx", "sheet"],
  ["xls", "sheet"],
  ["docx", "doc"],
  ["doc", "doc"],
  ["rtf", "doc"],
  ["mp4", "video"],
  ["mov", "video"],
  ["webm", "video"],
  ["m4v", "video"],
  ["mp3", "audio"],
  ["m4a", "audio"],
  ["wav", "audio"],
  ["ogg", "audio"],
]);

export function extension(name: string): string {
  const m = /\.([^./]+)$/.exec(name);
  return m ? m[1]!.toLowerCase() : "";
}

export function fileKind(name: string, mime: string | null): Kind {
  const ext = extension(name);
  const checked = CHECKED.get(ext);
  if (checked) {
    const declared = (mime ?? "").split(";")[0]!.trim().toLowerCase();
    return checked[1].includes(declared) ? checked[0] : "other";
  }
  return BY_NAME.get(ext) ?? "other";
}

export function kindLabel(kind: Kind, name: string): string {
  if (kind === "pdf") return "PDF";
  const ext = extension(name);
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext.toUpperCase() : "FILE";
}

/** The largest web page the viewer shows, original or copy. */
export const WEB_VIEW_MAX = 60 * 1024 * 1024;
/** Kinds whose preview is a PDF copy made at import. */
export const OFFICE: ReadonlySet<Kind> = new Set<Kind>([
  "slides",
  "doc",
  "sheet",
]);

/** Static previews use a download link and inert text. Keep this allowlist paired with
 * indexLimit. In particular a mismatched HTML, SVG, PDF or image gets no new viewer. */
export function canPreviewSource({ kind, name }: { kind: Kind; name: string }) {
  switch (kind) {
    case "slides":
      return /\.pptx$/i.test(name);
    case "doc":
      return /\.(docx|rtf)$/i.test(name);
    case "sheet":
      return /\.xlsx$/i.test(name);
    case "other":
      return /\.(zip|od[pts]|markdown|tsv|jsonl?|xml|log|ya?ml|[jt]sx?|css|sql|py|sh|ini|toml)$/i.test(
        name,
      );
    default:
      return false;
  }
}
