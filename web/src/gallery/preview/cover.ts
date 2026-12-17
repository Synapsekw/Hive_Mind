import { parseCsv } from "../csv";
import type { GalleryFile } from "../types";
import { extractFileText, indexLimit, textFormat } from "./extract";
import { audioSample, firstPage, photograph, videoFrame } from "./coverMedia";
import { pdfThumbOf } from "./plan";
import { readBounded } from "./fetchChecked";

export type Cover =
  | { kind: "pdf" | "image"; src: string }
  | { kind: "video"; src: string; duration: number }
  | { kind: "audio"; levels: number[]; duration: number }
  | { kind: "table"; rows: string[][] }
  | {
      kind: "document" | "slides" | "web" | "source" | "archive";
      text: string;
    };

const MB = 1024 * 1024;
const AT_ONCE = 3;
const queue: (() => void)[] = [];
let running = 0;

export async function queueCover(
  signal: AbortSignal,
  job: () => Promise<Cover | null>,
): Promise<Cover | null> {
  if (running >= AT_ONCE) await new Promise<void>((go) => queue.push(go));
  else running++;
  try {
    return signal.aborted ? null : await job();
  } finally {
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}

/** A server may ignore Range or omit Content-Length. Stop reading at our actual byte budget. */
export async function fetchSample(
  url: string,
  max: number,
  prefix: boolean,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  if (!Number.isSafeInteger(max) || max <= 0) return null;
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal,
    headers: prefix ? { Range: "bytes=0-" + (max - 1) } : undefined,
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const type =
    response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ??
    "";
  const result = await readBounded(
    response,
    max,
    prefix ? "sample" : "reject",
    type,
  );
  signal.throwIfAborted();
  return result.ok ? result.blob : null;
}

export async function readCover(
  file: GalleryFile,
  url: string,
  signal: AbortSignal,
): Promise<Cover | null> {
  try {
    const pdf = file.kind === "pdf" || pdfThumbOf(file);
    const media = file.kind === "audio" || file.kind === "video";
    const format = textFormat(file);
    const max = pdf
      ? 12 * MB
      : file.kind === "image"
        ? 10 * MB
        : media
          ? 2 * MB
          : format
            ? 64 * 1024
            : indexLimit(file);
    if (!max) return null;
    const prefix = (media || !!format) && (!file.size || file.size > max);
    const blob = await fetchSample(url, max, prefix, signal);
    signal.throwIfAborted();
    if (!blob?.size) return null;
    if (pdf)
      return blob.type === "application/pdf"
        ? { kind: "pdf", src: await firstPage(blob, signal) }
        : null;
    if (file.kind === "image")
      return /^image\/(png|jpeg|webp|avif|gif)$/.test(blob.type)
        ? { kind: "image", src: await photograph(blob, signal) }
        : null;
    if (file.kind === "video")
      return { kind: "video", ...(await videoFrame(blob, signal)) };
    if (file.kind === "audio") {
      const sound = await audioSample(blob, signal);
      return { kind: "audio", ...sound, duration: prefix ? 0 : sound.duration };
    }
    if (
      blob.type === "image/svg+xml" ||
      (format !== "web" && blob.type === "text/html")
    )
      return null;
    // Never splice other slides or worksheets under the first section's heading.
    let part: string | undefined;
    if (/\.(xlsx|pptx|ods|odp)$/i.test(file.name)) {
      const { archiveText } = await import("./archive");
      const { parts } = await archiveText(file.name, blob, 3200, signal);
      part = parts[0]?.text;
    } else {
      const { text } = await extractFileText(file, blob, signal);
      part = text.slice(0, 3200);
    }
    if (!part?.trim() || part.includes("\0")) return null;
    if (
      format === "csv" ||
      file.kind === "sheet" ||
      /\.(tsv|ods)$/i.test(file.name)
    ) {
      const rows =
        format === "csv"
          ? parseCsv(part, 9).rows
          : part.split("\n", 9).map((r) => r.split("\t", 6));
      return { kind: "table", rows: rows.map((row) => row.slice(0, 6)) };
    }
    const kind =
      format === "web" || format === "source"
        ? format
        : /\.zip$/i.test(file.name)
          ? "archive"
          : file.kind === "slides" || /\.odp$/i.test(file.name)
            ? "slides"
            : "document";
    return { kind, text: part };
  } catch {
    return null;
  }
}

// Grid, Focus and the filmstrip can request the same file. Share one job for the same
// signed link only, cancel it as soon as the last visible consumer leaves, and bound the cache.
type Job = {
  readers: number;
  controller: AbortController;
  result: Promise<Cover | null>;
};
const active = new Map<string, Job>();
const cache = new Map<string, Cover>();
export function observeCover(
  file: GalleryFile,
  url: string,
  show: (cover: Cover) => void,
) {
  const key = [file.id, file.kind, file.name, file.size, url].join("\0");
  const cached = cache.get(key);
  if (cached) {
    show(cached);
    return () => {};
  }
  let job = active.get(key);
  if (!job) {
    const controller = new AbortController();
    const result = queueCover(controller.signal, async () => {
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const cover = await readCover(file, url, controller.signal);
        if (controller.signal.aborted || !cover) return null;
        if (cache.size >= 48) cache.delete(cache.keys().next().value!);
        cache.set(key, cover);
        return cover;
      } finally {
        clearTimeout(timer);
      }
    }).finally(() => {
      if (active.get(key)?.controller === controller) active.delete(key);
    });
    job = { readers: 0, controller, result };
    active.set(key, job);
  }
  job.readers++;
  let live = true;
  void job.result.then((cover) => {
    if (live && cover) show(cover);
  });
  return () => {
    live = false;
    if (--job.readers === 0 && active.get(key) === job) {
      job.controller.abort();
      active.delete(key);
    }
  };
}
