// Shared by cover rendering and owner-initiated indexing. The caller supplies local bytes or
// a checked read of the signed link. No URLs embedded in the document are ever followed.
import { PDF_VIEW_MAX, TEXT_VIEW_MAX } from "../kind";
import type { GalleryFile } from "../types";
import { openPdf } from "./pdf";

type Input = Pick<GalleryFile, "kind" | "name">;
type Extraction = {
  text: string;
  status: "ready" | "partial" | "unavailable";
};
const UNAVAILABLE: Extraction = { text: "", status: "unavailable" };
export const MAX_CHARS = 64_000;
const MAX_PAGES = 50;
const ARCHIVE_MAX = 8 * 1024 * 1024;

export function textFormat({ kind, name }: Input) {
  if (kind === "web" || /\.html?$/i.test(name)) return "web";
  if (/\.rtf$/i.test(name)) return "rtf";
  if (kind === "csv" || /\.csv$/i.test(name)) return "csv";
  if (/\.(jsonl?|xml|log|ya?ml|[jt]sx?|css|sql|py|sh|ini|toml)$/i.test(name))
    return "source";
  if (kind === "text" || /\.(txt|md|markdown|tsv)$/i.test(name)) return "text";
  return null;
}

/** Text may be range-read. A PDF or archive needs the entire file. */
export function indexLimit(file: Input): number {
  if (file.kind === "pdf") return PDF_VIEW_MAX;
  if (textFormat(file)) return TEXT_VIEW_MAX;
  if (/\.(docx|pptx|xlsx|od[pts]|zip)$/i.test(file.name)) return ARCHIVE_MAX;
  return 0;
}

function result(text: string, partial = false): Extraction {
  text = text.trim();
  if (!text) return UNAVAILABLE;
  if (text.length > MAX_CHARS) {
    partial = true;
    text = text.slice(0, MAX_CHARS).replace(/[\uD800-\uDBFF]$/, "");
  }
  if (text.includes("\0")) return UNAVAILABLE;
  return { text, status: partial ? "partial" : "ready" };
}

async function pdfText(
  source: Blob,
  signal?: AbortSignal,
  labeled = false,
): Promise<Extraction> {
  if ((await source.slice(0, 5).text()) !== "%PDF-") return UNAVAILABLE;
  const doc = await openPdf(await source.arrayBuffer(), signal);
  let text = "";
  try {
    for (let n = 1; n <= Math.min(MAX_PAGES, doc.numPages); n++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(n);
      const stream = page.streamTextContent().getReader();
      let needsLabel = labeled;
      try {
        while (text.length <= MAX_CHARS) {
          signal?.throwIfAborted();
          const { done, value } = await stream.read();
          if (done) break;
          for (const item of value.items) {
            if ("str" in item) {
              if (needsLabel && item.str.trim()) {
                text += "[Page " + n + "]\n";
                needsLabel = false;
              }
              text += item.str + (item.hasEOL ? "\n" : " ");
            }
            if (text.length > MAX_CHARS) break;
          }
        }
      } finally {
        await stream.cancel();
        page.cleanup();
      }
      if (text.length > MAX_CHARS) return result(text, true);
      text += "\n";
    }
    return result(text, doc.numPages > MAX_PAGES);
  } finally {
    await doc.destroy();
  }
}

export async function extractFileText(
  file: GalleryFile,
  source: Blob,
  signal?: AbortSignal,
  labeled = false,
): Promise<Extraction> {
  signal?.throwIfAborted();
  const limit = indexLimit(file);
  if (!limit || !source.size) return UNAVAILABLE;
  try {
    const format = textFormat(file);
    let extracted: Extraction;
    if (format) {
      const partial = source.size > limit || file.size > source.size;
      const bytes = await source.slice(0, limit).arrayBuffer();
      // A range can end midway through a code point. Invalid UTF-8 elsewhere is binary.
      let text = new TextDecoder(format === "rtf" ? "windows-1252" : "utf-8", {
        fatal: true,
      }).decode(bytes, {
        stream: partial,
      });
      if (text.includes("\0")) return UNAVAILABLE;
      if (format === "rtf") text = (await import("./rtf")).rtfText(text);
      if (format === "web") text = (await import("./markup")).htmlText(text);
      extracted = result(text, partial);
    } else if (source.size > limit) {
      return UNAVAILABLE;
    } else if (file.kind === "pdf") {
      extracted = await pdfText(source, signal, labeled);
    } else {
      const { archiveText } = await import("./archive");
      const { text, partial } = await archiveText(
        file.name,
        source,
        MAX_CHARS,
        signal,
        labeled,
      );
      extracted = result(text, partial);
    }
    signal?.throwIfAborted();
    return extracted;
  } catch {
    signal?.throwIfAborted();
    return UNAVAILABLE;
  }
}
