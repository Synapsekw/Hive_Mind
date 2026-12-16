// Session groups share the same single-click viewer and details action as the other layouts.

import { fileDate } from "./text";
import { SharingMark, More } from "./icons";
import { kindLabel } from "./kind";
import { FileCover } from "./preview/FileCover";
import { sharingText, sizeText } from "./text";
import type { GalleryFile } from "./types";
import s from "./gallery.module.css";

/** What a dragged card carries: the file's id, nothing else. */
export const DRAG_TYPE = "application/x-hive-file";

/** A sheet of paper with a folded corner, carrying the type as a label ("PDF", "PPTX"). */
export function Sheet({ file }: { file: Pick<GalleryFile, "name" | "kind"> }) {
  return (
    <span aria-hidden="true" className={s.sheet}>
      <span className={s.sheetLabel}>{kindLabel(file.kind, file.name)}</span>
    </span>
  );
}

/** The thumbnail, a PDF's first page, or the type tile; for the card and, larger, the panel. */
export function Preview({
  file,
  large = false,
}: {
  file: GalleryFile;
  large?: boolean;
}) {
  return (
    <span className={s.tile} data-large={large || undefined}>
      <FileCover file={file} large={large} />
    </span>
  );
}

export function FileCard({
  file,
  selected,
  localDates,
  onSelect,
  onOpen,
  now,
}: {
  file: GalleryFile;
  selected: boolean;
  /** The screen's clock, so server and client write the same date. */
  now: number;
  localDates?: boolean;
  onSelect: () => void;
  /** Opens the viewer; absent when the file has none. */
  onOpen?: () => void;
}) {
  const line = [
    sizeText(file.size),
    fileDate(file, now, localDates ?? false),
    sharingText(file),
  ].filter(Boolean);
  return (
    <li className={s.cell}>
      <button
        type="button"
        className={s.card}
        data-file={file.id}
        aria-pressed={selected}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_TYPE, file.id);
          e.dataTransfer.effectAllowed = "copy";
        }}
        onClick={onOpen ?? onSelect}
      >
        <Preview file={file} />
        <span className={s.name} dir="auto" title={file.name}>
          {file.name}
        </span>
        <span className={s.sharing}>
          <SharingMark file={file} />
          {/* On a narrow card the end of the line is cut: the whole of it shows on hover. */}
          <span className={s.sharingText} title={line.join(" · ")}>
            {line.join(" · ")}
          </span>
        </span>
      </button>
      <button
        type="button"
        aria-label={`Details for ${file.name}`}
        className={s.sessionDetails}
        onClick={onSelect}
      >
        <More />
      </button>
    </li>
  );
}
