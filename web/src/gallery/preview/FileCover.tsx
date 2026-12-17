"use client";

import { useEffect, useRef, useState } from "react";
import { kindLabel } from "../kind";
import { sizeText } from "../text";
import type { GalleryFile, Kind } from "../types";
import { observeCover, type Cover } from "./cover";
import s from "./cover.module.css";

const SYMBOL: Record<Kind | "zip", string> = {
  pdf: "M5 3h10l4 4v14H5z M14 3v6h5 M8 16l4-7 3 7H8",
  slides: "M2 4h20v13H2z M12 17v4 M8 21h8 M6 13l4-4 3 3 4-5",
  sheet: "M3 4h18v16H3z M3 9h18 M3 14h18 M10 9v11",
  csv: "M3 4h18v16H3z M3 9h18 M3 14h18 M10 9v11",
  doc: "M5 3h10l4 4v14H5z M14 3v6h5 M8 13h8 M8 16h6",
  text: "M4 5h16 M4 10h12 M4 15h16 M4 20h10",
  image: "M3 4h18v16H3z M3 17l7-7 5 5 2-2 4 4 M16 8h.1",
  video: "M2 5h14v14H2z M16 10l6-4v12l-6-4",
  audio: "M3 11v3 M7 7v11 M11 3v18 M15 8v8 M19 6v12 M23 11v3",
  web: "M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 4l-4 16",
  zip: "M3 8h18v13H3z M2 3h20v5H2z M10 12h4",
  other: "M5 3h10l4 4v14H5z M14 3v6h5",
};

function SymbolIcon({ kind }: { kind: keyof typeof SYMBOL }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={SYMBOL[kind]} />
    </svg>
  );
}

function durationLabel(seconds: number) {
  const n = Math.round(seconds);
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}

