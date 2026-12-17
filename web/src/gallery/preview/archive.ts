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
  let column = 0;
  let shared = false;
  let reading = false;
  parseMarkup(xml, {
    onopentag(name, attrs) {
      if (name === "row") column = 0;
      if (name === "c") {
        shared = attrs.t === "s";
        // Blank columns can be absent from the XML. Keep later cells under their own header.
        const address = /^([A-Z]{1,3})\d+$/.exec(attrs.r ?? "");
        if (address && text.length <= limit) {
          let target = 0;
          for (const letter of address[1]!)
            target = target * 26 + letter.charCodeAt(0) - 64;
          if (target > column + 1)
            text += "\t".repeat(
              Math.min(limit + 1 - text.length, target - column - 1),
            );
          column = target;
        } else column++;
      }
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
          text +=
            value.slice(0, limit + 1 - text.length).replace(/[\t\r\n]/g, " ") +
            "\t";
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

export type DocumentPart = { title: string; text: string };

// OpenDocument stores all visible sections in content.xml. Only extract paragraph
// contents from the body. Do not expand repeated spreadsheet rows or follow embeds.
function openDocument(
  name: string,
  xml: string,
  add: (title: string, body: string) => void,
) {
  const sheet = /\.ods$/i.test(name);
  const slides = /\.odp$/i.test(name);
  const boundary = sheet ? "table:table" : slides ? "draw:page" : null;
  let part = 0;
  let text = "";
  let body = false;
  let reading = false;
  parseMarkup(xml, {
    onopentag(tag) {
      if (tag === "office:body") body = true;
      if (!body) return;
      if (tag === boundary) {
        part++;
        text = "";
      }
      if (tag === "text:p" || tag === "text:h") reading = true;
      if (reading && (tag === "text:s" || tag === "text:tab")) text += " ";
      if (reading && tag === "text:line-break") text += sheet ? " " : "\n";
    },
    ontext(value) {
      if (reading) text += sheet ? value.replace(/[\r\n\t]/g, " ") : value;
    },
    onclosetag(tag) {
      if (!body) return;
      if (tag === "text:p" || tag === "text:h") {
        reading = false;
        if (!sheet) text += "\n";
      }
      if (sheet && tag === "table:table-cell") text += "\t";
      if (sheet && tag === "table:table-row") text += "\n";
      if (tag === boundary)
        add((sheet ? "Sheet " : "Slide ") + part, text.replace(/\t\n/g, "\n"));
      if (tag === "office:body") {
        body = false;
        if (!boundary) add("", text);
      }
    },
  });
}

export async function archiveText(
  name: string,
  source: Blob,
  limit: number,
  signal?: AbortSignal,
  labeled = false,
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
  const odf = /\.od[pts]$/i.test(name);
  const allowed = odf
    ? /^content\.xml$/
    : sheet
      ? /^xl\/(?:sharedStrings|worksheets\/sheet\d+)\.xml$/
      : /\.pptx$/i.test(name)
        ? /^ppt\/slides\/slide\d+\.xml$/
        : /^word\/document\.xml$/;
  const entries: FileEntry[] = [];
  let count = 0;
  let total = 0;
  let text = "";
  const parts: DocumentPart[] = [];
  function add(title: string, value: string) {
    if (text.length > limit || !value.trim()) return;
    if (parts.length >= MAX_ENTRIES) throw new Error("Section limit");
    const label = labeled && title ? "[" + title + "]\n" : "";
    const body = value
      .trimEnd()
      .slice(0, Math.max(0, limit + 1 - text.length - label.length));
    parts.push({ title, text: body });
    text += label + body + "\n";
  }
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      if (++count > MAX_ENTRIES || entry.encrypted)
        throw new Error("Archive unsupported");
      if (entry.directory) continue;
      if (list) {
        if (text.length <= limit)
          text += entry.filename.replace(/[\r\n]/g, " ") + "\n";
      } else if (allowed.test(entry.filename)) {
        total += entry.uncompressedSize;
        if (total > MAX_TOTAL) throw new Error("Document size limit");
        entries.push(entry);
      }
    }
    if (list) return { text, partial: true, parts };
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
      else if (odf) openDocument(name, xml, add);
      else {
        const ordinal = /(?:slide|sheet)(\d+)\.xml$/.exec(entry.filename)?.[1];
        add(
          ordinal ? (sheet ? "Sheet " : "Slide ") + ordinal : "",
          sheet
            ? worksheet(xml, strings, limit - text.length)
            : paragraphs(xml),
        );
      }
    }
    return { text, partial: text.length > limit, parts };
  } finally {
    await reader.close();
  }
}
