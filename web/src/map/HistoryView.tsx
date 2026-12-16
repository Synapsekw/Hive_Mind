import { useMemo, useRef, useState, type PointerEvent } from "react";
import {
  historyData,
  historyWindow,
  type HistoryRange,
  type HistoryRow,
} from "./history";
import type { MapModel, MapWrites } from "./types";
import s from "./HistoryView.module.css";

const dayLabel = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});
const monthLabel = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "short",
  year: "numeric",
});
const barCount = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const countOf = (n: number, name: string) =>
  `${n.toLocaleString("en-US")} ${name}${n === 1 ? "" : "s"}`;

export function HistoryView({
  model,
  writes,
  now,
  lit,
  onPick,
  initialDay,
  unavailable,
}: {
  model: MapModel;
  writes: MapWrites;
  unavailable?: boolean;
  now: number;
  lit: boolean[];
  onPick: (i: number) => void;
  initialDay?: string;
}) {
  const data = useMemo(
    () => historyData(model, writes, now, lit),
    [model, writes, now, lit],
  );
  const [choice, setChoice] = useState<{ range?: HistoryRange; key?: string }>({
    key: initialDay,
  });
  const { range, bars, selected, previous, next } = historyWindow(
    data,
    choice.range,
    choice.key,
  );
  const archive = range === "all";
  const today = data.days[27].key;
  const max = Math.max(1, ...bars.map((b) => b.total));
  const period = archive ? "month" : "day";
  const date = archive
    ? monthLabel.format(Date.parse(selected.key))
    : dayLabel.format(Date.parse(selected.key));
  const summary = archive
    ? countOf(selected.total, "item") + " created"
    : countOf(selected.total, "write") +
      " to " +
      countOf(selected.rows.length, "note");
  const selectedButton = useRef<HTMLButtonElement>(null);

  function choose(key: string | undefined) {
    if (key && key !== selected.key) setChoice({ range, key });
  }

  function scrub(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const pos = Math.floor(
      ((event.clientX - rect.left) * bars.length) / rect.width,
    );
    choose(bars[Math.max(0, Math.min(bars.length - 1, pos))].key);
  }

  return (
    <section className={s.timeline} aria-label="Timeline">
      <div className={s.body}>
        <div className={s.heading}>
          <div>
            <h1>{archive ? "Items by creation date" : "Writes over time"}</h1>
            <p>
              {unavailable ? (
                <button type="button" onClick={() => location.reload()}>
                  Write history unavailable · Retry
                </button>
              ) : archive ? (
                "Choose a month to see notes and files."
              ) : (
                "Choose a day to see what changed."
              )}{" "}
              · UTC
            </p>
          </div>
          <div role="group" aria-label="Time range" className={s.ranges}>
            {([14, 28, "all"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={value === range}
                disabled={value === "all" && !data.months.length}
                onClick={() => {
                  setChoice({
                    range: value,
                    key: historyWindow(data, value, selected.key).selected.key,
                  });
                }}
              >
                {value === "all" ? "All dates" : value + " days"}
              </button>
            ))}
          </div>
        </div>

        <div
          role="group"
          aria-label={archive ? "Items created by month" : "Writes by day"}
          className={s.plot}
          data-range={range}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            scrub(event);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              scrub(event);
          }}
          onKeyDown={(event) => {
            let target;
            switch (event.key) {
              case "ArrowLeft":
              case "ArrowUp":
                target = previous;
                break;
              case "ArrowRight":
              case "ArrowDown":
                target = next;
                break;
              case "Home":
                target = archive ? data.months[0].key : bars[0].key;
                break;
              case "End":
                target = archive
                  ? data.months[data.months.length - 1].key
                  : today;
                break;
              default:
                return;
            }
            event.preventDefault();
            event.stopPropagation();
            if (!target) return;
            choose(target);
            requestAnimationFrame(() =>
              selectedButton.current?.focus({ preventScroll: true }),
            );
          }}
        >
          {bars.map((b) => {
            const active = b.key === selected.key;
            const full = archive
              ? monthLabel.format(Date.parse(b.key))
              : b.key === today
                ? "Today"
                : dayLabel.format(Date.parse(b.key));
            const short = archive
              ? full.slice(0, 3)
              : b.key.endsWith("-01") && range === 28
                ? full
                : String(Number(b.key.slice(-2)));
            const label =
              full + ", " + countOf(b.total, archive ? "item" : "write");
            return (
              <button
                key={b.key}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={active}
                ref={active ? selectedButton : null}
                tabIndex={active ? 0 : -1}
                onClick={() => choose(b.key)}
              >
                <span className={s.num}>{barCount.format(b.total)}</span>
                <span
                  className={s.bar}
                  style={{ height: `calc((100% - 66px) * ${b.total / max})` }}
                />
                <span className={s.axis}>
                  <span className={s.long}>{full}</span>
                  <span className={s.short}>{short}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className={s.panel}>
          <div className={s.detail}>
            <div role="status">
              <h2>
                {selected.key === today ? "Today, " : ""}
                {date}
              </h2>
              <p>{summary}</p>
            </div>
            <div className={s.moves}>
              <button
                type="button"
                aria-label={"Previous " + period}
                disabled={!previous}
                onClick={() => choose(previous)}
              >
                ←
              </button>
              <button
                type="button"
                aria-label={"Next " + period}
                disabled={!next}
                onClick={() => choose(next)}
              >
                →
              </button>
            </div>
          </div>
          <Changes
            key={selected.key}
            model={model}
            rows={selected.rows}
            archive={archive}
            onPick={onPick}
          />
        </div>
      </div>
    </section>
  );
}

function Changes({
  model,
  rows,
  archive,
  onPick,
}: {
  model: MapModel;
  rows: HistoryRow[];
  archive: boolean;
  onPick: (i: number) => void;
}) {
  // A single day may contain thousands of imported items. Keep the initial render bounded.
  const [limit, setLimit] = useState(60);
  const list = useRef<HTMLDivElement>(null);
  return (
    <div className={s.changes} ref={list}>
      {!rows.length && <p>No writes to show for this day.</p>}
      {rows.slice(0, limit).map(({ i, count }) => {
        const n = model.nodes[i];
        const label = n.folder ? n.folder + " / " + n.title : n.title;
        return (
          <button
            type="button"
            key={n.id}
            title={"Show " + label + " in Rings"}
            onClick={() => onPick(i)}
          >
            <span>{label}</span>
            <span>
              {archive
                ? dayLabel.format(n.createdAt)
                : count.toLocaleString("en-US") + " ×"}{" "}
              <span aria-hidden="true">↗</span>
            </span>
          </button>
        );
      })}
      {rows.length > limit && (
        <button
          type="button"
          onClick={() => {
            setLimit(limit + 60);
            requestAnimationFrame(() =>
              list.current?.querySelectorAll("button")[limit]?.focus(),
            );
          }}
        >
          Show more
        </button>
      )}
    </div>
  );
}
