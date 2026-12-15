import Link from "next/link";
import dynamic from "next/dynamic";
import { openNote } from "../app/vault/actions";
const Markdown = dynamic(() =>
  import("../vault/Markdown").then((m) => m.Markdown),
);
import { useEffect, useRef, useState, type RefObject } from "react";
import { quietTarget } from "../shell/FoldProvider";
import { agoWords } from "./ago";
import { hitReader, type ReaderFrame } from "./drawReader";
import type { CameraApi } from "./MapCanvas";
import type { MapModel } from "./types";
import { stepWheel, wheelGesture } from "./wheel";
import s from "./map.module.css";

export function WheelReader({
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
  group: string;
  expanded: boolean;
  onExpand: () => void;
}) {
  const [opened, setOpened] = useState<string | null>(null);
  const readButton = useRef<HTMLButtonElement>(null);
  const overlay = useRef<HTMLElement>(null);
  const [byGroup, setByGroup] = useState(false);
  const { items, at } = reader;
  const slot = items[at],
    node = slot && model.nodes[slot.i];
  const reading =
    !!node &&
    !node.locked &&
    node.kind === "note" &&
    node.id !== null &&
    opened === node.id;
  if (opened !== null && !reading) setOpened(null);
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
          {reading && (
            <NoteBody
              key={node.id + ":" + node.updatedAt}
              id={node.id!}
              demo={demo}
              folder={node.folder}
            />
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
            {node.kind === "note" && !node.locked && node.id && (
              <>
                <button
                  ref={readButton}
                  aria-expanded={reading}
                  onClick={() => (reading ? close() : setOpened(node.id))}
                >
                  {reading ? "Close note" : "Read note"}
                </button>
                {reading && !demo && (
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

// Mounted for a single explicit read. Remounting on note or version change
// discards the previous body immediately, even if its request is still pending.
function NoteBody({
  id,
  demo,
  folder,
}: {
  id: string;
  demo: boolean;
  folder?: string;
}) {
  const [result, setResult] = useState<{ body: string; cut: boolean } | null>();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    if (demo) return;
    let active = true;
    openNote(id).then(
      (res) => {
        if (!active) return;
        const note = res.ok && res.open;
        setResult(
          note && "body" in note && note.note.id === id
            ? { body: note.body, cut: note.cut }
            : null,
        );
      },
      () => {
        if (active) setResult(null);
      },
    );
    return () => {
      active = false;
    };
  }, [id, demo]);
  return (
    <section
      role="region"
      aria-label="Note contents"
      data-note-text=""
      ref={ref}
      tabIndex={0}
      className={s.noteText}
    >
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
        <p role="status">This note is unavailable.</p>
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
    </section>
  );
}
