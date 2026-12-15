"use client";

// The seven panels of the zoomed-in map. Everything here is drawn from what the page already
// loaded (the map and its write history); nothing asks the server. Out of sight, inert and out
// of the accessibility tree while the map is zoomed out.
import Link from "next/link";
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { focusHome } from "./focusHome";
import { ago, agoWords } from "./ago";
import { daySeries } from "./sparkline";
import s from "./map.module.css";
import type { Preview } from "./MapCanvas";
import type { Activity, MapModel } from "./types";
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
}: {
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
      <div className={s.panelsIn}>
        <article className={s.pn}>
          <h3>Recent writes</h3>
          {feed.length > 0 ? (
            <ul className={s.feed}>
              {feed.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    className={s.feedRow}
                    data-hot={r.hot ? "" : undefined}
                    data-topic={model.nodes[r.node]?.topic}
                    aria-label={`${r.where}, written by ${r.who}, ${agoWords(now - r.at)}`}
                    onClick={() => onPick(r.node)}
                  >
                    <span className={s.feedWhen}>{ago(now - r.at)}</span>
                    <span className={s.feedWho}>{r.who}</span>
                    <span className={s.feedWhere}>{r.where}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={s.pnEmpty}>No write history yet.</p>
          )}
        </article>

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
