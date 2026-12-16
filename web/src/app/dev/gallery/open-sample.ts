// What the dev page's openFile answers, with links that need no storage: images are data links
// and PDFs, CSV, text, web pages, video, audio and Office files' PDF copies open the samples
// under /dev/ (web/public/dev).
import { OFFICE } from "../../../gallery/kind";
import type { GalleryFile, OpenLink } from "../../../gallery/types";
import { SAMPLES } from "./samples";

/** For an image too large to have a thumbnail: one pixel, as the fixture's thumbnails are. */
export const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOomrQAAAM2Aa03DvZDAAAAAElFTkSuQmCC";

/** What a mislabelled "PDF" really holds: a page with a script, declared as a PDF. It must
 * never be drawn. */
const PAGE = `data:application/pdf,${encodeURIComponent(
  "<title>pwned</title><h1>mislabelled page</h1><script>try{top.document.title='pwned'}catch(e){}</script>",
)}`;

/**
 * The image a file opens as: its thumbnail, drawn up to the size of a photo. The fixture's
 * thumbnails are one pixel each, which would leave the viewer looking empty; the link is still
 * a PNG data link made from the thumbnail alone.
 */
function photo(thumb: string, tall: boolean): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = tall ? 1000 : 1600;
      canvas.height = tall ? 1400 : 1000;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(thumb);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(thumb);
    img.src = thumb;
  });
}

export async function openSample(
  file: GalleryFile | undefined,
  { fail, mislabel }: { fail: boolean; mislabel: boolean },
): Promise<OpenLink | null> {
  if (fail || !file) return null;
  if (file.kind === "pdf")
    return { url: mislabel ? PAGE : SAMPLES.pdf, kind: "pdf" };
  if (file.kind === "csv") return { url: SAMPLES.csv, kind: "csv" };
  if (file.kind === "text") return { url: SAMPLES.text, kind: "text" };
  if (file.kind === "image")
    return {
      url: await photo(file.thumb ?? PIXEL, file.name.includes("plan")),
      kind: "image",
    };
  if (file.kind === "web")
    return file.preview === "html"
      ? { url: SAMPLES.page, kind: "web", copy: "html" }
      : { url: SAMPLES.page, kind: "web" };
  if (file.kind === "video") return { url: SAMPLES.video, kind: "video" };
  if (file.kind === "audio") return { url: SAMPLES.audio, kind: "audio" };
  // Prefer the imported copy when present, as the server does.
  if (OFFICE.has(file.kind) && file.preview === "pdf")
    return { url: SAMPLES.pdf, kind: file.kind, copy: "pdf" };
  if (file.kind === "doc" || file.kind === "slides" || file.kind === "sheet")
    return { url: SAMPLES[file.kind], kind: file.kind };
  if (file.name.endsWith(".zip")) return { url: SAMPLES.zip, kind: "other" };
  return null;
}
