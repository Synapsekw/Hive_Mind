import { drawPage, openPdf, releaseCanvas } from "./pdf";

const WIDTH = 960;
const HEIGHT = 600;

function still(source: CanvasImageSource, width: number, height: number) {
  if (!width || !height) throw new Error("No frame");
  const factor = Math.min(1, WIDTH / width, HEIGHT / height);
  const canvas = document.createElement("canvas");
  try {
    canvas.width = Math.max(1, Math.round(width * factor));
    canvas.height = Math.max(1, Math.round(height * factor));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas");
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", 0.9);
  } finally {
    releaseCanvas(canvas);
  }
}

/** Decode only a still frame, including for animated GIFs. */
export async function photograph(blob: Blob, signal: AbortSignal) {
  const bitmap = await createImageBitmap(blob);
  try {
    signal.throwIfAborted();
    return still(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

/** First page only, on a canvas bounded in both dimensions even for a very tall page. */
export async function firstPage(blob: Blob, signal: AbortSignal) {
  if ((await blob.slice(0, 5).text()) !== "%PDF-") throw new Error("Not a PDF");
  const doc = await openPdf(await blob.arrayBuffer(), signal);
  const canvas = document.createElement("canvas");
  try {
    const page = await doc.getPage(1);
    signal.throwIfAborted();
    const view = page.getViewport({ scale: 1 });
    const scale =
      Math.min(WIDTH / view.width, 1440 / view.height) /
      Math.min(window.devicePixelRatio || 1, 2);
    const task = drawPage(page, canvas, scale);
    signal.addEventListener("abort", task.cancel, { once: true });
    try {
      await task.done;
      return canvas.toDataURL("image/webp", 0.9);
    } finally {
      signal.removeEventListener("abort", task.cancel);
    }
  } finally {
    releaseCanvas(canvas);
    await doc.destroy();
  }
}

/** The media element receives only the capped local sample. It never plays. */
export async function videoFrame(blob: Blob, signal: AbortSignal) {
  const video = document.createElement("video");
  const url = URL.createObjectURL(blob);
  video.muted = true;
  video.playsInline = true;
  let stop: () => void;
  try {
    await new Promise<void>((resolve, reject) => {
      stop = () => reject(new Error("No video frame"));
      signal.addEventListener("abort", stop, { once: true });
      video.onerror = stop;
      video.onloadeddata = () => {
        // Move past a blank opening frame when the sample is seekable.
        const end = video.buffered.length ? video.buffered.end(0) : 0;
        if (end < 0.1) return resolve();
        video.onseeked = () => resolve();
        video.currentTime = Math.min(0.4, end / 3);
      };
      video.src = url;
      video.load();
    });
    signal.throwIfAborted();
    return {
      src: still(video, video.videoWidth, video.videoHeight),
      duration: video.duration,
    };
  } finally {
    signal.removeEventListener("abort", stop!);
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** Mean square amplitude in equal time bins. Silence stays flat. */
export function waveform(samples: Float32Array, bins = 112) {
  const values = Array.from({ length: bins }, (_, i) => {
    const start = Math.floor((i * samples.length) / bins);
    const end = Math.floor(((i + 1) * samples.length) / bins);
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j]! * samples[j]!;
    return Math.sqrt(sum / Math.max(1, end - start));
  });
  const peak = Math.max(0.00001, ...values);
  return values.map((value) => Math.round((100 * value) / peak));
}

export async function audioSample(blob: Blob, signal: AbortSignal) {
  const context = new OfflineAudioContext(1, 1, 8000);
  const decoded = await context.decodeAudioData(await blob.arrayBuffer());
  signal.throwIfAborted();
  return {
    levels: waveform(decoded.getChannelData(0)),
    duration: decoded.duration,
  };
}
