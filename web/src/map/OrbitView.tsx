import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { orbitGraph, orbitPage } from "./orbit";
import type { MapModel, ModelNode } from "./types";
import s from "./orbit.module.css";

// The same fine scale along each ellipse as on the instrument rim.
const Track = memo(function Track({ rx, ry }: { rx: number; ry: number }) {
  let ticks = "";
  for (let i = 0; i < 180; i++) {
    const a = (i * Math.PI) / 90;
    const x = Math.cos(a),
      y = Math.sin(a);
    const len = i % 6 ? 3 : 8;
    ticks += "M" + rx * x + " " + ry * y + "l" + len * x + " " + len * y;
  }
  return (
    <>
      <ellipse rx={rx} ry={ry} />
      <path d={ticks} strokeWidth={0.7} />
    </>
  );
});

type Visit = { from: string; via?: string; to: string; page: number };

export function OrbitView({
  model,
  lit,
  sel,
  onSelect,
  onPick,
}: {
  model: MapModel;
  lit: boolean[];
  sel: number | null;
  onSelect: (i: number) => void;
  onPick: (i: number) => void;
}) {
  const [two, setTwo] = useState(true);
  const [requested, setPage] = useState(0);
  const [history, setHistory] = useState<Visit[]>([]);
  const [hot, setHot] = useState<ModelNode | null>(null);
  const [size, setSize] = useState({ width: 280, height: 230 });
  const chart = useRef<HTMLDivElement>(null);
  const seedButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(chart.current!);
    return () => observer.disconnect();
  }, []);

  const graph = useMemo(() => orbitGraph(model, lit, sel), [model, lit, sel]);
  const layout = useMemo(
    () => graph && orbitPage(graph, size.width, size.height, two, requested),
    [graph, size, two, requested],
  );
  const center = graph?.center;
  const active = layout?.points.find((p) => p.node === hot);
  const highlighted = (n: ModelNode) =>
    n === active?.node || n === active?.parent;
  // Recover visits by id after a refresh. A hidden or removed note ends the trail.
  const last = history.at(-1);
  const findVisible = (id: string) =>
    model.nodes.find(
      (n) => n.id === id && n.kind === "note" && !n.locked && lit[n.i],
    );
  const prev =
    last && last.to === center?.id ? findVisible(last.from) : undefined;
  const via = prev && last?.via ? findVisible(last.via) : undefined;
  const canGoBack =
    !!prev &&
    !!center &&
    !!last &&
    (last.via
      ? !!via && prev.nb.includes(via.i) && via.nb.includes(center.i)
      : prev.nb.includes(center.i));
  const trail = active
    ? [center, active.parent === center ? null : active.parent, active.node]
    : canGoBack
      ? [prev, via, center]
      : null;
  const count = graph?.direct.length ?? 0;
  const countLabel = `${count} direct ${count === 1 ? "link" : "links"}`;
  const status = !count
    ? "No linked notes in this view."
    : two
      ? "Inner orbit · Direct links   /   Outer orbit · One note in between"
      : "Direct links only";
  function navigate(node: ModelNode, visits: Visit[], page: number) {
    setHistory(visits);
    setHot(null);
    setPage(page);
    onSelect(node.i);
    seedButton.current?.focus({ preventScroll: true });
  }

  return (
    <section className={s.orbit} aria-label="Orbit" data-map-overlay="">
      <div className={s.head}>
        <div>
          <h2>Linked notes</h2>
          <p>Pick a note to follow its links.</p>
        </div>
        <div className={s.modes} role="group" aria-label="Link distance">
          {[false, true].map((mode) => (
            <button
              type="button"
              key={String(mode)}
              aria-pressed={two === mode}
              onClick={() => {
                setTwo(mode);
                setPage(0);
                setHot(null);
              }}
            >
              {mode ? "Two hops" : "Direct"}
            </button>
          ))}
        </div>
      </div>
      <div className={s.chart} ref={chart}>
        {layout && graph && center ? (
          <>
            <svg aria-hidden="true" className={s.dial}>
              <g transform={`translate(${size.width / 2} ${size.height / 2})`}>
                <Track rx={layout.rx} ry={layout.ry} />
                {two && (
                  <Track
                    rx={layout.rx * layout.innerScale}
                    ry={layout.ry * layout.innerScale}
                  />
                )}
                {layout.points.map((p) => {
                  const source =
                    p.parent === center
                      ? layout.seed
                      : layout.points.find((q) => q.node === p.parent)!;
                  return (
                    <line
                      key={p.node.i}
                      x1={source.x}
                      y1={source.y}
                      x2={p.x}
                      y2={p.y}
                      className={
                        highlighted(p.node)
                          ? s.active
                          : p.parent === center
                            ? s.spoke
                            : s.link
                      }
                    />
                  );
                })}
              </g>
            </svg>
            <button
              type="button"
              ref={seedButton}
              className={s.seed}
              data-orbit-center=""
              style={{ width: layout.seed.w, height: layout.seed.h }}
              aria-label={`Show ${center.title} in Rings, ${countLabel}`}
              title={`${center.title} · Show in Rings`}
              onClick={() => onPick(center.i)}
            >
              <small>{center.folder || model.topics[center.topic]?.name}</small>
              <strong>{center.title}</strong>
              <small>{countLabel}</small>
            </button>
            {layout.points.map(({ node, parent, x, y, w, h }) => {
              const direct = parent === center;
              const label =
                node.title +
                (direct ? " · Direct link" : " · Via " + parent.title);
              return (
                <button
                  key={node.i}
                  type="button"
                  className={s.node}
                  data-orbit-depth={direct ? 1 : 2}
                  data-active={highlighted(node)}
                  style={{
                    left: size.width / 2 + x,
                    top: size.height / 2 + y,
                    maxWidth: w,
                    height: h,
                  }}
                  title={label}
                  aria-label={label}
                  onPointerEnter={() => setHot(node)}
                  onPointerLeave={() => setHot(null)}
                  onFocus={() => setHot(node)}
                  onBlur={() => setHot(null)}
                  onClick={() =>
                    navigate(
                      node,
                      [
                        ...(canGoBack ? history : []),
                        {
                          from: center.id!,
                          via: direct ? undefined : parent.id!,
                          to: node.id!,
                          page: layout.page,
                        },
                      ],
                      0,
                    )
                  }
                >
                  <span>{node.title}</span>
                </button>
              );
            })}
          </>
        ) : (
          <p role="status">No readable notes in this view.</p>
        )}
      </div>
      {layout && center && (
        <div className={s.foot}>
          <button
            type="button"
            aria-label="Back"
            disabled={!canGoBack}
            onClick={() => {
              if (prev && last) navigate(prev, history.slice(0, -1), last.page);
            }}
          >
            ← Back
          </button>
          <span className={s.trail} aria-live="polite">
            {trail
              ? trail
                  .filter(Boolean)
                  .map((n) => n!.title)
                  .join(" → ")
              : status}
          </span>
          {layout.pages > 1 && (
            <div className={s.pages}>
              <button
                type="button"
                aria-label="Previous links"
                aria-disabled={!layout.page}
                onClick={() => {
                  if (layout.page > 0) setPage(layout.page - 1);
                }}
              >
                ‹
              </button>
              <span aria-live="polite">
                {layout.page + 1} / {layout.pages}
              </span>
              <button
                type="button"
                aria-label="Next links"
                aria-disabled={layout.page + 1 === layout.pages}
                onClick={() => {
                  if (layout.page + 1 < layout.pages) setPage(layout.page + 1);
                }}
              >
                ›
              </button>
            </div>
          )}
          <button
            type="button"
            aria-label="Show in Rings"
            onClick={() => onPick(center.i)}
          >
            Show in Rings ↗
          </button>
        </div>
      )}
    </section>
  );
}
