"use client";

// The compact activity deck and expanded breakdown. Everything here is drawn from what the page already
// loaded (the map and its write history); nothing asks the server. Out of sight, inert and out
// of the accessibility tree while the map is zoomed out.
import Link from "next/link";
import {
  useState,
  useMemo,
  useLayoutEffect,
  useRef,
  type CSSProperties,
} from "react";
import { focusHome } from "./focusHome";
import { ago, agoWords } from "./ago";
import { daySeries } from "./sparkline";
import s from "./map.module.css";
import type { Preview } from "./MapCanvas";
import { dailyTotals } from "./history";
import type { Activity, MapModel, MapWrites } from "./types";
import { useCountUp } from "./useCountUp";
import type { FeedRow, FreshGrid } from "./writes";

export type AgentLine = {
  id: string;
  name: string;
  /** How long since it was last used, in a few characters ("live", "2h ago", "never used"). */
  status: string;
  live: boolean;
};

export function Panels({
  model,
  act,
  feed,
  grid,
  agents,
  now,
  inbox,
  members,
  onMembers,
  onPreview,
  onPick,
  shown,
  full,
  current,
  expanded,
  writes,
  lit,
  onBrowse,
  onHistory,
}: {
  full: boolean;
  current: number | null;
  expanded: boolean;
  writes: MapWrites;
  lit: boolean[];
  onBrowse: (i: number) => void;
  onHistory: (day?: string) => void;
  model: MapModel;
  act: Activity;
  feed: FeedRow[];
  grid: FreshGrid;
  agents: AgentLine[];
  now: number;
  inbox: number;
  members: string[];
  onMembers: (ids: string[]) => void;
  onPreview: (p: Preview | null) => void;
  onPick: (i: number) => void;
  /** True when the map is zoomed in: the panels are on screen and take focus. */
  shown: boolean;
}) {
  // Zooming out makes the panels inert: focus inside them moves to the Today button (or the map,
  // where that is not shown) rather than falling to the page. Before paint, while the focused
  // element is still the active one (as the side panel does when it shuts).
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (shown) return;
    const active = document.activeElement;
    if (active && ref.current?.contains(active)) focusHome();
  }, [shown]);
  const series = daySeries(act);
  const peak = Math.max(1, ...series);
  const most = Math.max(1, ...act.perMember.map((m) => m.count));
  const me = new Set(model.members.filter((m) => m.isMe).map((m) => m.id));
  const live = agents.filter((a) => a.live).length;
  const history = feed.length > 0 || grid.cells.some((v) => v > 0);
  return (
    <section
      ref={ref}
      id="hv-panels"
      aria-label="Activity"
      className={s.panels}
      data-inset={shown ? "bottom" : undefined}
      data-map-overlay=""
      inert={!shown}
    >
      <div className={s.panelsIn} data-compact={!expanded ? "" : undefined}>
        <article className={s.pn}>
          <h3>Recent writes{full && <span>Across the hive</span>}</h3>
          {feed.length > 0 ? (
            <ul className={s.feed}>
              {feed.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    className={s.feedRow}
                    data-hot={r.hot ? "" : undefined}
                    aria-current={current === r.node ? "true" : undefined}
                    data-topic={model.nodes[r.node]?.topic}
                    aria-label={`${r.where}, written by ${r.who}, ${agoWords(now - r.at)}`}
                    onClick={() => onPick(r.node)}
                  >
                    <span className={s.feedWhen}>{ago(now - r.at)}</span>
                    <span className={s.feedWho}>{r.who}</span>
                    <span className={s.feedWhere}>
                      {full ? model.nodes[r.node]?.title : r.where}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.pnEmpty}>No write history yet.</p>
          )}
        </article>

        {!expanded ? (
          shown && (
            <Shortcuts
              model={model}
              current={current}
              lit={lit}
              now={now}
              writes={writes}
              onBrowse={onBrowse}
              onHistory={onHistory}
            />
          )
        ) : (
          <>
            <article className={s.pn}>
              <h3>
                Agent writes <span>14 days</span>
              </h3>
              <div className={s.hist} aria-hidden="true">
                {series.map((v, i) => (
                  <i key={i} style={{ height: `${(v / peak) * 100}%` }} />
                ))}
              </div>
              <p className={s.srOnly}>
                {series.reduce((a, b) => a + b, 0)} agent writes in the last 14
                days, {series[series.length - 1] ?? 0} today.
              </p>
              <div className={s.pnAxis} aria-hidden="true">
                <span>14 days ago</span>
                <span>today</span>
              </div>
            </article>

            <article className={s.pn}>
              <h3>
                By person <span>today</span>
              </h3>
              <div className={s.bars}>
                {act.perMember.map((m, i) => {
                  const on = members.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={s.barRow}
                      aria-pressed={on}
                      onClick={() =>
                        onMembers(
                          on
                            ? members.filter((x) => x !== m.id)
                            : [...members, m.id],
                        )
                      }
                      onPointerEnter={() => onPreview({ member: m.id })}
                      onPointerLeave={() => onPreview(null)}
                      onFocus={() => onPreview({ member: m.id })}
                      onBlur={() => onPreview(null)}
                    >
                      <span className={s.barName}>{m.name}</span>
                      <span aria-hidden="true" className={s.track}>
                        <span
                          className={s.fill}
                          data-me={me.has(m.id) || undefined}
                          style={
                            { "--w": m.count / most, "--i": i } as CSSProperties
                          }
                        />
                      </span>
                      <span className={s.count}>{m.count}</span>
                    </button>
                  );
                })}
              </div>
            </article>

            <article className={s.pn}>
              <h3>
                Agents{" "}
                <span>
                  {live} of {agents.length} live
                </span>
              </h3>
              <ul className={s.agentList}>
                {agents.map((a) => (
                  <li key={a.id} data-live={a.live ? "" : undefined}>
                    <i aria-hidden="true" />
                    <span className={s.agentName}>{a.name}</span>
                    <span className={s.agentSince}>{a.status}</span>
                  </li>
                ))}
              </ul>
            </article>

            <article className={s.pn}>
              <h3>Today</h3>
              <p className={s.pnBig}>
                <TodayCount value={act.today} shown={shown} />
                <span className={s.srOnly}>{act.today}</span>
              </p>
              <p className={s.pnNote}>
                {act.today === 0
                  ? "Nothing written today."
                  : "notes written or changed"}
              </p>
            </article>

            <article className={s.pn} data-needs={inbox > 0 ? "" : undefined}>
              <h3>Needs you</h3>
              <p className={s.pnBig}>{inbox}</p>
              {inbox > 0 ? (
                <Link href="/inbox" className={s.pnGo}>
                  Open inbox <span aria-hidden="true">›</span>
                </Link>
              ) : (
                <p className={s.pnNote}>Nothing needs you.</p>
              )}
            </article>

            <article className={`${s.pn} ${s.pnWide}`}>
              <h3>
                Freshness <span>group by day, {grid.days} days</span>
              </h3>
              {history ? (
                <div
                  className={s.heat}
                  style={
                    {
                      "--cols": grid.days,
                      "--rows": Math.max(1, grid.groups.length),
                    } as CSSProperties
                  }
                  role="img"
                  aria-label={`Writes per group per day over ${grid.days} days`}
                >
                  {Array.from(grid.cells, (v, i) => (
                    <i
                      key={i}
                      data-hot={grid.hot[i] === 1 ? "" : undefined}
                      style={{ "--v": v.toFixed(2) } as CSSProperties}
                      title={grid.groups[Math.floor(i / grid.days)]}
                    />
                  ))}
                </div>
              ) : (
                <p className={s.pnEmpty}>No write history yet.</p>
              )}
            </article>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * The Today panel's number: counts up from 0 the first time the panels show, then follows the
 * count. Its own component, so the frames of the count re-render only this span. Screen readers
 * get the exact count beside it.
 */
function TodayCount({ value, shown }: { value: number; shown: boolean }) {
  const n = useCountUp(value, shown);
  return <span aria-hidden="true">{n.toLocaleString("en")}</span>;
}

function Shortcuts({
  model,
  current,
  writes,
  lit,
  now,
  onBrowse,
  onHistory,
}: {
  model: MapModel;
  current: number | null;
  writes: MapWrites;
  lit: boolean[];
  now: number;
  onBrowse: (i: number) => void;
  onHistory: (day?: string) => void;
}) {
  const days = useMemo(
    () => dailyTotals(model, writes, now, lit),
    [model, writes, now, lit],
  );
  const max = Math.max(1, ...days.map((d) => d.total));
  const total = days.reduce((v, d) => v + d.total, 0);
  const [page, setPage] = useState({ current, limit: 20 });
  if (current !== page.current) setPage({ current, limit: 20 });
  const related =
    current === null
      ? []
      : model.nodes[current].nb
          .map((i) => model.nodes[i])
          .filter((n) => n.kind === "note" && !n.locked && lit[n.i]);
  return (
    <>
      <article className={s.pn}>
        <h3>
          Writes by day
          <button
            className={s.dayLink}
            aria-label="Open Timeline"
            onClick={() => onHistory()}
          >
            Timeline ↗
          </button>
        </h3>
        {total ? (
          <>
            <div className={s.dayBars}>
              {days.map(({ key, total }) => {
                const label =
                  key + " · " + total + (total === 1 ? " write" : " writes");
                return (
                  <button
                    key={key}
                    aria-label={label}
                    title={label}
                    onClick={() => onHistory(key)}
                  >
                    <i style={{ height: (total / max) * 100 + "%" }} />
                  </button>
                );
              })}
            </div>
            <div className={s.pnAxis}>
              <span>
                {new Date(days[0].key).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                  timeZone: "UTC",
                })}
              </span>
              <span>
                {total} {total === 1 ? "write" : "writes"}
              </span>
              <span>Today</span>
            </div>
          </>
        ) : (
          <p className={s.pnEmpty}>No writes in the last 14 days.</p>
        )}
      </article>
      <article className={s.pn}>
        <h3>
          Linked notes{" "}
          <span>{related.length ? related.length + " direct" : null}</span>
        </h3>
        {related.length ? (
          <ul className={s.feed} key={current}>
            {related.slice(0, page.limit).map((n) => (
              <li key={n.i}>
                <button className={s.feedRow} onClick={() => onBrowse(n.i)}>
                  <span className={s.feedWhere}>{n.title}</span>
                  <span className={s.linkFolder}>{n.folder}</span>
                </button>
              </li>
            ))}
            {related.length > page.limit && (
              <li>
                <button
                  className={s.feedRow}
                  onClick={() => setPage({ current, limit: page.limit + 20 })}
                >
                  Show more links
                </button>
              </li>
            )}
          </ul>
        ) : (
          <p className={s.pnEmpty}>No linked notes in this view.</p>
        )}
      </article>
    </>
  );
}
