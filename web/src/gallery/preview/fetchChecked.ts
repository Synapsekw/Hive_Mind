// Fetches a file for a preview and refuses anything that is not what it claims. The declared
// type was set by whoever saved the file, so it is never enough: a PDF must start with "%PDF-",
// text and CSV must not come back as HTML or SVG, a web page must come back as text/html or
// text/plain (Supabase Storage serves stored HTML as plain text) and is refused past its cap (it
// is shown in a sandboxed frame, never as a page of ours, and its kind was decided by the
// database, not by this header), and nothing is shown past its cap (text is cut, PDFs and pages
// are refused).
import type { Kind } from "../types";

export type Checked =
  | { ok: true; blob: Blob; truncated: boolean }
  | { ok: false; reason: "type" | "size" | "network" };

const ALLOWED: Partial<Record<Kind, string[]>> = {
  pdf: ["application/pdf"],
  text: ["text/plain", "text/markdown"],
  csv: ["text/csv", "text/plain"],
  web: ["text/html", "text/plain"],
};

/** Read at most the byte budget, even if a server ignores Range or omits Content-Length.
 * A sample can stop at the exact cap. A text viewer needs to tell whether more data exists. */
export async function readBounded(
  res: Response,
  max: number,
  mode: "reject" | "sample" | "truncate",
  type: string,
): Promise<Checked> {
  const length = Number(res.headers.get("content-length"));
  if (!res.body) return { ok: false, reason: "network" };
  const reader = res.body.getReader();
  let size = 0;
  const chunks: BlobPart[] = [];
  try {
    if (mode === "reject" && length > max) return { ok: false, reason: "size" };
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (mode === "reject" && size + value.length > max)
        return { ok: false, reason: "size" };
      chunks.push(value.slice(0, max - size));
      size += value.length;
      if (size > max || (size === max && mode === "sample")) break;
    }
    return {
      ok: true,
      blob: new Blob(chunks, { type }),
      truncated: size > max,
    };
  } catch {
    return { ok: false, reason: "network" };
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function fetchChecked(
  url: string,
  kind: Kind,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Checked> {
  const allowed = ALLOWED[kind];
  if (!allowed) return { ok: false, reason: "type" };
  let res: Response;
  try {
    res = await fetch(url, {
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal,
    });
  } catch {
    return { ok: false, reason: "network" };
  }
  const type = (res.headers.get("content-type") ?? "")
    .split(";")[0]!
    .trim()
    .toLowerCase();
  if (!res.ok || !allowed.includes(type)) {
    await res.body?.cancel().catch(() => {});
    return { ok: false, reason: res.ok ? "type" : "network" };
  }
  const result = await readBounded(
    res,
    maxBytes,
    kind === "pdf" || kind === "web" ? "reject" : "truncate",
    kind === "pdf"
      ? "application/pdf"
      : kind === "web"
        ? "text/html"
        : "text/plain",
  );
  if (
    result.ok &&
    kind === "pdf" &&
    (await result.blob.slice(0, 5).text()) !== "%PDF-"
  )
    return { ok: false, reason: "type" };
  return result;
}
