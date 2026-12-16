// Runs in the authenticated owner's browser. Never send file bytes to a third party.
import { fetchSample } from "./preview/cover";
import { extractFileText, indexLimit, textFormat } from "./preview/extract";
import type { GalleryFile, GalleryActions, IndexedText } from "./types";

type Actions = Pick<
  GalleryActions,
  "openFile" | "downloadFile" | "indexPage" | "saveIndex"
>;
type Progress = (id: string, status: IndexedText["status"]) => void;
const unavailable: IndexedText = { status: "unavailable", text: "" };

async function extract(
  file: GalleryFile,
  actions: Actions,
  signal: AbortSignal,
  local?: Blob,
) {
  const copy = file.preview === "pdf" && !local;
  const target = copy ? { ...file, kind: "pdf" as const } : file;
  const max = indexLimit(target);
  if (!max || (!copy && file.size > max && !textFormat(file)))
    return unavailable;
  if (local) return extractFileText(file, local, signal, true);
  // The owner page batch-signs one source per file. Prefer its fresh link.
  const signed = file.thumb ?? file.sampleUrl;
  const link = signed
    ? { url: signed, copy: copy ? "pdf" : undefined }
    : copy
      ? await actions.openFile(file.id)
      : await actions.downloadFile(file.id);
  signal.throwIfAborted();
  if (!link || (copy && (!("copy" in link) || link.copy !== "pdf")))
    throw new Error("File no longer available");
  const prefix = !!textFormat(target) && (!file.size || file.size > max);
  const blob = await fetchSample(link.url, max, prefix, signal);
  signal.throwIfAborted();
  if (blob === null) throw new Error("Could not read file");
  return extractFileText(target, blob, signal, true);
}

export async function indexOne(
  file: GalleryFile,
  actions: Actions,
  signal: AbortSignal,
  progress: Progress,
  source?: Blob,
) {
  signal.throwIfAborted();
  if (!actions.saveIndex || !file.mine || !file.indexVersion || file.textStatus)
    return;
  const value = await extract(file, actions, signal, source);
  signal.throwIfAborted();
  const result = await actions.saveIndex(file.id, {
    ...value,
    version: file.indexVersion,
  });
  if (!result.ok) throw new Error("Could not save file text");
  progress(file.id, value.status);
}

// Process one file at a time. A batch cursor is the last ID, so removing indexed
// rows from the pending set as we go cannot shift subsequent pages.
export async function indexFiles(
  actions: Actions,
  signal: AbortSignal,
  progress: Progress,
) {
  let after: string | null = null;
  let failed = 0;
  do {
    signal.throwIfAborted();
    const page: Awaited<ReturnType<NonNullable<Actions["indexPage"]>>> =
      (await actions.indexPage?.(after)) ?? null;
    if (!page || (page.next && page.next === after))
      throw new Error("Could not list files");
    for (const file of page.files) {
      try {
        await indexOne(file, actions, signal, progress);
      } catch {
        signal.throwIfAborted();
        failed++;
      }
    }
    after = page.next;
  } while (after);
  return failed;
}
