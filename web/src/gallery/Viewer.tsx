"use client";

// The full-window viewer. It shows one file of the current view and moves through that view
// with the arrows. Opening supported content asks the server for a fresh link, and an answer
// for a file that is no longer on screen is dropped. What the link holds is never run as a page
// of ours:
//   - an image is only ever the source of an <img>, which draws pixels and runs nothing;
//   - a PDF, text or CSV file is fetched through `fetchChecked`, which refuses bytes that are not
//     what they claim; a PDF is drawn by pdf.js into canvases (no scripts, no annotation layer)
//     and text and CSV cells are text nodes, never HTML;
//   - a web page is fetched through `fetchChecked` and shown in a frame sandboxed to
//     `allow-scripts` from text (srcdoc), so it runs in an opaque origin of its own;
//   - video and audio play from their signed link in the browser's own <video>/<audio>;
//   - an Office file shows its PDF copy or a limited, static text or table preview.
// Anything else, and anything that fails those checks, shows its file summary and Download.
import { useEffect, useRef, useState } from "react";
import { Chevron, Cross } from "./icons";
import { FileSummary } from "./preview/FileCover";
import {
  SourceView,
  readSource,
  type SourcePreview,
} from "./preview/SourceView";
import { viewable } from "./filters";
import { canPreviewSource, kindLabel, TEXT_VIEW_MAX } from "./kind";
import { CsvView } from "./preview/CsvView";
import { fetchChecked } from "./preview/fetchChecked";
import { MediaView } from "./preview/MediaView";
import { PdfView } from "./preview/PdfView";
import { fetchPlan } from "./preview/plan";
import { TextView } from "./preview/TextView";
import { WebView } from "./preview/WebView";
import { sizeText, TOO_BIG } from "./text";
import type { GalleryFile, OpenLink, ViewerProps } from "./types";
import { useDownload } from "./useDownload";
import s from "./gallery.module.css";
import p from "./preview/preview.module.css";

// The map has just the name and id. Only the server can supply the preview kind there.
type StageFile = Pick<GalleryFile, "id" | "name"> &
  Partial<
    Pick<
      GalleryFile,
      "kind" | "size" | "preview" | "owner" | "note" | "excerpt" | "vaultDir"
    >
  >;

/** The file as the gallery lists it, with what the map leaves out taken from the link. */
const listed = (f: StageFile, kind: GalleryFile["kind"]): GalleryFile =>
  ({ size: 0, preview: null, ...f, kind }) as GalleryFile;

type Shown =
  | { phase: "opening" }
  | { phase: "image"; url: string }
  | { phase: "pdf"; blob: Blob }
  | { phase: "text"; blob: Blob; truncated: boolean }
  | { phase: "csv"; blob: Blob; truncated: boolean }
  | { phase: "source"; source: SourcePreview }
  | { phase: "web"; html: string }
  | { phase: "media"; url: string; kind: "video" | "audio" }
  /** Past what the viewer draws (a page over 60 MB, a PDF copy over 25 MB). */
  | { phase: "big" }
  /** The server gave no link. */
  | { phase: "refused" }
  /** No preview for this kind, or the bytes failed the checks. */
  | { phase: "tile" };

function Tile({
  file,
  text,
  download,
}: {
  file: StageFile;
  text: string;
  download?: () => Promise<boolean>;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={p.summary}>
      <FileSummary file={file} />
      <p role="status" className={s.insteadText}>
        {text}
      </p>
      {download && (
        <button
          type="button"
          className={s.secondary}
          onClick={async () => setFailed(!(await download()))}
        >
          Download
        </button>
      )}
      {failed && (
        <p role="alert" className={s.refused}>
          Couldn&apos;t download the file.
        </p>
      )}
    </div>
  );
}

