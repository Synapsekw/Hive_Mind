"use client";

import { useState } from "react";
import type { GalleryFile } from "../types";
import type { DocumentPart } from "./archive";
import { fetchSample } from "./cover";
import { extractFileText, MAX_CHARS, textFormat } from "./extract";
import { PreviewTable } from "./CsvView";
import p from "./preview.module.css";

export type SourcePreview = {
  kind: "slides" | "sheet" | "document" | "code" | "archive";
  parts: DocumentPart[];
  partial: boolean;
};

// A fresh, download-only link. Never render the original as HTML or follow relationships.
export async function readSource(
  file: GalleryFile,
  url: string,
  max: number,
  signal: AbortSignal,
): Promise<SourcePreview | null> {
  const format = textFormat(file);
  const prefix = !!format && (!file.size || file.size > max);
  const blob = await fetchSample(url, max, prefix, signal);
  if (!blob?.size || blob.type === "image/svg+xml" || blob.type === "text/html")
    return null;
  if (format || /\.zip$/i.test(file.name)) {
    const { text, status } = await extractFileText(file, blob, signal);
    if (!text) return null;
    const kind = !format
      ? "archive"
      : format === "source"
        ? "code"
        : /\.tsv$/i.test(file.name)
          ? "sheet"
          : "document";
    return {
      kind,
      parts: [{ title: "", text }],
      partial: status === "partial",
    };
  }
  const { archiveText } = await import("./archive");
  const { parts, partial } = await archiveText(
    file.name,
    blob,
    MAX_CHARS,
    signal,
  );
  if (!parts.length || parts.some((part) => part.text.includes("\0")))
    return null;
  const kind = /\.(ods|xlsx)$/i.test(file.name)
    ? "sheet"
    : /\.(odp|pptx)$/i.test(file.name)
      ? "slides"
      : "document";
  return { kind, parts, partial };
}

export function SourceView({
  source,
  name,
}: {
  source: SourcePreview;
  name: string;
}) {
  const [active, setActive] = useState(0);
  const { kind, parts, partial } = source;
  const part = parts[active]!;
  const caption =
    kind === "archive"
      ? "Archive contents"
      : kind === "sheet"
        ? "Cell values"
        : kind === "code"
          ? "Source text"
          : "Text preview";
  return (
    <div className={p.sheetWrap}>
      <div className={p.sourceBar}>
        <span>
          {caption}
          {partial && kind !== "archive" ? " · Partial preview" : ""}
        </span>
        {kind === "sheet" && parts.length > 1 && (
          <select
            aria-label="Worksheet"
            value={active}
            onChange={(e) => setActive(Number(e.target.value))}
          >
            {parts.map(({ title }, i) => (
              <option value={i} key={i}>
                {title}
              </option>
            ))}
          </select>
        )}
      </div>
      <div
        role="document"
        aria-label={name}
        tabIndex={0}
        className={kind === "sheet" ? p.tableBox : p.reader}
        data-source={kind}
        key={active}
      >
        {kind === "sheet" ? (
          <PreviewTable
            rows={part.text
              .split(/\r?\n/, 502)
              .map((row) => row.split("\t", 65))}
          />
        ) : kind === "archive" ? (
          <ul className={p.entries}>
            {part.text.split("\n").map((path, i) => (
              <li key={i} dir="auto">
                {path}
              </li>
            ))}
          </ul>
        ) : kind === "code" ? (
          <pre className={p.code}>{part.text}</pre>
        ) : (
          parts.map(({ text, title }, i) => {
            const first = text.split("\n", 1)[0]!;
            const heading = first.length <= 80 ? first : "";
            return (
              <article key={i}>
                {title && <h3>{title}</h3>}
                {heading && <b dir="auto">{heading}</b>}
                <div dir="auto">
                  {heading ? text.slice(heading.length + 1) : text}
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
