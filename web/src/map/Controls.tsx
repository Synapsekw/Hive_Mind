// The map's top bar: the view switch, Group by (Rings only), the filter (FilterBar.tsx: search
// with the Filter button, the chips and the count) and the Today button. On a narrow card the
// filter drops to a second row.
import { useRef } from "react";
import type { View } from "./types";
import { ARRANGES, type Arrange } from "./arrange";
import { Guide } from "./Guide";
import { GroupMenu } from "./GroupMenu";
import { useSlidingPill } from "../shell/useSlidingPill";
import pill from "../shell/SlidingPill.module.css";
import s from "./map.module.css";

export const VIEWS: [View, string][] = [
  ["rings", "Rings"],
  ["timeline", "Timeline"],
];

export function TopBar({
  view,
  onView,
  arrange,
  onArrange,
  kinds,
  kind,
  onKind,
  filter,
  finder,
  today,
  full,
  onWorkspace,
  onFull,
  filtered,
}: {
  full: boolean;
  onWorkspace: (search: boolean) => void;
  onFull: () => void;
  filtered: boolean;
  view: View;
  onView: (v: View) => void;
  arrange: Arrange;
  onArrange: (a: Arrange) => void;
  /** Under Group by Topic: the kinds of topic to choose from, each with its note count. */
  kinds: readonly (readonly [string, string, number?])[];
  kind: string;
  onKind: (k: string) => void;
  /** The filter: search, the Filter button and its popover, the chips and the count. */
  filter: React.ReactNode;
  finder: React.ReactNode;
  /** The Today button, last in the bar. */
  today: React.ReactNode;
}) {
  const group = useRef<HTMLDivElement>(null);
  const pillStyle = useSlidingPill(group, '[aria-pressed="true"]', view);
  return (
    <div className={s.bar} data-map-bar="" data-inset="top">
      <div ref={group} role="group" aria-label="View" className={s.switch}>
        <span aria-hidden="true" className={pill.pill} style={pillStyle} />
        {VIEWS.map(([v, name]) => (
          <button
            key={v}
            type="button"
            className={s.tab}
            aria-pressed={view === v}
            onClick={() => onView(v)}
          >
            <svg
              aria-hidden="true"
              width="17"
              height="17"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.55"
              strokeLinecap="round"
            >
              {v === "rings" ? (
                <>
                  <circle cx="10" cy="10" r="7.8" />
                  <circle cx="10" cy="10" r="4.3" strokeDasharray="8 4" />
                </>
              ) : (
                <path d="M2 16h16M4 12V9m4 3V4m4 8V7m4 5V2" />
              )}
            </svg>
            {name}
          </button>
        ))}
      </div>
      {full ? (
        <>
          <div className={s.headTools}>
            <button
              type="button"
              id="hv-tools"
              aria-label="Search and filter"
              title="Search and filter (/)"
              data-filtered={filtered ? "" : undefined}
              onClick={() => onWorkspace(true)}
            >
              <svg
                aria-hidden="true"
                width="19"
                height="19"
                viewBox="0 0 20 20"
                stroke="currentColor"
                strokeWidth="1.6"
                fill="none"
                strokeLinecap="round"
              >
                <circle cx="8.5" cy="8.5" r="6.4" />
                <path d="M13.5 13.5 18 18" />
              </svg>
              Search
            </button>
          </div>
          <Guide onSearch={() => onWorkspace(true)} />
        </>
      ) : (
        <>
          {view === "rings" && (
            <GroupMenu
              label="Group by"
              options={ARRANGES}
              value={arrange}
              onChange={onArrange}
            />
          )}
          {view === "rings" && arrange === "topic" && kinds.length > 0 && (
            <GroupMenu
              label="Kind"
              options={kinds}
              value={kind}
              onChange={onKind}
            />
          )}
          {filter}
          {finder}
          {today}
          <button
            type="button"
            className={s.fullButton}
            title="Close search and filters"
            aria-label="Close search and filters"
            onClick={onFull}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <path d="M5 5l10 10M5 15 15 5" />
            </svg>
          </button>
        </>
      )}
    </div>
  );
}