/** One file on the stage. Keyed by the file, so each file starts from "opening". */
export function Stage({
  file,
  openFile: open,
  fitWidth,
  download,
}: {
  file: StageFile;
  openFile: ViewerProps["actions"]["openFile"];
  fitWidth?: boolean;
  download?: () => Promise<boolean>;
}) {
  // A file of unknown kind (from the map) is asked for; the link says what it is.
  const shows = file.kind === undefined || viewable(listed(file, file.kind));
  const [shown, setShown] = useState<Shown>(
    shows
      ? { phase: "opening" }
      : file.kind === "pdf" ||
          canPreviewSource({ kind: file.kind!, name: file.name })
        ? { phase: "big" }
        : { phase: "tile" },
  );
  const openFile = useRef(open);
  useEffect(() => {
    openFile.current = open;
  });

  useEffect(() => {
    if (!shows) return;
    let live = true;
    const abort = new AbortController();
    (async () => {
      let link: OpenLink | null = null;
      try {
        link = await openFile.current(file.id);
      } catch {
        link = null;
      }
      if (!live) return;
      if (!link) return setShown({ phase: "refused" });
      // The link must be for the kind the file is listed as; anything else is not drawn.
      if (file.kind !== undefined && link.kind !== file.kind)
        return setShown({ phase: "tile" });
      if (link.kind === "image")
        return setShown({ phase: "image", url: link.url });
      if (link.kind === "video" || link.kind === "audio")
        return setShown({ phase: "media", url: link.url, kind: link.kind });
      // What to fetch, and its cap, follow the file's kind and whether the link is its copy.
      const target = listed(file, file.kind ?? link.kind);
      const plan = fetchPlan(target, link);
      if (plan === null) return setShown({ phase: "tile" });
      if (plan === "too-big") return setShown({ phase: "big" });
      if (plan.as === "source") {
        const source = await readSource(
          target,
          link.url,
          plan.max,
          abort.signal,
        );
        if (live)
          setShown(source ? { phase: "source", source } : { phase: "tile" });
        return;
      }
      const got = await fetchChecked(link.url, plan.as, plan.max, abort.signal);
      if (!live) return;
      // Past its cap (a page, or an Office file's PDF copy, whose size only the bytes tell).
      if (!got.ok)
        return setShown(
          got.reason === "size" ? { phase: "big" } : { phase: "tile" },
        );
      if (plan.as === "web") {
        const html = await got.blob.text();
        if (live) setShown({ phase: "web", html });
        return;
      }
      if (plan.as === "text" || plan.as === "csv")
        return setShown({
          phase: plan.as,
          blob: got.blob,
          truncated: got.truncated,
        });
      setShown({ phase: plan.as, blob: got.blob });
    })().catch(() => {
      if (live) setShown({ phase: "tile" });
    });
    return () => {
      live = false;
      abort.abort();
    };
  }, [file.id, file.kind, file.name, file.size, file.preview, shows]);

  const fallback = (
    <Tile
      file={file}
      text={
        shows
          ? "Couldn’t preview this file. Download to open it."
          : "Download to open this file."
      }
      download={download}
    />
  );

  switch (shown.phase) {
    case "opening":
      return (
        <p role="status" className={s.stageNote}>
          Opening…
        </p>
      );
    case "refused":
      return (
        <Tile
          file={file}
          text={
            file.kind === undefined
              ? "Preview unavailable. Try downloading the file."
              : "Couldn't open the file."
          }
          download={download}
        />
      );
    case "tile":
      return fallback;
    case "source":
      return <SourceView name={file.name} source={shown.source} />;
    case "big":
      return <Tile file={file} text={TOO_BIG} download={download} />;
    case "web":
      return <WebView html={shown.html} name={file.name} />;
    case "media":
      return (
        <MediaView
          url={shown.url}
          kind={(file.kind ?? shown.kind) === "audio" ? "audio" : "video"}
          name={file.name}
          onFail={() => setShown({ phase: "tile" })}
          refresh={async () => {
            // A fresh link for the same file, of the kind it is listed as.
            const link = await openFile.current(file.id).catch(() => null);
            return link && link.kind === (file.kind ?? shown.kind)
              ? link.url
              : null;
          }}
        />
      );
    case "image":
      return (
        <img
          src={shown.url}
          alt={file.name}
          referrerPolicy="no-referrer"
          className={s.shot}
          onError={() => setShown({ phase: "tile" })}
        />
      );
    case "pdf":
      return (
        <PdfView
          fallback={fallback}
          blob={shown.blob}
          name={file.name}
          fitWidth={fitWidth}
        />
      );
    case "text":
      return (
        <TextView
          fallback={fallback}
          blob={shown.blob}
          name={file.name}
          truncated={shown.truncated || (file.size ?? 0) > TEXT_VIEW_MAX}
        />
      );
    case "csv":
      return (
        <CsvView
          cut={shown.truncated}
          fallback={fallback}
          blob={shown.blob}
          name={file.name}
        />
      );
  }
}

