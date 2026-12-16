// One floating navigation rail on every workspace screen. The dock reserves the
// same space with or without labels and keeps it centered as the document scrolls.
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Mark } from "../brand/Mark";
import { badge } from "../inbox/text";
import { AccountMenu } from "./AccountMenu";
import { AgentsCard } from "./AgentsCard";
import {
  FOLD_MEDIA,
  useFold,
  useFoldSide,
  useRailMarker,
} from "./FoldProvider";
import { useHiveActions, type HiveActions } from "./HiveActions";
import { HiveSwitcher } from "./HiveSwitcher";
import s from "./shell.module.css";

export type AgentRow = {
  id: string;
  /** The agent's own name for the caller's agents; "<member>, <provider>" for colleagues'. */
  name: string;
  status: string;
  connected: boolean;
  /** When the agent's token was last used; absent or null reads as "never". */
  lastUsedAt?: string | null;
};

const ICON = {
  width: 16,
  height: 16,
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.3,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const DESTINATIONS = [
  {
    key: "map",
    href: "/",
    name: "Map",
    icon: (
      <svg aria-hidden="true" {...ICON}>
        <circle cx="8" cy="8" r="2" />
        <circle cx="3" cy="3.5" r="1.2" />
        <circle cx="13" cy="4" r="1.2" />
        <circle cx="12" cy="13" r="1.2" />
        <path d="M6.6 6.6 3.9 4.3M9.6 6.9l2.5-2.1M9.2 9.6l2 2.5" />
      </svg>
    ),
  },
  {
    key: "vault",
    href: "/vault",
    name: "Vault",
    icon: (
      <svg aria-hidden="true" {...ICON}>
        <path d="M2 4.5h4l1.2 1.5H14v6.5H2z" />
      </svg>
    ),
  },
  {
    key: "gallery",
    href: "/gallery",
    name: "Gallery",
    icon: (
      <svg aria-hidden="true" {...ICON}>
        <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
        <path d="m2.5 11 3.2-3.2 2.6 2.6 2-2 3.2 3.2" />
        <circle cx="10.6" cy="5.8" r="1" />
      </svg>
    ),
  },
  {
    key: "inbox",
    href: "/inbox",
    name: "Inbox",
    icon: (
      <svg aria-hidden="true" {...ICON}>
        <path d="M2 9.5 4 3h8l2 6.5v3.5H2z" />
        <path d="M2 9.5h3.5l1 1.5h3l1-1.5H14" />
      </svg>
    ),
  },
  {
    key: "settings",
    href: "/settings",
    name: "Settings",
    icon: (
      <svg aria-hidden="true" {...ICON}>
        <path d="M2 4.5h5.5M10.5 4.5H14M2 11.5h2.5M7.5 11.5H14" />
        <circle cx="9" cy="4.5" r="1.5" />
        <circle cx="6" cy="11.5" r="1.5" />
      </svg>
    ),
  },
] as const;

export function useWalkthrough() {
  // The live development walkthrough stays on the fixture pages, even
  // when the local server has no configured Supabase session.
  const path = usePathname();
  const [walkthrough, setWalkthrough] = useState(false);
  useEffect(() => {
    setWalkthrough(
      process.env.NODE_ENV === "development" &&
        !!path?.startsWith("/dev/") &&
        new URLSearchParams(window.location.search).get("live") === "1",
    );
  }, [path]);
  return walkthrough;
}

export const Shell = memo(function Shell({
  current,
  agents = [],
  inbox,
  now: nowProp,
  hiveActions,
}: {
  current: "map" | "vault" | "gallery" | "inbox" | "settings";
  agents?: AgentRow[];
  /** How many links and held notes wait for the person; shown on the Inbox row. */
  inbox?: number;
  /** The page's own clock (the map passes its `now`); otherwise read once after mount. */
  now?: number;
  /**
   * Switching hives and starting one. Left out, they come from the nearest HiveActionsProvider;
   * with neither, the switcher only shows the person's hives.
   */
  hiveActions?: HiveActions;
}) {
  const path = usePathname();
  const walkthrough = useWalkthrough();
  const provided = useHiveActions();
  const { fold, toggleRail, closeRail } = useFold();
  // Tells the provider a rail is on the page, so the `[` key has something to fold.
  useFoldSide("rail");
  const folded = fold.rail === "shut";
  const rail = useRef<HTMLElement>(null);
  // The layout outlives the page. A label overlay belongs only to this visit.
  useLayoutEffect(() => () => closeRail(), [path, closeRail]);
  useEffect(() => {
    if (folded) return;
    const outside = (e: Event) => {
      if (!rail.current?.contains(e.target as Node)) closeRail();
    };
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        rail.current?.querySelector("[data-popover]")
      )
        return;
      e.preventDefault();
      closeRail();
    };
    const wide = window.matchMedia(FOLD_MEDIA);
    wide.addEventListener("change", closeRail);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape, true);
    return () => {
      wide.removeEventListener("change", closeRail);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape, true);
    };
  }, [folded, closeRail]);
  const railId = useId();
  const waiting = inbox ?? 0;
  const count = badge(waiting);
  const nav = useRef<HTMLElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const marker = useRailMarker();
  // Never read during render (server and client would differ): the page's clock, else one read
  // after mount.
  const [mounted, setMounted] = useState<number | null>(null);
  useEffect(() => {
    if (nowProp === undefined && agents.length > 0) setMounted(Date.now());
  }, [nowProp, agents.length]);
  const now = nowProp ?? mounted;

  // Measure the real destination once on entry and again if a row resizes.
  // Animate only the indicator. The links themselves never move on navigation.
  useLayoutEffect(() => {
    const list = nav.current;
    const line = bar.current;
    if (!list || !line) return;
    const measure = () => {
      const row = list.querySelector<HTMLElement>('[aria-current="page"]');
      if (!row?.offsetHeight) return;
      const next = row.offsetTop + (row.offsetHeight - line.offsetHeight) / 2;
      const from = marker?.current;
      if (marker) marker.current = next;
      line.style.transform = `translateY(${next}px)`;
      if (from != null && from !== next) {
        line.style.setProperty("--previous-row", `${from}px`);
        line.dataset.moved = "";
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(list);
    return () => watch.disconnect();
  }, [current, marker]);

  return (
    // No entry animation: every page and loading screen draws its own rail, so one would replay
    // on each move between pages and the rail would jump.
    <div className={s.dock} data-inset="left">
      <aside id={railId} aria-label="Navigation" className={s.rail} ref={rail}>
        <div className={s.brand}>
          <Mark className={s.mark} />
          <HiveSwitcher actions={hiveActions ?? provided} />
          <button
            type="button"
            className={`${s.fold} ${s.control}`}
            aria-expanded={!folded}
            aria-controls={railId}
            aria-keyshortcuts="["
            aria-label={folded ? "Unfold navigation" : "Fold navigation"}
            title={folded ? "Unfold navigation ( [ )" : "Fold navigation ( [ )"}
            onClick={toggleRail}
          >
            <svg aria-hidden="true" {...ICON}>
              <rect x="2" y="2.5" width="12" height="11" rx="2" />
              <path d="M6 2.5v11" />
              <path
                d={folded ? "m9 6.5 1.5 1.5L9 9.5" : "M10.5 6.5 9 8l1.5 1.5"}
              />
            </svg>
            <span aria-hidden="true" className={s.foldLabel}>
              Hide labels
            </span>
          </button>
        </div>
        <nav ref={nav} aria-label="Main" className={s.links}>
          <span aria-hidden="true" ref={bar} className={s.bar} />
          {DESTINATIONS.map((d) => (
            <Link
              key={d.key}
              onNavigate={closeRail}
              href={walkthrough ? "/dev/" + d.key + "?live=1" : d.href}
              aria-current={d.key === current ? "page" : undefined}
              aria-label={
                d.key === "inbox" && count !== null
                  ? `Inbox, ${waiting} waiting`
                  : undefined
              }
              className={`${s.row} ${s.link} ${s.control}`}
            >
              <span className={s.slot}>{d.icon}</span>
              <span className={s.rowLabel}>{d.name}</span>
              {d.key === "inbox" && count !== null && (
                <span aria-hidden="true" className={s.count}>
                  {count}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <section className={s.foot}>
          {agents.length > 0 && now !== null && (
            <AgentsCard agents={agents} now={now} />
          )}
          <AccountMenu walkthrough={walkthrough} />
        </section>
      </aside>
    </div>
  );
});
