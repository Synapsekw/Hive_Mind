"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { shortDate } from "../vault/format";
import { DRAG_TYPE, Preview } from "./FileCard";
import { dateOf } from "./filters";
import { keyIndex, wheelStep } from "./gallery-navigation";
import { Chevron, More } from "./icons";
import { KIND_LABEL } from "./kind";
import { folderPath, sharingText, sizeText } from "./text";
import type { GalleryFile, GalleryFolder } from "./types";
import s from "./GalleryBrowser.module.css";

type BrowserFile = GalleryFile & {
  excerpt?: string | null;
  textStatus?: "ready" | "partial" | "unavailable" | null;
};

type BrowserProps = {
  view: "grid" | "list" | "focus";
  files: BrowserFile[];
  folders?: GalleryFolder[];
  selected: string | null;
  now: number;
  query: string;
  onSelect(id: string): void;
  onOpen(id: string): void;
  onDetails(id: string): void;
};

const paths = {
  private:
    "M7 10V8a5 5 0 0 1 10 0v2M6 10h12q1 0 1 2v7q0 2-2 2H7q-2 0-2-2v-7q0-2 1-2zM12 14v3",
  shared:
    "M9 4a4 4 0 1 0 .01 0M2 20a7 6 0 0 1 14 0M16 5a3 3 0 0 1 0 6m2 3q4 1 4 6",
  info: "M12 3a9 9 0 1 1-.01 0M12 11v5M12 8v.1",
  folder:
    "M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  expand: "M4 10V4h6m4 0h6v6m0 4v6h-6M4 14v6h6",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

// Excerpts are plain text, including any markup present in the original document.
function highlighter(query: string) {
  const words = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const source = words
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const pattern = source ? new RegExp(`(${source})`, "iu") : null;
  return (text: string, excerpt = false) => {
    if (!pattern) return text;
    const parts = text.split(pattern);
    // A long leading context can push the entire hit outside a narrow card.
    if (excerpt && parts.length > 1 && parts[0].length > 14) {
      parts[0] = "…" + parts[0].slice(-14).replace(/^\S+\s+/u, "");
    }
    return parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
  };
}

function drag(file: GalleryFile) {
  return {
    draggable: true,
    onDragStart(e: DragEvent) {
      e.dataTransfer.setData(DRAG_TYPE, file.id);
      e.dataTransfer.effectAllowed = "copy";
    },
  };
}

function fileLabel(
  file: BrowserFile,
  props: BrowserProps,
  highlight: ReturnType<typeof highlighter>,
) {
  const { now, folders = [], view, query, onDetails } = props;
  const folder =
    file.vaultDir === ""
      ? "Top of the vault"
      : (file.vaultDir ??
        (file.folders.length ? folderPath(file.folders[0], folders) : ""));
  const date = shortDate(dateOf(file), now);
  const size = sizeText(file.size);
  const sharing = sharingText(file);
  const access =
    file.sharing === "unknown"
      ? "Unknown"
      : file.sharing === "private"
        ? "Private"
        : "Shared";
  const icon =
    access === "Unknown" ? "info" : access === "Private" ? "private" : "shared";
  const ext = /^.+(\.[\p{L}\d_-]{1,16})$/u.exec(file.name)?.[1] ?? "";
  const name = ext ? file.name.slice(0, -ext.length) : file.name;
  const excerpt = query.trim() && file.excerpt;
  const focus = view === "focus";
  const directory = folder && (
    <span className={s.folder} title={folder}>
      <Icon name="folder" />
      <span dir="auto">{folder}</span>
    </span>
  );
  const accessLabel = (
    <span title={sharing} className={s.access}>
      <Icon name={icon} />
      <span>{access}</span>
    </span>
  );
  const byline = [size, date].filter(Boolean).join(" · ");
  return {
    description: [folder, size, date, sharing, excerpt]
      .filter(Boolean)
      .join(" · "),
    title: (
      <>
        <span className={s.title} dir="auto" title={file.name}>
          <span className={s.stem}>{highlight(name)}</span>
          {!focus && <span className={s.extension}>{highlight(ext)}</span>}
        </span>
        {focus && ext && <span className={s.badge}>{ext.slice(1)}</span>}
      </>
    ),
    metadata: (
      <span className={s.metadata}>
        {view === "grid" ? accessLabel : directory}
        {byline && <span>{byline}</span>}
        {view === "grid" ? directory : accessLabel}
      </span>
    ),
    snippet: excerpt && (
      <span className={s.snippet} title={excerpt}>
        <small>
          {file.textStatus === "partial" ? "Partial text" : "In file"}
        </small>
        {highlight(excerpt, true)}
      </span>
    ),
    columns: view === "list" && (
      <>
        <span title={folder} dir="auto">
          {folder || "—"}
        </span>
        <span>{size || "—"}</span>
        <span>{date || "—"}</span>
        <span title={sharing} className={s.access}>
          <Icon name={icon} />
          {access}
        </span>
      </>
    ),
    details: (
      <button
        type="button"
        className={s.details}
        aria-label={`Details for ${file.name}`}
        title="File details"
        onClick={() => onDetails(file.id)}
      >
        {focus ? <Icon name="info" /> : <More />}
      </button>
    ),
  };
}

function shortcut(
  e: KeyboardEvent,
  index: number,
  count: number,
  grid = false,
) {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)
    return null;
  // Ask the laid-out grid so an open details panel or resized window changes the step too.
  const columns =
    grid && (e.key === "ArrowUp" || e.key === "ArrowDown")
      ? getComputedStyle(e.currentTarget).gridTemplateColumns.split(" ").length
      : 1;
  const next = keyIndex(e.key, index, count, columns);
  if (next !== null) e.preventDefault();
  return next;
}

