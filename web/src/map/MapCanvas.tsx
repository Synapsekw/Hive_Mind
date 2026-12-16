"use client";
// The Rings canvas owns the camera, hit testing and frame scheduling.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type JSX,
  type ReactNode,
  type RefObject,
} from "react";
import { nextFrameDelay } from "./ambient";
import {
  drawReader,
  readerLayout,
  type ReaderFrame,
  type Turn,
} from "./drawReader";
import { advanceZoom } from "./zoomState";
import { NO_INSET, type StageSize } from "./camera";
import { toScreen } from "./camera";
import { buildHitGrid, hitTest } from "./hitGrid";
import { RIM, rimHit, spikeLength } from "./rim";
import {
  canvasDpr,
  clearTextCache,
  dotDiameter,
  drawFrame,
  readPalette,
  type Palette,
} from "./renderer";
import type { Scene } from "./scene";
import type { RingSignals } from "./ringSignals";
import { staggerDelay } from "./stagger";
import { ease, tweenPositions } from "./tween";
import type { MapModel, NodeKind } from "./types";
import { reducedMotion, useCamera, type CameraApi } from "./useCamera";
import { ZoomControl } from "./ZoomControl";
import s from "./map.module.css";

export type { CameraApi } from "./useCamera";

/** What a filter row or the detail rail points at: its matching dots stay, the rest drop to the soft dim. */
export type Preview = {
  topic?: number | null;
  kind?: NodeKind | null;
  member?: string | null;
};

/** The canvas's `data-preview`: `topic:0`, `kind:note`, `member:<id>`, or empty. */
export function previewTag(p: Preview | null): string {
  if (!p) return "";
  if (p.topic !== undefined && p.topic !== null) return `topic:${p.topic}`;
  if (p.kind !== undefined && p.kind !== null) return `kind:${p.kind}`;
  if (p.member !== undefined && p.member !== null) return `member:${p.member}`;
  return "";
}

type Props = {
  full: boolean;
  onEnter(i: number | null): void;
  signals?: RingSignals;
  model: MapModel;
  scene: Scene;
  reader?: ReaderFrame;
  pos: [number, number][];
  lit: boolean[];
  soft: Set<number> | null;
  preview: Preview | null;
  hot: number | null;
  sel: number | null;
  focusRing: number | null;
  labelsOn: boolean;
  /** Flips `labelsOn` (the zoom control holds the Labels button), and the legend it also holds. */
  onNames(): void;
  legend: ReactNode;
  /** Labels from the map's own rules (selection, hubs, search, agents); zoom adds more. */
  labels: Set<number>;
  onHover(i: number | null, at: { x: number; y: number } | null): void;
  onPick(i: number | null): void; // null = empty-stage click
  cameraRef: RefObject<CameraApi | null>;
  onSettledK?(k: number): void;
  /** The zoom control's Fit was pressed (before the camera fits). */
  onFit?(): void;
  /**
   * The person moved the camera on the stage or with the zoom control: wheel, drag, pinch,
   * double-click, or the control's + and -. (The map's keys are the map's own.)
   */
  onUserCamera?(): void;
};

