// What the viewer fetches for a file and its link, and which cards draw a PDF's first page.
// Pure. The link says whether it is the file itself or the import's preview copy; the copy
// wins. Otherwise a supported document can be read as text from the original.
import { indexLimit, textFormat } from "./extract";
import {
  canPreviewSource,
  OFFICE,
  PDF_VIEW_MAX,
  TEXT_VIEW_MAX,
  WEB_VIEW_MAX,
} from "../kind";
import type { GalleryFile, OpenLink } from "../types";

export const CSV_VIEW_MAX = 2 * 1024 * 1024;

export type FetchPlan =
  | { as: "pdf" | "text" | "csv" | "web" | "source"; max: number }
  | "too-big"
  | null;

export function fetchPlan(file: GalleryFile, link: OpenLink): FetchPlan {
  if (link.kind !== file.kind) return null;
  if (link.copy === "pdf")
    return OFFICE.has(file.kind) ? { as: "pdf", max: PDF_VIEW_MAX } : null;
  if (link.copy === "html" && file.kind !== "web") return null;
  if (canPreviewSource(file)) {
    const max = indexLimit(file);
    return file.size > max && !textFormat(file)
      ? "too-big"
      : { as: "source", max };
  }
  switch (file.kind) {
    case "pdf":
      return file.size > PDF_VIEW_MAX
        ? "too-big"
        : { as: "pdf", max: PDF_VIEW_MAX };
    case "text":
      return { as: "text", max: TEXT_VIEW_MAX };
    case "csv":
      return { as: "csv", max: CSV_VIEW_MAX };
    case "web":
      return link.copy === "html" || file.size <= WEB_VIEW_MAX
        ? { as: "web", max: WEB_VIEW_MAX }
        : "too-big";
    default:
      return null;
  }
}

/** A PDF, or an Office file's PDF copy, with a link: its card draws page 1. */
export function pdfThumbOf(file: GalleryFile): boolean {
  return (
    !!file.thumb &&
    (file.kind === "pdf" || (OFFICE.has(file.kind) && file.preview === "pdf"))
  );
}
