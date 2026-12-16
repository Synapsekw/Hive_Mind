import {
  BlobReader,
  ZipReader,
  type FileEntry,
} from "@zip.js/zip.js/lib/zip-core-custom.js";
import { parseMarkup } from "./markup";

const MAX_ENTRIES = 512;
const MAX_PART = 2 * 1024 * 1024;
const MAX_TOTAL = 4 * 1024 * 1024;
const MAX_RATIO = 250;

// Check both the declared size before extraction and the actual stream as it expands.
async function readXml(entry: FileEntry) {
  if (
    entry.uncompressedSize >
    Math.min(MAX_PART, entry.compressedSize * MAX_RATIO)
  )
    throw new Error("XML size limit");
  let remaining = entry.uncompressedSize;
  let xml = "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  await entry.getData(
    new WritableStream<Uint8Array>({
      write(bytes) {
        remaining -= bytes.length;
        if (remaining < 0) throw new Error("Expanded size limit");
        xml += decoder.decode(bytes, { stream: true });
      },
    }),
  );
  return xml + decoder.decode();
}

// Only indexed strings referenced by actual worksheet cells are included in the output.
// Never evaluate formulas or follow workbook relationships.
function sharedStrings(xml: string) {
  const strings: string[] = [];
  let inText = false;
  let value = "";
  parseMarkup(xml, {
    onopentag(name) {
      if (name === "t") inText = true;
    },
    ontext(s) {
      if (inText) value += s;
    },
    onclosetag(name) {
      if (name === "t") inText = false;
      if (name === "si") {
        strings.push(value);
        value = "";
      }
    },
  });
  return strings;
}

function worksheet(xml: string, strings: string[], limit: number) {
  let text = "";
  let cell = "";
  let shared = false;
  let reading = false;
  parseMarkup(xml, {
    onopentag(name, attrs) {
      if (name === "c") shared = attrs.t === "s";
      if (name === "v" || name === "t") reading = true;
    },
    ontext(value) {
      if (reading) cell += value;
    },
    onclosetag(name) {
      if (name === "v" || name === "t") reading = false;
      if (name === "c") {
        // Shared strings may repeat millions of times in a small workbook.
        if (text.length <= limit) {
          const value = shared ? (strings[Number(cell)] ?? "") : cell;
          text += value.slice(0, limit + 1) + "\t";
        }
        cell = "";
      }
      if (name === "row" && text.length <= limit) text += "\n";
    },
  });
  return text.replace(/\t\n/g, "\n").trimEnd();
}

function paragraphs(xml: string) {
  let text = "";
  let reading = false;
  parseMarkup(xml, {
    onopentag(name) {
      if (name === "w:t" || name === "a:t") reading = true;
    },
    ontext(value) {
      if (reading) text += value;
    },
    onclosetag(name) {
      if (name === "w:t" || name === "a:t") reading = false;
      if (
        name === "w:p" ||
        name === "a:p" ||
        name === "w:br" ||
        name === "a:br"
      )
        text += "\n";
      if (name === "w:tab") text += "\t";
    },
  });
  return text.trim();
}

export async function archiveText(
  name: string,
  source: Blob,
  limit: number,
  signal?: AbortSignal,
) {
  // Use native browser streams. No inline workers, WASM downloads or writes to disk.
  const reader = new ZipReader(new BlobReader(source), {
    useWebWorkers: false,
    strictness: "strict",
    checkCrc32: true,
    checkOverlappingEntry: true,
    signal,
  });
  const list = /\.zip$/i.test(name);
  const sheet = /\.xlsx$/i.test(name);
  const allowed = sheet
    ? /^xl\/(?:sharedStrings|worksheets\/sheet\d+)\.xml$/
    : /\.pptx$/i.test(name)
      ? /^ppt\/slides\/slide\d+\.xml$/
      : /^word\/document\.xml$/;
  const entries: FileEntry[] = [];
  let count = 0;
  let total = 0;
  let text = "";
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      if (++count > MAX_ENTRIES || entry.encrypted)
        throw new Error("Archive unsupported");
      if (entry.directory) continue;
      if (list) {
        if (text.length <= limit) text += entry.filename + "\n";
      } else if (allowed.test(entry.filename)) {
        total += entry.uncompressedSize;
        if (total > MAX_TOTAL) throw new Error("Document size limit");
        entries.push(entry);
      }
    }
    if (list) return { text, partial: true };
    entries.sort((a, b) =>
      a.filename.localeCompare(b.filename, "en", { numeric: true }),
    );
    let strings: string[] = [];
    for (const entry of entries) {
      signal?.throwIfAborted();
      if (text.length > limit) break;
      const xml = await readXml(entry);
      if (entry.filename === "xl/sharedStrings.xml")
        strings = sharedStrings(xml);
      else
        text +=
          (sheet
            ? worksheet(xml, strings, limit - text.length)
            : paragraphs(xml)) + "\n";
    }
    return { text, partial: text.length > limit };
  } finally {
    await reader.close();
  }
}
