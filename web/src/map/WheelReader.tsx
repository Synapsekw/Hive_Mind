import Link from "next/link";
import dynamic from "next/dynamic";
import { openNote } from "../app/vault/actions";
import { SAMPLES } from "../app/dev/gallery/samples";
import { downloadFile, openFile } from "../app/gallery/actions";
import { useDownload } from "../gallery/useDownload";
import { useEffect, useRef, useState, type RefObject } from "react";
import { quietTarget } from "../shell/FoldProvider";
import { agoWords } from "./ago";
import { hitReader, type ReaderFrame } from "./drawReader";
import type { CameraApi } from "./MapCanvas";
import type { MapModel } from "./types";
import { stepWheel, wheelGesture } from "./wheel";
import s from "./map.module.css";

const FileStage = dynamic(
  () => import("../gallery/Viewer").then((m) => m.Stage),
  {
    loading: () => <p role="status">Opening file…</p>,
  },
);
const Markdown = dynamic(() =>
  import("../vault/Markdown").then((m) => m.Markdown),
);

export function WheelReader({
  opened,
  setOpened,
  reader,
  model,
  now,
  camera,
  onChoose,
  group,
  expanded,
  onExpand,
  demo,
  full,
}: {
  full: boolean;
  demo: boolean;
  reader: ReaderFrame;
  model: MapModel;
  now: number;
  camera: RefObject<CameraApi | null>;
  onChoose: (i: number) => void;
  opened: string | null;
  setOpened: (s: string | null) => void;
  group: string;
  expanded: boolean;
  onExpand: () => void;
}) {
  const readButton = useRef<HTMLButtonElement>(null);
  const overlay = useRef<HTMLElement>(null);
  const [byGroup, setByGroup] = useState(false);
  const { items, at } = reader;
  const slot = items[at],
    node = slot && model.nodes[slot.i];
  const file = node?.kind === "file";
  const openLabel = file ? "Open file" : "Read note";
  const itemKey =
    node?.id && !node.locked && (node.kind === "note" || file)
      ? node.kind + ":" + node.id
      : null;
  const reading = itemKey !== null && opened === itemKey;
  useEffect(() => {
    if (opened !== null && !reading) setOpened(null);
  }, [opened, reading, setOpened]);
  const close = () => {
    setOpened(null);
    readButton.current?.focus();
  };
  const grouped = !!slot && slot.count !== items.length;
  const jump = grouped && byGroup;
  const index = useRef(at);
  index.current = at;
  const move = (steps: number, by = jump) => {
    const next = stepWheel(items, index.current, steps, by);
    if (items[next] && next !== index.current) {
      index.current = next;
      onChoose(items[next].i);
    }
  };
  const step = useRef(move);
  step.current = move;
  useEffect(() => {
    const el = overlay.current;
    if (!el) return;
    let gesture: ReturnType<typeof wheelGesture> | null = null;
    const wheel = (e: WheelEvent) => {
      if (e.target instanceof Element && e.target.closest("[data-note-text]"))
        return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        camera.current?.zoomBy(Math.exp(-e.deltaY * 0.01));
        return;
      }
      const dy =
        (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) *
        (e.deltaMode === 1 ? 26 : e.deltaMode === 2 ? 360 : 1);
      if (!dy) return;
      gesture = wheelGesture(gesture, dy, performance.now(), jump);
      if (gesture.steps) step.current(gesture.steps);
    };
    const key = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        quietTarget(e.target)
      )
        return;
      if (reading && e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.target instanceof Element && e.target.closest("[data-note-text]"))
        return;
      const back = e.key === "ArrowUp" || e.key === "ArrowLeft";
      if (!back && e.key !== "ArrowDown" && e.key !== "ArrowRight") return;
      e.preventDefault();
      step.current(back ? -1 : 1);
    };
    const fingers = new Map<number, number[]>();
    let last = 0,
      moved = false;
    const span = () => {
      const [a, b] = [...fingers.values()];
      return Math.hypot(a[0] - b[0], a[1] - b[1]);
    };
    const down = (e: PointerEvent) => {
      if (
        e.button !== 0 ||
        (e.target instanceof Element &&
          e.target.closest("button,a,[data-note-text]"))
      )
        return;
      el.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      last = e.clientY;
      moved = fingers.size > 1;
    };
    const drag = (e: PointerEvent) => {
      if (!fingers.has(e.pointerId)) return;
      const distance = fingers.size === 2 ? span() : 0;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (distance > 0) {
        camera.current?.zoomBy(span() / distance);
        return;
      }
      const delta = last - e.clientY;
      if (Math.abs(delta) > 4) moved = true;
      const unit = jump ? 70 : 26;
      const count = Math.trunc(delta / unit);
      if (count) {
        step.current(count);
        last -= count * unit;
      }
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId)) return;
      if (fingers.size) {
        last = [...fingers.values()][0][1];
        return;
      }
      if (moved || e.type !== "pointerup") return;
      const rect = el.getBoundingClientRect();
      const d = hitReader(
        e.clientX - rect.x,
        e.clientY - rect.y,
        rect.width,
        rect.height,
        camera.current?.k() ?? 2,
      );
      if (d !== null && Math.abs(d) <= Math.floor(items.length / 2))
        step.current(d, false);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    document.addEventListener("keydown", key);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", drag);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("wheel", wheel);
      document.removeEventListener("keydown", key);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", drag);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, [camera, jump, items.length, reading]);
  const kind = group === "Folder" ? "folder" : "group";
  return (
    <section
      aria-label="Browse ring"
      data-map-overlay=""
      className={s.reader}
      ref={overlay}
    >
      <div className={s.readTools}>
        {full && (
          <button
            className={s.activityToggle}
            onClick={() => camera.current?.fitView()}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path d="M8 3H3v5m9-5h5v5m0 4v5h-5M3 12v5h5" />
            </svg>
            Fit
          </button>
        )}
        {grouped && (
          <div className={s.segment} role="group" aria-label="Scroll by">
            <button aria-pressed={!jump} onClick={() => setByGroup(false)}>
              By note
            </button>
            <button aria-pressed={jump} onClick={() => setByGroup(true)}>
              By {kind}
            </button>
          </div>
        )}
        {!full && (
          <button
            className={s.activityToggle}
            onClick={onExpand}
            aria-expanded={expanded}
            aria-controls="hv-panels"
          >
            {expanded ? "Less activity" : "More activity"}
          </button>
        )}
      </div>
      {node ? (
        <div className={s.readout} data-open={reading ? "" : undefined}>
          <div aria-live="polite" aria-atomic="true">
            <span data-wheel-group="" className={s.eyebrow}>
              {model.topics[slot.group]?.name}{" "}
              <span>
                {slot.rank} of {slot.count}
              </span>
            </span>
            <h2 title={node.title}>{node.title}</h2>
            <p>
              {model.members.find((m) => m.id === node.member)?.name}
              {node.updatedAt
                ? " · Updated " + agoWords(now - node.updatedAt)
                : ""}
            </p>
          </div>
          {reading && node.id && (
            <section
              key={itemKey + ":" + node.updatedAt}
              aria-label={file ? "File contents" : "Note contents"}
              data-note-text=""
              ref={focusContents}
              tabIndex={0}
              className={file ? s.fileStage : s.noteText}
            >
              {file ? (
                <FileBody
                  id={node.id}
                  name={node.title}
                  folder={node.folder}
                  demo={demo}
                />
              ) : (
                <NoteBody id={node.id} demo={demo} folder={node.folder} />
              )}
            </section>
          )}
          <div className={s.readActions}>
            {items.length > 1 && (
              <>
                <button
                  aria-label={"Previous " + (jump ? kind : "item")}
                  onClick={() => move(-1)}
                >
                  ↑
                </button>
                <button
                  aria-label={"Next " + (jump ? kind : "item")}
                  onClick={() => move(1)}
                >
                  ↓
                </button>
              </>
            )}
            {itemKey && node.id && (
              <>
                <button
                  ref={readButton}
                  aria-expanded={reading}
                  onClick={() => (reading ? close() : setOpened(itemKey))}
                >
                  {reading ? "Close " + node.kind : openLabel}
                </button>
                {reading && !demo && file && (
                  <Download key={node.id} id={node.id} />
                )}
                {reading && !demo && !file && (
                  <Link
                    className={s.primaryLink}
                    prefetch={false}
                    href={"/vault?note=" + encodeURIComponent(node.id)}
                  >
                    Open in vault ↗
                  </Link>
                )}
              </>
            )}
          </div>
          {!reading && items.length > 1 && (
            <small>Scroll or drag to turn the ring</small>
          )}
        </div>
      ) : (
        <div className={s.readout}>
          <h2>No readable items</h2>
          <p>Fit the map or adjust the filters.</p>
        </div>
      )}
    </section>
  );
}

