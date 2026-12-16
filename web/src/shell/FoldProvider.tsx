"use client";

// Holds which sides are folded. The server renders data-rail and data-panel on <html> from the
// cookie, so the first paint has the right widths; a change here sets them in place and
// rewrites the cookie, with no request. It also owns the `[` key, which folds the left rail on
// every page. The `]` key is the map's, through togglePanel.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { FOLD_FALLBACK_MS, FOLDING_ATTR } from "../map/foldResize";
import { foldCookie } from "./cookie";
import { DEFAULT_FOLD, foldKeyIgnored, formatFold, type Fold } from "./fold";

type FoldApi = {
  fold: Fold;
  toggleRail(): void;
  togglePanel(): void;
  /** Opens the panel; nothing happens when it is already open. */
  openPanel(): void;
  /**
   * Opens the rail; nothing happens when it is already open. While the map holds it shut, the
   * hold ends (the person asked for the rail), and the rail ends open.
   */
  openRail(): void;
  /** Shuts the rail for now (the map, zoomed in) without touching the cookie; false gives it back. */
  holdRail(on: boolean): void;
};

const FoldContext = createContext<FoldApi | null>(null);

function paint(fold: Fold) {
  const d = document.documentElement.dataset;
  d.rail = fold.rail;
  d.panel = fold.panel;
}

function apply(fold: Fold) {
  paint(fold);
  // A blocked cookie (privacy settings, sandboxed frame) must never break the fold.
  try {
    document.cookie = foldCookie(fold, location.protocol === "https:");
  } catch {
    // The fold still applies for this page; it just is not remembered.
  }
}

export { foldKeyIgnored, quietTarget, QUIET } from "./fold";

let foldTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Marks the rail's width transition as under way, so the map keeps its canvas bitmap until it
 * ends (map/foldResize.ts clears the mark on the transition's end). Cleared here too, in case
 * no map is on the page or no transition runs. With reduced motion the rail has no transition,
 * so no end would come: nothing is marked, and the map measures at once.
 */
function startFold() {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const root = document.documentElement;
  root.setAttribute(FOLDING_ATTR, "");
  if (foldTimer !== null) clearTimeout(foldTimer);
  foldTimer = setTimeout(() => {
    foldTimer = null;
    root.removeAttribute(FOLDING_ATTR);
  }, FOLD_FALLBACK_MS);
}

/** Below this width the rail is always compact; the CSS uses the same figure. */
export const FOLD_MEDIA = "(min-width: 700px)";

/** True when the window is wide enough to fold. Read in handlers only, never during render. */
export function foldWide(): boolean {
  return typeof window !== "undefined" && window.matchMedia(FOLD_MEDIA).matches;
}

export function FoldProvider({
  initial,
  children,
}: {
  initial: Fold;
  children: React.ReactNode;
}) {
  const [fold, set] = useState(initial);
  // The latest fold, so two changes in one tick both land and the side effects stay out of
  // the state updater.
  const latest = useRef(initial);
  // The map holds the rail shut while it is zoomed in. The hold is not the person's choice, so
  // it is never written to the cookie and ends when the map lets go.
  const [held, setHeld] = useState(false);
  const heldNow = useRef(false);
  const shown = (f: Fold): Fold =>
    heldNow.current ? { ...f, rail: "shut" } : f;
  const holdRail = useCallback((on: boolean) => {
    if (heldNow.current === on) return;
    heldNow.current = on;
    if (latest.current.rail === "open" && foldWide()) startFold();
    paint(shown(latest.current));
    setHeld(on);
  }, []);
  const change = useCallback((patch: Partial<Fold>) => {
    const next = { ...latest.current, ...patch };
    if (formatFold(next) === formatFold(latest.current)) return;
    if (next.rail !== latest.current.rail && foldWide()) startFold();
    latest.current = next;
    apply(next);
    paint(shown(next));
    set(next);
  }, []);

  // Asked for while the map holds the rail shut: the person wants it open, so the hold ends and
  // the rail opens (written to the cookie only when the remembered rail was shut).
  const release = useCallback(() => {
    heldNow.current = false;
    setHeld(false);
    if (latest.current.rail === "open") {
      if (foldWide()) startFold();
      paint(latest.current);
      return;
    }
    change({ rail: "open" });
  }, [change]);

  const toggleRail = useCallback(() => {
    if (heldNow.current) return release();
    change({ rail: latest.current.rail === "open" ? "shut" : "open" });
  }, [change, release]);
  const togglePanel = useCallback(
    () => change({ panel: latest.current.panel === "open" ? "shut" : "open" }),
    [change],
  );
  const openRail = useCallback(() => {
    if (heldNow.current) return release();
    change({ rail: "open" });
  }, [change, release]);
  const openPanel = useCallback(() => change({ panel: "open" }), [change]);

  // A server refresh renders the layout again with the cookie as it is now, which another tab
  // may have changed: follow it, and set the attributes in place, as LookProvider does.
  const key = formatFold(initial);
  useEffect(() => {
    latest.current = initial;
    paint(shown(initial));
    set(initial);
    // `key` stands for `initial`'s two values; a new object with the same fold is no change.
  }, [key]);

  // How many of each side are on the page now. A key only folds a side that is there: on a page
  // without a rail (sign-in, consent) `[` does nothing and leaves the cookie alone.
  const present = useRef<Record<keyof Fold, number>>({ rail: 0, panel: 0 });
  const mount = useCallback((side: keyof Fold) => {
    present.current[side] += 1;
    return () => {
      present.current[side] -= 1;
    };
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== "[" || foldKeyIgnored(e)) return;
      if (present.current.rail === 0 || !foldWide()) return;
      e.preventDefault();
      toggleRail();
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, [toggleRail]);

  const api = useMemo(
    () => ({
      fold: held ? { ...fold, rail: "shut" as const } : fold,
      toggleRail,
      togglePanel,
      openPanel,
      openRail,
      holdRail,
    }),
    [fold, held, toggleRail, togglePanel, openPanel, openRail, holdRail],
  );
  // The root layout survives page changes. Keep only a pixel offset here,
  // so replacing a page (or its loading state) cannot reset the indicator.
  const marker = useRef<number | null>(null);
  const presence = useMemo(() => ({ mount, present, marker }), [mount]);
  return (
    <PresenceContext.Provider value={presence}>
      <FoldContext.Provider value={api}>{children}</FoldContext.Provider>
    </PresenceContext.Provider>
  );
}

type Presence = {
  marker: { current: number | null };
  mount(side: keyof Fold): () => void;
  present: { readonly current: Record<keyof Fold, number> };
};

const PresenceContext = createContext<Presence | null>(null);

/**
 * Marks a side as on the page while the calling component is mounted. The rail (Shell) calls
 * it with "rail"; the map's panel calls it with "panel", so its key acts only there.
 */
export function useFoldSide(side: keyof Fold): void {
  const mount = useContext(PresenceContext)?.mount;
  useEffect(() => mount?.(side), [mount, side]);
}

/** True while at least one component has marked this side as on the page. For key handlers. */
export function useFoldSidePresent(): (side: keyof Fold) => boolean {
  const present = useContext(PresenceContext)?.present;
  return useCallback(
    (side: keyof Fold) => (present ? present.current[side] > 0 : false),
    [present],
  );
}

export function useRailMarker() {
  return useContext(PresenceContext)?.marker;
}

const NOOP = () => {};
const STILL: FoldApi = {
  fold: DEFAULT_FOLD,
  toggleRail: NOOP,
  togglePanel: NOOP,
  openPanel: NOOP,
  openRail: NOOP,
  holdRail: NOOP,
};

/** The fold and its switches. Outside a FoldProvider both sides stay shut. */
export function useFold(): FoldApi {
  return useContext(FoldContext) ?? STILL;
}