function Table({ rows, title }: { rows: string[][]; title: string }) {
  const columns = Math.max(1, ...rows.map((r) => r.length));
  return (
    <span className={s.table}>
      <b dir="auto">{title}</b>
      {rows.map((row, r) => (
        <span key={r}>
          {Array.from({ length: columns }, (_, c) => (
            <span dir="auto" key={c}>
              {row[c]}
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

function Source({ text }: { text: string }) {
  return (
    <span className={s.source}>
      {text.split("\n", 14).map((line, i) => {
        const [key, ...value] = line.slice(0, 120).split(":");
        return (
          <span key={i}>
            {value.length ? (
              <>
                <span>{key}</span>:{value.join(":")}
              </>
            ) : (
              key
            )}
            {"\n"}
          </span>
        );
      })}
    </span>
  );
}

function Document({ text, title }: { text: string; title: string }) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const first = lines[0]!;
  const heading = first.length <= 80 ? first.replace(/^#+\s+/, "") : title;
  if (first.length <= 80) lines.shift();
  if (lines[0] === heading) lines.shift();
  return (
    <span className={s.document}>
      <b dir="auto">{heading}</b>
      {lines.slice(0, 12).map((line, i) =>
        line.startsWith("#") ? (
          <strong key={i} dir="auto">
            {line.replace(/^#+\s+/, "")}
          </strong>
        ) : (
          <span key={i} dir="auto">
            {line}
          </span>
        ),
      )}
    </span>
  );
}

type Metadata = Pick<GalleryFile, "name"> &
  Partial<
    Pick<
      GalleryFile,
      "kind" | "owner" | "note" | "size" | "vaultDir" | "excerpt"
    >
  >;

/** The same book cover works at filmstrip size and in the reader. Only facts from
 * the file's visible row are shown. A search snippet is identified as an excerpt. */
function Summary({
  file,
  showExcerpt = false,
}: {
  file: Metadata;
  showExcerpt?: boolean;
}) {
  const kind = file.kind ?? "other";
  const format = kindLabel(kind, file.name);
  const title = file.name.replace(/\.[^.]+$/, "") || file.name;
  const context = file.note?.title || file.vaultDir;
  return (
    <span className={s.fallback}>
      <span className={s.binding}>
        <SymbolIcon kind={format === "ZIP" ? "zip" : kind} />
        <span>{format}</span>
        {file.size ? (
          <span className={s.bytes}>{sizeText(file.size)}</span>
        ) : null}
      </span>
      <b dir="auto">{title}</b>
      {showExcerpt && file.excerpt?.trim() ? (
        <span className={s.caption} dir="auto">
          <span>Excerpt · </span>
          {file.excerpt.slice(0, 240)}
        </span>
      ) : (
        <span className={s.caption}>
          {file.owner && <span dir="auto">{file.owner}</span>}
          {context && <span dir="auto">{context}</span>}
        </span>
      )}
    </span>
  );
}

export function FileSummary({ file }: { file: Metadata }) {
  return (
    <div
      role="group"
      aria-label="File summary"
      className={s.cover}
      data-cover="fallback"
      data-kind={file.kind}
      data-format={kindLabel(file.kind ?? "other", file.name)}
    >
      <Summary file={file} showExcerpt />
    </div>
  );
}

/** Every file-derived string is rendered as a text node. Images come from our canvas. */
export function CoverContent({
  file,
  cover,
}: {
  file: GalleryFile;
  cover: Cover | null;
}) {
  const title = file.name.replace(/\.[^.]+$/, "");
  if (!cover) return <Summary file={file} />;
  switch (cover.kind) {
    case "image":
    case "pdf":
      return (
        <img
          className={s.image}
          src={cover.src}
          alt=""
          draggable={false}
          decoding="async"
        />
      );
    case "video":
    case "audio":
      return (
        <span className={s.media}>
          {cover.kind === "video" ? (
            <img className={s.image} src={cover.src} alt="" draggable={false} />
          ) : (
            <>
              <svg
                className={s.wave}
                viewBox="0 0 336 120"
                preserveAspectRatio="none"
              >
                <path
                  d={cover.levels
                    .map(
                      (level, i) =>
                        "M" +
                        (i * 3 + 1) +
                        " " +
                        (60 - level / 2) +
                        "v" +
                        Math.max(1, level),
                    )
                    .join("")}
                />
              </svg>
              <span className={s.track} dir="auto">
                {title}
              </span>
            </>
          )}
          <span className={s.play}>
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
          {Number.isFinite(cover.duration) && cover.duration > 0 ? (
            <span className={s.time}>{durationLabel(cover.duration)}</span>
          ) : null}
        </span>
      );
    case "archive":
      return (
        <span className={s.archive}>
          <b>
            <SymbolIcon kind="zip" />
            {title}
          </b>
          {cover.text.split("\n", 6).map((line, i) => (
            <span key={i} dir="auto">
              {line}
            </span>
          ))}
        </span>
      );
    case "source":
      return <Source text={cover.text} />;
    case "table":
      return <Table rows={cover.rows} title={title} />;
    default:
      return <Document text={cover.text} title={title} />;
  }
}

type Props = {
  file: GalleryFile;
  large?: boolean;
};

export function FileCover({ file, large }: Props) {
  const root = useRef<HTMLSpanElement>(null);
  const url = file.thumb ?? file.sampleUrl;
  const [visible, setVisible] = useState<{
    url: string;
    id: string;
    cover: Cover;
  } | null>(null);
  const cover =
    visible && visible.url === url && visible.id === file.id
      ? visible.cover
      : null;
  useEffect(() => {
    if (!url || !root.current) return;
    let stop: (() => void) | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (entry?.isIntersecting) {
          stop ??= observeCover(file, url, (cover) =>
            setVisible({ url, id: file.id, cover }),
          );
        } else {
          stop?.();
          stop = undefined;
          setVisible(null);
        }
      },
      { rootMargin: "96px" },
    );
    observer.observe(root.current);
    return () => {
      observer.disconnect();
      stop?.();
    };
  }, [file, url]);
  return (
    <span
      aria-hidden="true"
      className={s.cover}
      data-large={large || undefined}
      data-cover={cover?.kind ?? "fallback"}
      data-kind={file.kind}
      data-format={kindLabel(file.kind, file.name)}
      ref={root}
    >
      <CoverContent file={file} cover={cover} />
    </span>
  );
}