function focusContents(el: HTMLElement | null) {
  el?.focus({ preventScroll: true });
}

function Download({ id }: { id: string }) {
  const download = useDownload(downloadFile, id);
  const [failed, setFailed] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={async () => setFailed(!(await download()))}
      >
        Download
      </button>
      {failed && <span role="alert">Couldn’t download the file.</span>}
    </>
  );
}

export function FileBody({
  id,
  name,
  folder,
  demo,
}: {
  id: string;
  name: string;
  folder?: string;
  demo: boolean;
}) {
  // Only fixture names choose sample content. For real files openFile returns the
  // stored kind after a fresh database read with the member's session.
  const sample = demo && (
    <strong>
      Sample file · {folder} / {name}
    </strong>
  );
  if (demo && !/\.pdf\b/i.test(name)) {
    const excerpts: Record<string, string> = {
      Proposal:
        "We propose two site visits, followed by a review with the operations team. The handover includes annotated photos and a list of open items.",
      Deck: "Slide 1 · Project update. The team has completed the first site visit. Next up is a review of the access plan with the site manager.",
      "Rate card":
        "Site survey · AED 1,200 per day. Photo review · AED 300 per set. Travel is billed separately.",
    };
    return (
      <>
        {sample}
        <p>
          {excerpts[name.split(".")[0]] ??
            "The project team is reviewing this document."}
        </p>
      </>
    );
  }
  return (
    <>
      {sample}
      <div className={s.filePreview}>
        <FileStage
          fitWidth
          file={{ id, name }}
          openFile={
            demo ? async () => ({ kind: "pdf", url: SAMPLES.pdf }) : openFile
          }
        />
      </div>
    </>
  );
}

