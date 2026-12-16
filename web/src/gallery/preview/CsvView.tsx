"use client";

// A CSV file as a table: the first row is the header, the rest are rows, every cell a text
// node. At most 500 rows are drawn.
import type { ReactNode } from "react";
import { parseCsv } from "../csv";
import { useText } from "./TextView";
import p from "./preview.module.css";

const ROWS = 500;

export function CsvView({
  blob,
  name,
  cut,
  fallback,
}: {
  blob: Blob;
  name: string;
  cut?: boolean;
  fallback: ReactNode;
}) {
  const text = useText(blob);
  if (text === null)
    return (
      <p role="status" className={p.note}>
        Opening…
      </p>
    );
  if (!text.trim() || text.includes("\0")) return fallback;
  // One row more than is shown: the header.
  const { rows, truncated } = parseCsv(text, ROWS + 1);
  return (
    <div className={p.sheetWrap}>
      {cut && (
        <p role="status" className={p.cut}>
          Only the beginning of this file is shown.
        </p>
      )}
      <div className={p.tableBox} tabIndex={0} role="region" aria-label={name}>
        <PreviewTable rows={rows} truncated={truncated} />
      </div>
    </div>
  );
}

export function PreviewTable({
  rows,
  truncated,
}: {
  rows: string[][];
  truncated?: boolean;
}) {
  const [head, ...body] = rows.slice(0, ROWS + 1);
  const width = Math.max(0, ...[head, ...body].map((row) => row?.length ?? 0));
  const pad = (row: string[]) =>
    Array.from({ length: Math.min(64, width) }, (_, i) => row[i] ?? "");
  return (
    <>
      {(truncated || rows.length > ROWS + 1) && (
        <p role="status" className={p.cut}>
          Showing the first {ROWS} rows.
        </p>
      )}
      {width > 64 && (
        <p role="status" className={p.cut}>
          Showing the first 64 columns.
        </p>
      )}
      <table className={p.table}>
        {head && (
          <thead>
            <tr>
              {pad(head).map((cell, i) => (
                <th key={i} scope="col">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {body.map((row, r) => (
            <tr key={r}>
              {pad(row).map((cell, i) => (
                <td key={i}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