/** Where a key press should be left alone: typing in a field of the info strip or toolbar. */
function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return (
    !!el &&
    (el.isContentEditable ||
      el.tagName === "INPUT" ||
      el.tagName === "TEXTAREA" ||
      el.tagName === "SELECT")
  );
}

export function Viewer({
  files,
  index,
  actions,
  onMove,
  onClose,
  aside,
  toolbar,
}: ViewerProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const file = files[index];
  const first = index <= 0;
  const last = index >= files.length - 1;
  const download = useDownload(actions.downloadFile, file?.id ?? "");
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    close.current?.focus();
  }, []);

  // Keys are heard on the document, so they work wherever the focus is; the rest of the page is
  // inert while the viewer is open, and Tab turns round at either end of the dialog.
  const move = useRef<(to: number) => void>(() => {});
  useEffect(() => {
    move.current = (to: number) => {
      if (to >= 0 && to < files.length && to !== index) onMove(to);
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const box = dialog.current;
      if (!box || box.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        !typing(e.target)
      ) {
        e.preventDefault();
        move.current(index + (e.key === "ArrowLeft" ? -1 : 1));
      } else if (e.key === "Tab") {
        const stops = [
          ...box.querySelectorAll<HTMLElement>(
            'button, a[href], input, select, textarea, [tabindex="0"]',
          ),
        ].filter((el) => el.offsetParent !== null || el === close.current);
        if (stops.length === 0) return;
        const at = stops.indexOf(document.activeElement as HTMLElement);
        const edge = e.shiftKey ? 0 : stops.length - 1;
        if (at === -1 || at === edge) {
          e.preventDefault();
          stops[e.shiftKey ? stops.length - 1 : 0]!.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, index]);

  if (!file) return null;
  const meta = [
    kindLabel(file.kind, file.name),
    sizeText(file.size),
    `${index + 1} of ${files.length} in view`,
  ].filter((part) => part !== "");

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
      className={s.viewer}
    >
      <header className={s.viewerBar}>
        <div className={s.viewerTitle}>
          <h2 className={s.viewerName} dir="auto" title={file.name}>
            {file.name}
          </h2>
          <p className={s.viewerMeta}>
            <span>{meta.join(" · ")}</span>
          </p>
        </div>
        <div className={s.pager}>
          {/* aria-disabled, not disabled: the button keeps the focus at either end. */}
          <button
            type="button"
            className={s.icon}
            aria-label="Previous file"
            aria-disabled={first}
            onClick={() => move.current(index - 1)}
          >
            <Chevron back />
          </button>
          <span className={s.pagerCount} aria-hidden="true">
            {index + 1} / {files.length}
          </span>
          <button
            type="button"
            className={s.icon}
            aria-label="Next file"
            aria-disabled={last}
            onClick={() => move.current(index + 1)}
          >
            <Chevron />
          </button>
        </div>
        {toolbar}
        <button
          type="button"
          className={s.secondary}
          onClick={async () => setFailed((await download()) ? null : file.id)}
        >
          Download
        </button>
        <button
          ref={close}
          type="button"
          className={s.icon}
          aria-label="Close"
          onClick={() => onClose()}
        >
          <Cross />
        </button>
      </header>
      {failed === file.id && (
        <p role="alert" className={`${s.refused} ${p.barAlert}`}>
          Couldn&apos;t download the file.
        </p>
      )}
      <div className={p.body} data-aside={aside ? "" : undefined}>
        <div className={s.stage}>
          <Stage
            key={file.id}
            file={file}
            openFile={actions.openFile}
            download={download}
          />
        </div>
        {aside && <aside className={p.aside}>{aside}</aside>}
      </div>
    </div>
  );
}