// Mounted for a single explicit read. Remounting on note or version change
// discards the previous body immediately, even if its request is still pending.
export function NoteBody({
  id,
  demo,
  folder,
}: {
  id: string;
  demo: boolean;
  folder?: string;
}) {
  const [attempt, retry] = useState(0);
  const [failure, fail] = useState(false);
  const [result, setResult] = useState<{ body: string; cut: boolean } | null>();
  useEffect(() => {
    if (demo) return;
    let active = true;
    setResult(undefined);
    fail(false);
    openNote(id).then(
      (res) => {
        if (!active) return;
        fail(!res.ok);
        const note = res.ok && res.open;
        setResult(
          note && "body" in note && note.note.id === id
            ? { body: note.body, cut: note.cut }
            : null,
        );
      },
      () => {
        if (active) {
          fail(true);
          setResult(null);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [id, demo, attempt]);
  return (
    <>
      {demo ? (
        <>
          <strong>Sample note · {folder}</strong>
          <p>
            We reviewed the site visit with the operations team. The next survey
            will cover the north access road and the two towers beside the main
            gate.
          </p>
          <p>
            Before the visit, confirm the access window with the site manager
            and send the updated checklist to the crew.
          </p>
        </>
      ) : result === undefined ? (
        <p role="status">Opening note…</p>
      ) : !result ? (
        <p role="status">
          {failure ? (
            <>
              Couldn’t load the note.{" "}
              <button onClick={() => retry((n) => n + 1)}>Retry</button>
            </>
          ) : (
            "This note is unavailable."
          )}
        </p>
      ) : (
        <>
          {result.body ? (
            <Markdown body={result.body} />
          ) : (
            <p>This note is empty.</p>
          )}
          {result.cut && <p>Showing a shortened preview.</p>}
        </>
      )}
    </>
  );
}