const CENTRE: [number, number] = [500, 380];
const MOVING_MS = 120;
/** The largest hit radius any shape can have, in screen px (the hot index, x1.7). */
const MAX_REACH = 24;
/** The smallest hit radius in Rings, whose big hives pack dots tighter. */
const MIN_REACH_RINGS = 6;
/** How far outside its own slot a pointer still picks a note on the rim, in screen px. */
const RIM_SLOP = 4;
const THEME_ATTRS = ["data-theme"];
const GLIDE_MS = 900;
export function MapCanvas(props: Props): JSX.Element {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const stage = useRef<HTMLElement | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const raf = useRef<number | null>(null);
  const pal = useRef<Palette | null>(null);
  const still = useRef(false);
  const turn = useRef<Turn | null>(null);
  const zoom = useRef({ value: 0, time: 0 });
  const dial = useRef<{
    reader: ReaderFrame;
    model: MapModel;
    stage: StageSize;
    k: number;
  } | null>(null);
  const snapshot = useRef<HTMLCanvasElement | null>(null);
  const lastOverview = useRef<{ x: number; y: number; radius: number } | null>(
    null,
  );
  const hover = useRef<number | null>(null);
  /** The last pointer position over the canvas (client px), to hover again once a glide ends. */
  const pointer = useRef<{ x: number; y: number } | null>(null);

  const arrival = useRef<{
    from: [number, number][];
    to: [number, number][];
    delays: number[];
    start: number;
    end: number;
  } | null>(null);
  const previous = useRef<[number, number][] | null>(null);
  const clock = useRef({ value: 0, lastT: null as number | null });
  const ambientTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The canvas is in the viewport and the tab is showing; otherwise nothing is drawn. */
  const onScreen = useRef(true);

  const drawRef = useRef<(t: number) => void>(() => {});
  const request = useCallback(() => {
    if (!onScreen.current || document.hidden) return;
    if (ambientTimer.current !== null) {
      clearTimeout(ambientTimer.current);
      ambientTimer.current = null;
    }
    if (raf.current === null)
      raf.current = requestAnimationFrame((t) => drawRef.current(t));
  }, []);
  // When the camera last moved: while it moves, the renderer moves its resting layer instead of
  // redrawing it, and redraws it crisp once the camera has been still for MOVING_MS.
  const lastMove = useRef(-Infinity);
  const onCamera = useCallback(() => {
    lastMove.current = performance.now();
    request();
  }, [request]);

  const onUser = useCallback(() => latest.current.onUserCamera?.(), []);
  const camera = useCamera(
    stage,
    onCamera,
    onUser,
    props.full || !!props.reader,
  );
  const { cam, size, api, dragged, dragging } = camera;
  const viewport = () => {
    if (!latest.current.full) return cam.current;
    const { sw, sh, w, inset } = size.current;
    const top = inset?.top ?? 0;
    const left = inset?.left ?? 0;
    const h = sh - top;
    const mobile = sw <= 680;
    const r = Math.max(
      45,
      Math.min(
        (sw - left) / (mobile ? 3.65 : 4.25),
        (h - (mobile ? 180 : 116)) / 3.28,
      ),
    );
    const s = r / RIM.R;
    return {
      k: (s * 1000) / Math.max(1, w),
      tx: (sw + left) / 2 - RIM.CX * s,
      ty: top + h * 0.493 - RIM.CY * s,
    };
  };
  useEffect(() => {
    const el = canvas.current;
    if (!el || !props.full) return;
    let momentum = -Infinity;
    const tail = (e: WheelEvent) => {
      const opening =
        Number.isFinite(momentum) &&
        latest.current.reader &&
        zoom.current.value < 1;
      if (
        e.deltaY >= 0 ||
        (!opening && performance.now() - momentum > 120) ||
        e.ctrlKey ||
        e.metaKey ||
        (e.target instanceof Element && e.target.closest("[data-note-text]"))
      ) {
        momentum = -Infinity;
        return;
      }
      // One trackpad flick opens the reader. Its decaying tail cannot turn the dial.
      momentum = performance.now();
      e.preventDefault();
      e.stopPropagation();
    };
    const enter = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.deltaY < 0 && !latest.current.reader) {
        momentum = performance.now();
        latest.current.onEnter(hover.current);
      }
    };
    // The stage captures a drag, so watch there for its end. Leave two fingers to pinch.
    const surface = el.parentElement;
    let start: {
      id: number;
      x: number;
      y: number;
      item: number | null;
    } | null = null;
    const down = (e: PointerEvent) => {
      start =
        e.isPrimary && e.button === 0 && !latest.current.reader
          ? {
              id: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              item: hitAt(e.clientX, e.clientY),
            }
          : null;
    };
    const up = (e: PointerEvent) => {
      const from = start;
      start = null;
      if (
        !from ||
        from.id !== e.pointerId ||
        e.type === "pointercancel" ||
        latest.current.reader
      )
        return;
      if (from.y - e.clientY > Math.max(36, Math.abs(e.clientX - from.x)))
        latest.current.onEnter(from.item);
    };
    surface?.addEventListener("wheel", tail, { passive: false, capture: true });
    el.addEventListener("wheel", enter, { passive: false });
    el.addEventListener("pointerdown", down);
    surface?.addEventListener("pointerup", up);
    surface?.addEventListener("pointercancel", up);
    return () => {
      surface?.removeEventListener("wheel", tail, true);
      el.removeEventListener("wheel", enter);
      el.removeEventListener("pointerdown", down);
      surface?.removeEventListener("pointerup", up);
      surface?.removeEventListener("pointercancel", up);
    };
  }, [props.full]);

  drawRef.current = (time: number) => {
    raf.current = null;
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    const { sw, sh, w, h } = size.current;
    if (!el || !ctx || sw <= 0 || sh <= 0) return;
    if (!pal.current) pal.current = readPalette(el);
    const dpr = canvasDpr(window.devicePixelRatio);
    const W = Math.max(1, Math.round(sw * dpr));
    const H = Math.max(1, Math.round(sh * dpr));
    if (el.width !== W || el.height !== H) {
      el.width = W;
      el.height = H;
    }
    const p = latest.current;
    const awake = !still.current;
    const ck = clock.current;
    if (awake && ck.lastT !== null) ck.value += Math.min(150, time - ck.lastT);
    ck.lastT = awake ? time : null;
    // Only the first arrival blooms. Refreshing never moves the pointer's target.
    const changed = previous.current !== p.pos;
    if (!p.full && !previous.current && awake && !p.reader) {
      const delays = p.pos.map(([x, y], i) => staggerDelay(x, y, i));
      arrival.current = {
        from: p.pos.map(() => CENTRE),
        to: p.pos,
        delays,
        start: time,
        end: GLIDE_MS + Math.max(0, ...delays),
      };
    }
    previous.current = p.pos;
    if (!awake || p.reader || arrival.current?.to !== p.pos)
      arrival.current = null;
    const tw = arrival.current;
    const tween =
      tw &&
      tweenPositions(tw.from, tw.to, tw.delays, time - tw.start, GLIDE_MS);
    if (tween?.done) arrival.current = null;
    const motion = arrival.current !== null;
    const moving = time - lastMove.current < MOVING_MS;
    const palette = pal.current;
    const overview = () =>
      drawFrame(
        ctx,
        dpr,
        p.scene,
        p.model,
        {
          view: "rings",
          full: p.full,
          signals: p.signals,
          cam: viewport(),
          world: { w, h },
          pos: tween?.pos ?? p.pos,
          lit: p.lit,
          soft: p.soft,
          hot: p.hot,
          sel: p.sel,
          focusRing: p.focusRing,
          labels: p.labels,
          pulses: [],
          time,
          clock: ck.value,
          reducedMotion: still.current,
          moving,
          layerAlpha: tw ? ease(Math.min(1, (time - tw.start) / tw.end)) : 1,
          labelsOn: p.labelsOn,
          landed: !motion,
        },
        palette,
      );
    // Zoom is a single continuous change in centre, radius and bearing. Cache the
    // overview only during travel, so 5,000 spokes cost one paint, not one per frame.
    if (p.reader)
      dial.current = {
        reader: p.reader,
        model: p.model,
        stage: size.current,
        k: api.current.k(),
      };
    const d = dial.current;
    const z = zoom.current;
    const inward = !!p.reader;
    const previousZoom = z.value;
    const skip =
      !awake ||
      !d ||
      d.model !== p.model ||
      d.stage.sw !== sw ||
      d.stage.sh !== sh ||
      (snapshot.current !== null &&
        (changed ||
          snapshot.current.width !== W ||
          snapshot.current.height !== H));
    z.value = advanceZoom(
      z.value,
      inward,
      previousZoom === 0 || previousZoom === 1 ? 1 : time - z.time,
      skip,
    );
    z.time = time;
    const between = z.value > 0 && z.value < 1;
    let anim: ReturnType<typeof drawFrame>;
    if (!inward || !lastOverview.current) {
      const v = viewport(),
        scale = (v.k * w) / 1000;
      lastOverview.current = {
        x: v.tx + RIM.CX * scale,
        y: v.ty + RIM.CY * scale,
        radius: (RIM.R + RIM.BAND) * scale,
      };
    }
    if (between && d) {
      if (!snapshot.current) {
        const copy = document.createElement("canvas");
        copy.width = W;
        copy.height = H;
        // On exit, take a fresh overview. New notes may have arrived while reading.
        if (!inward) overview();
        copy.getContext("2d")?.drawImage(el, 0, 0);
        snapshot.current = copy;
      }
      const { x: startX, y: startY, radius: startR } = lastOverview.current;
      const pad = d.stage.inset ?? NO_INSET;
      const end = readerLayout(
        sw - pad.left - pad.right,
        sh - pad.top - pad.bottom,
        d.k,
      );
      const t = z.value * z.value * (3 - 2 * z.value);
      const mix = (a: number, b: number) => a + (b - a) * t;
      const x = mix(startX, end.x + pad.left),
        y = mix(startY, end.y + pad.top),
        radius = mix(startR, end.radius);
      const slot = d.reader.items[d.reader.at];
      const bearing = slot ? (p.scene.rim?.angle[slot.i] ?? 0) : 0;
      const angle = Math.atan2(Math.sin(bearing), Math.cos(bearing));
      const fade = Math.min(1, Math.max(0, (t - 0.23) / 0.54));
      drawReader(
        ctx,
        dpr,
        d.stage,
        d.k,
        palette,
        p.model,
        p.scene,
        d.reader,
        turn,
        time,
        !awake,
        p.labelsOn,
        p.signals,
        { x, y, radius, rotation: angle * (1 - t), opacity: fade },
      );
      if (fade < 1) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.translate(x, y);
        ctx.rotate(-angle * t);
        ctx.scale(radius / startR, radius / startR);
        ctx.globalAlpha = 1 - fade;
        ctx.drawImage(snapshot.current, -startX, -startY, sw, sh);
        ctx.restore();
      }
      const direction = inward ? "in" : "out";
      if (el.dataset.zooming !== direction) el.dataset.zooming = direction;
      anim = "motion";
    } else {
      if (snapshot.current) {
        snapshot.current.width = 0;
        snapshot.current = null;
        delete el.dataset.zooming;
      }
      if (!p.reader) {
        turn.current = null;
        dial.current = null;
      }
      anim = p.reader
        ? drawReader(
            ctx,
            dpr,
            size.current,
            api.current.k(),
            palette,
            p.model,
            p.scene,
            p.reader,
            turn,
            time,
            !awake,
            p.labelsOn,
            p.signals,
          )
        : overview();
    }
    // The zoom to show: during an inset glide, where it is going (useCamera `k`).
    const k = api.current.k().toFixed(2);
    if (el.dataset.k !== k) el.dataset.k = k;
    const interactive = motion || anim === "motion";
    const decorative = awake && anim === "ambient";
    const delay = nextFrameDelay({ moving, interactive, ambient: decorative });
    if (delay !== null && (interactive || moving)) {
      if (!el.hasAttribute("data-animating"))
        el.setAttribute("data-animating", "");
      el.removeAttribute("data-ambient");
      request();
    } else if (delay !== null) {
      el.removeAttribute("data-animating");
      if (!el.hasAttribute("data-ambient")) el.setAttribute("data-ambient", "");
      ambientTimer.current = setTimeout(() => {
        ambientTimer.current = null;
        request();
      }, delay);
    } else {
      el.removeAttribute("data-animating");
      el.removeAttribute("data-ambient");
    }
    if (
      !p.reader &&
      (changed || tween?.done) &&
      pointer.current &&
      !dragging.current
    ) {
      const at = pointer.current;
      setHover(hitAt(at.x, at.y), at);
    }
  };
  // Any prop change draws one frame.
  useEffect(() => {
    request();
  });

  // Pause entirely while the canvas is off-screen or the tab is hidden; draw again on return.
  useEffect(() => {
    const el = canvas.current;
    const resume = () => {
      if (onScreen.current && !document.hidden) request();
      else clock.current.lastT = null;
    };
    document.addEventListener("visibilitychange", resume);
    const io =
      el && typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver((entries) => {
            onScreen.current = entries.some((e) => e.isIntersecting);
            resume();
          })
        : null;
    if (el) io?.observe(el);
    // Web fonts change label widths: measure them again once they load.
    const fonts = document.fonts;
    const refont = () => {
      clearTextCache();
      request();
    };
    fonts?.addEventListener?.("loadingdone", refont);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      io?.disconnect();
      fonts?.removeEventListener?.("loadingdone", refont);
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
      if (ambientTimer.current !== null) clearTimeout(ambientTimer.current);
      ambientTimer.current = null;
    };
  }, [request]);

  // The theme's colours: read on mount and again when the look changes.
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    still.current = reducedMotion();
    const onMotion = () => {
      still.current = reducedMotion();
      request();
    };
    mq?.addEventListener?.("change", onMotion);
    const mo = new MutationObserver(() => {
      if (canvas.current) pal.current = readPalette(canvas.current);
      request();
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: THEME_ATTRS,
    });
    return () => {
      mq?.removeEventListener?.("change", onMotion);
      mo.disconnect();
    };
  }, [request]);

  // The camera for the map screen (keys, picking, the view switch, the peek's anchor).
  useEffect(() => {
    const ref = props.cameraRef;
    ref.current = {
      zoomBy: (f) => {
        api.current.zoomBy(f);
        latest.current.onSettledK?.(api.current.k());
      },
      fitView: () => {
        api.current.fitView();
        latest.current.onSettledK?.(api.current.k());
      },
      frameOn: (pts, kMin, kMax) => api.current.frameOn(pts, kMin, kMax),
      setInset: (inset) => api.current.setInset(inset),
      panBy: (dx, dy) => api.current.panBy(dx, dy),
      k: () => api.current.k(),
      screenOf: (i) => {
        const el = canvas.current;
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const at = latest.current.pos[i];
        if (!at) return null;
        const { w, h } = size.current;
        const [x, y] = toScreen(viewport(), at[0], at[1], w, h);
        return { x: r.left + x, y: r.top + y };
      },
    };
    return () => {
      ref.current = null;
    };
  }, [props.cameraRef, api, cam, size]);

  const { pos } = props;
  const settledKRef = useRef(props.onSettledK);
  settledKRef.current = props.onSettledK;
  useEffect(() => {
    if (camera.settled === 0) return;
    settledKRef.current?.(api.current.k());
  }, [camera.settled, api]);

  // Hit testing runs against where the dots land, not where a glide has them mid-way.
  const grid = useMemo(() => buildHitGrid(pos), [pos]);
  // The zoom a screen reader hears: only once the camera settles, not on every frame.
  const settledK = useMemo(() => api.current.k(), [camera.settled, api]);

  const hitAt = (clientX: number, clientY: number): number | null => {
    const el = canvas.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const p = latest.current;
    const eligible = (i: number) => !!p.lit[i] || p.hot === i;
    const c = viewport();
    const sc = (size.current.w / 1000) * c.k;
    if (sc <= 0) return null;
    const bx = (clientX - r.left - c.tx) / sc;
    const by = (clientY - r.top - c.ty) / sc;
    // Within MIN_REACH px of the dot, or within its drawn radius for the larger shapes. Rings
    // packs a big hive tighter (dots 13.5 * scale apart), so its reach is smaller.
    const min = MIN_REACH_RINGS;
    const layout = p.scene.rim;
    const radius = Math.hypot(bx - RIM.CX, by - RIM.CY);
    if (p.full && layout && radius > RIM.R * 0.9 && radius < RIM.R * 1.88) {
      const a = Math.atan2(by - RIM.CY, bx - RIM.CX);
      if (radius > RIM.R * 1.42) {
        let best = Infinity,
          id: number | null = null;
        layout.sectors.forEach((sector, t) => {
          const d = Math.abs(
            Math.atan2(Math.sin(a - sector.mid), Math.cos(a - sector.mid)),
          );
          if (d >= best) return;
          const item = layout.order[t].find(
            (j) => eligible(j) && !p.model.nodes[j].locked,
          );
          if (item !== undefined) {
            id = item;
            best = d;
          }
        });
        return id;
      }
      const r = Math.min(RIM.R + RIM.BAND, Math.max(RIM.R, radius));
      const i = rimHit(
        layout,
        RIM.CX + r * Math.cos(a),
        RIM.CY + r * Math.sin(a),
        { eligible, out: () => 0, slop: 3 },
      );
      if (i !== null) return i;
    }
    const reach = (i: number) => {
      const n = p.model.nodes[i];
      if (!n) return min / sc;
      const r =
        (dotDiameter(n, p.scene.dotScale) / 2) * (i === p.hot ? 1.7 : 1);
      return Math.max(min, r) / sc;
    };
    const dot = hitTest(grid, bx, by, MAX_REACH / sc, (i) => {
      if (!eligible(i)) return false;
      const [x, y] = pos[i] ?? CENTRE;
      return Math.hypot(x - bx, y - by) <= reach(i);
    });
    // The instrument ring draws a note as a tick or a title across the band and a spike beyond
    // it: the whole of that is the note, not only the point its dot would sit on.
    const rim = p.scene.rim;
    if (dot !== null || !rim) return dot;
    return rimHit(rim, bx, by, {
      eligible,
      out: (i) =>
        p.model.nodes[i]?.locked
          ? 0
          : spikeLength(p.scene.marks?.spike[i] ?? 0),
      slop: RIM_SLOP / sc,
    });
  };

  const setHover = (i: number | null, at: { x: number; y: number } | null) => {
    if (i === hover.current) return;
    hover.current = i;
    latest.current.onHover(i, at);
  };

  return (
    <>
      <canvas
        ref={(el) => {
          canvas.current = el;
          stage.current = el?.parentElement ?? null;
        }}
        className={s.canvas}
        aria-hidden="true"
        data-map-canvas=""
        data-view="rings"
        data-hot={props.hot ?? ""}
        data-preview={previewTag(props.preview)}
        data-guides={props.scene.guideLabels.map((g) => g.text).join("|")}
        onPointerMove={(e) => {
          const el = e.currentTarget;
          pointer.current = { x: e.clientX, y: e.clientY };
          if (dragging.current) {
            el.style.cursor = "grabbing";
            if (hover.current !== null) setHover(null, null);
            return;
          }
          // While the dots glide to a new view, hover waits for them to land.
          if (arrival.current) return;
          const i = hitAt(e.clientX, e.clientY);
          setHover(i, i === null ? null : { x: e.clientX, y: e.clientY });
          el.style.cursor = i !== null ? "pointer" : "grab";
        }}
        onPointerUp={(e) => {
          e.currentTarget.style.cursor =
            hover.current !== null ? "pointer" : "grab";
        }}
        onPointerLeave={() => {
          pointer.current = null;
          setHover(null, null);
        }}
        onClick={(e) => {
          // A drag is not a click, and the second click of a double-click (which zooms) must
          // not undo the first one's selection.
          if (dragged.current || e.detail >= 2) return;
          // Hit-testing runs against where the dots land: wait for a view glide to finish.
          if (arrival.current) return;
          const i = hitAt(e.clientX, e.clientY);
          if (latest.current.full && i !== null) latest.current.onEnter(i);
          else latest.current.onPick(i);
        }}
      />
      {!props.full && (
        <ZoomControl
          k={api.current.k()}
          settledK={settledK}
          onZoom={(f) => {
            props.onUserCamera?.();
            props.cameraRef.current?.zoomBy(f);
          }}
          onFit={() => {
            props.onFit?.();
            props.cameraRef.current?.fitView();
          }}
          names={props.labelsOn}
          onNames={props.onNames}
          legend={props.legend}
        />
      )}
    </>
  );
}
