"use client";

// The [ key shows navigation labels temporarily. Only the map inspector (])
// has a persistent preference. Neither action changes the width of the dock.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { foldCookie } from "./cookie";
import { DEFAULT_FOLD, foldKeyIgnored, type Fold } from "./fold";

type FoldApi = {
  fold: Fold;
  toggleRail(): void;
  togglePanel(): void;
  /** Opens the panel; nothing happens when it is already open. */
  openPanel(): void;
  closeRail(): void;
};

const FoldContext = createContext<FoldApi | null>(null);

function paint(fold: Fold) {
  const d = document.documentElement.dataset;
  d.rail = fold.rail;
  d.panel = fold.panel;
}

export { foldKeyIgnored, quietTarget, QUIET } from "./fold";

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
  const change = useCallback((patch: Partial<Fold>) => {
    const prev = latest.current;
    const next = { ...prev, ...patch };
    if (prev.rail === next.rail && prev.panel === next.panel) return;
    latest.current = next;
    paint(next);
    set(next);
    if (next.panel !== prev.panel) {
      try {
        document.cookie = foldCookie(next, location.protocol === "https:");
      } catch {
        // Blocked cookies leave the choice in effect for this page.
      }
    }
  }, []);
  const toggleRail = useCallback(
    () => change({ rail: latest.current.rail === "open" ? "shut" : "open" }),
    [change],
  );
  const closeRail = useCallback(() => change({ rail: "shut" }), [change]);
  const togglePanel = useCallback(
    () => change({ panel: latest.current.panel === "open" ? "shut" : "open" }),
    [change],
  );
  const openPanel = useCallback(() => change({ panel: "open" }), [change]);

  // Follow a changed inspector preference on a server refresh.
  useEffect(() => {
    latest.current = initial;
    paint(initial);
    set(initial);
  }, [initial.panel]);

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
    () => ({ fold, toggleRail, closeRail, togglePanel, openPanel }),
    [fold, toggleRail, closeRail, togglePanel, openPanel],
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
  closeRail: NOOP,
};

/** The fold and its switches. Outside a FoldProvider both sides stay shut. */
export function useFold(): FoldApi {
  return useContext(FoldContext) ?? STILL;
}