export function GalleryBrowser(props: BrowserProps) {
  const { view, files, selected, onSelect, onOpen } = props;
  if (!files.length) return null;
  if (view === "focus") return <Focus {...props} />;
  const highlight = highlighter(props.query);
  const list = view === "list";
  return (
    <div className={s.collection}>
      {list && (
        <div className={s.head} aria-hidden="true">
          <span>Name</span>
          <span>Folder</span>
          <span>Size</span>
          <span>Modified</span>
          <span>Access</span>
        </div>
      )}
      <ul
        role="list"
        aria-label="Files"
        className={list ? s.list : s.grid}
        onKeyDown={(e) => {
          const item = (e.target as HTMLElement).closest("li");
          if (!item) return;
          const next = shortcut(
            e,
            Number(item.dataset.index),
            files.length,
            !list,
          );
          if (next === null) return;
          onSelect(files[next].id);
          e.currentTarget.children[next]
            ?.querySelector<HTMLElement>("[data-file]")
            ?.focus();
        }}
      >
        {files.map((file, i) => {
          const label = fileLabel(file, props, highlight);
          const current = file.id === selected;
          return (
            <li
              key={file.id}
              data-index={i}
              data-selected={current || undefined}
            >
              <button
                type="button"
                className={s.open}
                data-file={file.id}
                aria-label={file.name}
                aria-description={label.description}
                aria-current={current || undefined}
                {...drag(file)}
                onClick={() => onOpen(file.id)}
              >
                <span className={s.cover}>
                  <Preview file={file} />
                </span>
                <span className={s.label}>
                  {label.title}
                  {list && (
                    <span className={s.owner}>
                      {[file.owner, KIND_LABEL[file.kind]]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                  {label.metadata}
                  {label.snippet}
                </span>
                {label.columns}
              </button>
              {label.details}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Focus(props: BrowserProps) {
  const { files, selected, onOpen, onSelect } = props;
  const index = Math.max(
    0,
    files.findIndex((f) => f.id === selected),
  );
  const file = files[index];
  const label = fileLabel(file, props, highlighter(props.query));
  const count = files.length;
  const stage = useRef<HTMLDivElement>(null);
  const film = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const focusCover = useRef(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const [step] = useState(wheelStep);

  function select(target: number, keyboard = false) {
    if (target === index) return;
    focusCover.current =
      keyboard || !!track.current?.contains(document.activeElement);
    onSelect(files[target].id);
  }

  function move(by: number) {
    select((index + by + count) % count);
  }

  useLayoutEffect(() => {
    if (focusCover.current) {
      track.current
        ?.querySelector<HTMLButtonElement>("[data-file]")
        ?.focus({ preventScroll: true });
      focusCover.current = false;
    }
    const strip = film.current!;
    const mini = strip.querySelector<HTMLElement>('[aria-current="true"]')!;
    strip.scrollTo({
      left: mini.offsetLeft + (mini.offsetWidth - strip.clientWidth) / 2,
    });
  }, [index, count]);

  useEffect(() => {
    if (count < 2) return;
    const el = stage.current!;
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (horizontal && film.current?.contains(e.target as Node)) return;
      e.preventDefault();
      const delta = (horizontal ? e.deltaX : e.deltaY) * (e.deltaMode ? 20 : 1);
      const by = step(delta, e.timeStamp);
      if (by) move(by);
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  });

  // The cover fan wraps, the strip shows a continuous slice of the loaded order.
  const offsets = [-2, -1, 0, 1, 2].filter(
    (d) =>
      Math.abs(d) < count / 2 ||
      (Math.abs(d) === count / 2 && index + d >= 0 && index + d < count),
  );
  const start = Math.max(0, Math.min(index - 10, count - 21));
  return (
    <div
      className={s.stage}
      role="group"
      aria-label="Files in focus"
      ref={stage}
      onKeyDown={(e) => {
        const next = shortcut(e, index, count);
        if (next !== null) select(next, true);
        if (e.key === "Enter" && film.current?.contains(e.target as Node)) {
          e.preventDefault();
          onOpen(file.id);
        }
      }}
    >
      <div
        ref={track}
        className={s.track}
        onPointerDown={(e) => {
          swiped.current = false;
          touch.current =
            e.isPrimary && e.pointerType !== "mouse"
              ? { x: e.clientX, y: e.clientY }
              : null;
        }}
        onPointerCancel={() => {
          touch.current = null;
        }}
        onPointerUp={(e) => {
          const from = touch.current;
          touch.current = null;
          if (!from) return;
          const x = from.x - e.clientX;
          if (Math.abs(x) > Math.max(38, Math.abs(from.y - e.clientY))) {
            swiped.current = true;
            move(Math.sign(x));
          }
        }}
        onClickCapture={(e) => {
          if (swiped.current && e.detail) e.stopPropagation();
        }}
      >
        {offsets.map((d) => {
          const target = (index + d + count) % count;
          const cover = files[target];
          return (
            <button
              type="button"
              key={cover.id}
              className={s.poster}
              data-offset={d}
              data-file={d === 0 ? cover.id : undefined}
              tabIndex={d === 0 ? 0 : -1}
              title={cover.name}
              aria-label={d === 0 ? cover.name : `Select ${cover.name}`}
              aria-description={d === 0 ? label.description : undefined}
              {...drag(cover)}
              onClick={() => (d === 0 ? onOpen(cover.id) : select(target))}
            >
              <Preview file={cover} large={d === 0} />
              {d === 0 && (
                <span className={s.hint}>
                  <Icon name="expand" />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className={s.caption}>
        <div className={s.nameRow}>
          {label.title}
          {label.details}
        </div>
        {label.metadata}
        {label.snippet}
      </div>
      <div className={s.controls}>
        <button
          type="button"
          className={s.arrow}
          aria-label="Previous file"
          disabled={count < 2}
          onClick={() => move(-1)}
        >
          <Chevron back />
        </button>
        <div ref={film} className={s.film} role="group" aria-label="Thumbnails">
          {files.slice(start, start + 21).map((thumb, i) => (
            <button
              type="button"
              key={thumb.id}
              className={s.mini}
              title={thumb.name}
              aria-label={`Show ${thumb.name}`}
              tabIndex={thumb.id === file.id ? 0 : -1}
              aria-current={thumb.id === file.id || undefined}
              onClick={() => select(start + i)}
            >
              <span className={s.cover}>
                <Preview file={thumb} />
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className={s.arrow}
          aria-label="Next file"
          disabled={count < 2}
          onClick={() => move(1)}
        >
          <Chevron />
        </button>
      </div>
      <div className={s.counter} role="status">
        <span className={s.srOnly}>{file.name} </span>
        <strong>{String(index + 1).padStart(2, "0")}</strong> /{" "}
        {String(count).padStart(2, "0")}
      </div>
    </div>
  );
}
