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
  if (!res.ok) return { ok: false, reason: "network" };
  const type = (res.headers.get("content-type") ?? "")
    .split(";")[0]!
    .trim()
    .toLowerCase();
  if (!allowed.includes(type)) return { ok: false, reason: "type" };
  // A PDF or a page that says it is too large is refused before its bytes are read.
  const length = Number(res.headers.get("content-length"));
  if (
    (kind === "pdf" || kind === "web") &&
    Number.isFinite(length) &&
    length > maxBytes
  ) {
    await res.body?.cancel().catch(() => {});
    return { ok: false, reason: "size" };
  }
  let blob: Blob;
  try {
    blob = await res.blob();
  } catch {
    return { ok: false, reason: "network" };
  }
  if (kind === "pdf") {
    if (blob.size > maxBytes) return { ok: false, reason: "size" };
    const head = new TextDecoder().decode(await blob.slice(0, 5).arrayBuffer());
    if (head !== "%PDF-") return { ok: false, reason: "type" };
    return {
      ok: true,
      blob: new Blob([blob], { type: "application/pdf" }),
      truncated: false,
    };
  }
  if (kind === "web") {
    if (blob.size > maxBytes) return { ok: false, reason: "size" };
    return {
      ok: true,
      blob: new Blob([blob], { type: "text/html" }),
      truncated: false,
    };
  }
  return {
    ok: true,
    blob: blob.slice(0, maxBytes, "text/plain"),
    truncated: blob.size > maxBytes,
  };
}
