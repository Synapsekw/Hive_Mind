"use client";

// The map screen. The only state holder: view, groups, kinds, people, selection, search text and
// labels. Everything is computed from the payload in memory; nothing here touches the network.
// Every view, Orbit included, is drawn on one canvas (MapCanvas); a visually hidden list of
// real buttons (DotList) carries the keyboard and screen readers. Hover and keyboard focus make a
// dot hot (the peek card, firing links, the soft dim).
import {
  startTransition,
  useDeferredValue,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { activity, agentStatus, buildModel } from "./graph";
import { layout, orbit, timelineScale } from "./layouts";
import { rimLayout, type RimLayout } from "./rim";
import type { Scale } from "./timescale";
import {
  GROUP_HEADING,
  grouping,
  ofKind,
  topicKinds,
  type Arrange,
  type Grouping,
} from "./arrange";
import { lit, nodeIndex, nodeKey, shown, topicIndexOf } from "./select";
import { buildScene } from "./scene";
import {
  EMPTY_WRITES,
  type MapModel,
  type MapPayload,
  type MapWrites,
  type NodeKind,
  type View,
} from "./types";
import { busiestGroup, feedRows, freshGrid, writeMarks } from "./writes";
import { ZOOM_IN_K, zoomedIn } from "./zoomState";
import { KIND_NAMES, type Kind } from "../topics/types";
import { TopBar } from "./Controls";
import { TodayButton } from "./TodayButton";
import { DetailRail } from "./DetailRail";
import { DotList } from "./DotList";
import { FilterBar } from "./FilterBar";
import { Legend } from "./Legend";
import { MapCanvas, type CameraApi, type Preview } from "./MapCanvas";
import { Panels, type AgentLine } from "./Panels";
import { Peek } from "./Peek";
import { Strip } from "./Strip";
import { useInsets } from "./useInsets";
import {
  foldKeyIgnored,
  foldWide,
  quietTarget,
  useFold,
  useFoldSidePresent,
} from "../shell/FoldProvider";
import { Shell, type AgentRow } from "../shell/Shell";
import { agentShort } from "../shell/agentShort";
import s from "./map.module.css";

const DAY_MS = 86_400_000;

/** A model and the layouts computed for it; kept so going back to it redoes no layout. */
type Entry = {
  model: MapModel;
  timeline: [number, number][] | null;
  timelineAt: number;
  /** The scale `timeline` was laid out on; the scene takes its labels and agent row from it. */
  scale: Scale | null;
  /** The instrument ring's layout: Rings' positions, and Orbit's flat stand-in. */
  rim: RimLayout | null;
  orbit: [number, number, number][] | null;
  orbitFlat: [number, number][] | null;
};

const PAN = 60;
/** How close the Today button comes in on the busiest group (the zoom line is 1.8). */
const ZOOM_TO_K = 2.4;
/** In Rings zoomed out, the closest a pick frames: short of the zoom line. */
const PICK_OUT_K = 1.6;
/** The grouping's name in the counter strip ("Rings · by folder"). */
const GROUP_NAME: Record<Arrange, string> = {
  folder: "Folder",
  category: "Category",
  topic: "Topic",
  links: "Links",
  time: "Time",
};
/** The keys that move the camera (zoom, pan, fit, Escape). */
const CAMERA_KEYS = new Set([
  "+",
  "=",
  "-",
  "0",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Escape",
]);
/** How long the pointer rests on a dot before it becomes hot. */
const HOT_DELAY_MS = 80;

export function HiveMap({
  payload,
  now,
  inbox,
  writes = EMPTY_WRITES,
}: {
  payload: MapPayload;
  now: number;
  /** How much waits in the inbox, for the rail. */
  inbox?: number;
  /** The write history (`map_writes`): spikes, the hot notes, the feed and the freshness grid. */
  writes?: MapWrites;
}) {
  const [view, setView] = useState<View>("rings");
  const [arrange, setArrange] = useState<Arrange>("folder");
  // Under Group by Topic: the kind whose topics are the groups, "all" for every kind mixed, or
  // null while nothing is chosen (the first kind the hive has is then shown).
  const [pickedKind, setPickedKind] = useState<Kind | "all" | null>(null);
  // The group filter and the selection are kept by name and by key, not by index, so they
  // follow the same group and node when a refresh shifts the indices (see `nodeKey`); people by id.
  const [topicNames, setTopicNames] = useState<string[]>([]);
  const [kinds, setKinds] = useState<NodeKind[]>([]);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [selKey, setSelKey] = useState<string | null>(null);
  const [q, setQ] = useState("");
  // The search box shows every keystroke at once; what it lights (and the dot list after it)
  // follows a moment later, so typing never waits on a 5,000-node pass.
  const dq = useDeferredValue(q);
  const [names, setNames] = useState(true);
  const [hot, setHotNow] = useState<number | null>(null);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const [focusDot, setFocusDot] = useState<number | null>(null);
  // What the filter bar or the detail rail points at; null = nothing.
  const [preview, setPreview] = useState<Preview | null>(null);
  const [fire, setFire] = useState<{ from: number; at: number } | null>(null);
  const cameraRef = useRef<CameraApi | null>(null);
  const hotTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hotRef = useRef<number | null>(null);
  const { fold, togglePanel, openPanel, holdRail } = useFold();
  const rootRef = useRef<HTMLDivElement>(null);
  const sidePresent = useFoldSidePresent();

  // A refresh that delivers the same payload keeps the model, so no layout runs again.
  const sig = useMemo(() => JSON.stringify(payload), [payload]);
  const parsed = useMemo(() => JSON.parse(sig) as MapPayload, [sig]);
  // Models for this payload, by arrangement. Rings has its own per arrangement; Timeline and
  // Orbit draw the folders capped at 8 groups. With 8 folders or fewer that is the same grouping
  // as Rings by folder, so they share its entry: one model, each view with its own layout. With
  // more, they share an "other" entry of their own. Time groups depend on the UTC day only, so
  // they are not rebuilt every minute. Going back to one already seen returns the same object.
  const entries = useMemo(() => new Map<string, Entry>(), [parsed]);
  const dayNow = Math.floor(now / DAY_MS) * DAY_MS;
  const entryOf = (
    key: string,
    groups: (p: MapPayload) => Grouping,
    // The payload the model is built from: all of it, or the notes of one kind of topic.
    from: () => MapPayload = () => parsed,
  ): Entry => {
    let e = entries.get(key);
    if (!e) {
      const p = from();
      e = {
        model: buildModel(p, groups(p)),
        timeline: null,
        timelineAt: 0,
        scale: null,
        rim: null,
        orbit: null,
        orbitFlat: null,
      };
      entries.set(key, e);
    }
    return e;
  };
  const kindRows = useMemo(() => topicKinds(parsed), [parsed]);
  // The kind in force: the one chosen if the hive still has it, else the first it has.
  const kind: Kind | null =
    pickedKind === "all"
      ? null
      : (kindRows.find((r) => r.kind === pickedKind)?.kind ??
        kindRows[0]?.kind ??
        null);
  const kindOptions = useMemo(
    () => [
      ...kindRows.map((r) => [r.kind, KIND_NAMES[r.kind], r.notes] as const),
      ["all", "All kinds"] as const,
    ],
    [kindRows],
  );
  let entry: Entry;
  if (view === "rings" && arrange === "topic" && kind !== null)
    entry = entryOf(
      `rings:topic:${kind}`,
      (p) => grouping(p, "topic", dayNow, 12, kind),
      () => ofKind(parsed, kind),
    );
  else if (view === "rings")
    entry = entryOf(
      arrange === "time" ? `rings:time:${dayNow}` : `rings:${arrange}`,
      () => grouping(parsed, arrange, dayNow),
    );
  else {
    const folder = entryOf("rings:folder", () =>
      grouping(parsed, "folder", dayNow),
    );
    entry =
      folder.model.topics.length <= 8
        ? folder
        : entryOf("other", () => grouping(parsed, "folder", 0, 8));
  }
  const model = entry.model;
  const act = useMemo(() => activity(model, now), [model, now]);
  const marks = useMemo(
    () => writeMarks(model, writes, now),
    [model, writes, now],
  );
  const feedRaw = useMemo(
    () => feedRows(model, writes, now, 6),
    [model, writes, now],
  );
  const grid = useMemo(
    () => freshGrid(model, writes, now, 28, marks),
    [model, writes, now, marks],
  );
  // The busy group: the accent-coloured one on the ring, where the Today button zooms in.
  const busy = useMemo(
    () => busiestGroup(model, writes, marks),
    [model, writes, marks],
  );

  const sel = useMemo(() => nodeIndex(model, selKey), [model, selKey]);
  // Groups and people the model does not have are left out here at once, then dropped from state
  // for good once the model changes (another view family or payload), so a filter never comes
  // back on its own when an earlier model returns.
  useEffect(() => {
    setTopicNames((cur) => {
      const next = cur.filter((name) => topicIndexOf(model, name) !== null);
      return next.length === cur.length ? cur : next;
    });
    setMemberIds((cur) => {
      const next = cur.filter((id) => model.members.some((m) => m.id === id));
      return next.length === cur.length ? cur : next;
    });
  }, [model]);
  const topics = useMemo(
    () =>
      topicNames
        .map((name) => topicIndexOf(model, name))
        .filter((i): i is number => i !== null),
    [model, topicNames],
  );
  const members = useMemo(
    () => memberIds.filter((id) => model.members.some((m) => m.id === id)),
    [model, memberIds],
  );
  // Drop a selection the new payload no longer has.
  if (selKey !== null && sel === null) setSelKey(null);

  const lastUsed = useMemo(
    () => new Map(payload.agents.map((a) => [a.id, a.last_used_at] as const)),
    [payload],
  );

  // Layouts are computed the first time a view is opened, then kept for this model. Only the
  // timeline depends on `now`, so only it is redone when `now` moves.
  const cache = entry;
  const isOrbit = view === "orbit";
  if (view === "rings" || isOrbit) cache.rim ??= rimLayout(model);
  let flatPos: [number, number][];
  if (view === "timeline") {
    if (!cache.timeline || cache.timelineAt !== now) {
      // One pass over the items for the scale, then the same scale for the positions and, in
      // the scene below, for the column labels and the agent row.
      cache.scale = timelineScale(model, now);
      cache.timeline = layout("timeline", model, now, cache.scale);
      cache.timelineAt = now;
    }
    flatPos = cache.timeline;
  } else {
    flatPos = cache.rim!.pos;
  }
  if (isOrbit && !cache.orbit) cache.orbit = orbit(model);
  // Orbit keeps its own copy of those positions: the canvas and the hidden list tell a view
  // switch by a new positions array, so going back to Rings must hand them a different one.
  if (isOrbit && !cache.orbitFlat) cache.orbitFlat = flatPos.slice();
  const pos = isOrbit ? cache.orbitFlat! : flatPos;

  // The hidden list's positions follow the canvas only once a glide has landed, so a view switch
  // never waits on 5,000 buttons' data-x/data-y before its first frame.
  const [listAt, setListAt] = useState({ pos, view, model });
  // Set by the Today button outside Rings: once the switch into Rings has landed, zoom in.
  const wantZoom = useRef(false);
  const zoomRef = useRef<() => void>(() => {});
  const onLanded = useCallback(
    (p: [number, number][], v: View, m: typeof model) => {
      if (wantZoom.current && v === "rings") {
        wantZoom.current = false;
        zoomRef.current();
      }
      // A transition: React may yield to the canvas's frames while it re-renders the list.
      startTransition(() =>
        setListAt((cur) =>
          cur.pos === p && cur.view === v ? cur : { pos: p, view: v, model: m },
        ),
      );
    },
    [],
  );
  // The list's own positions and view, so a view switch within one model changes nothing there
  // until the glide lands. A switch to another model (a new arrangement, or Timeline and Orbit
  // when there are more than 8 folders) re-renders the list at once: its indices are the new
  // model's.
  const listPos = listAt.model === model ? listAt.pos : pos;
  const listView = listAt.model === model ? listAt.view : view;

  const scene = useMemo(
    () =>
      buildScene(
        model,
        view,
        pos,
        act,
        now,
        view === "rings" ? cache.rim : null,
        view === "timeline" ? cache.scale : null,
        marks,
        busy,
      ),
    [model, view, pos, act, now, cache, marks, busy],
  );

  const agentInfo = useMemo(() => {
    const m = new Map<
      string,
      { status: string; selfHosted: boolean; name: string | null }
    >();
    for (const a of payload.agents)
      m.set(a.id, {
        status: agentStatus(a.last_used_at, now),
        selfHosted: a.trust_tier === "self_hosted",
        name: a.name,
      });
    return m;
  }, [payload, now]);
  // The feed names the viewer's own agents as the Agents panel and the rail do (their own name);
  // anyone else's keep what feedRows gives ("<member>, <provider>", "<member>'s agent").
  const feed = useMemo(() => {
    const agentOf = new Map<string, string | null>(
      writes.recent.map((r) => [`${r.note_id}:${r.at}`, r.agent_id]),
    );
    return feedRaw.map((r) => {
      const id = agentOf.get(r.key);
      const name = id ? agentInfo.get(id)?.name : null;
      return name ? { ...r, who: name } : r;
    });
  }, [feedRaw, writes, agentInfo]);
  const agents: AgentRow[] = useMemo(
    () =>
      model.nodes
        .filter((n) => n.kind === "agent" && n.id !== null)
        .map((n) => {
          const info = agentInfo.get(n.id!);
          const status = info?.status ?? "never used";
          return {
            id: n.id!,
            // The caller's own agents carry their name; a colleague's is "<member>, <provider>".
            name: info?.name || n.title,
            status,
            connected: status === "connected",
            lastUsedAt: lastUsed.get(n.id!) ?? null,
          };
        }),
    [model, agentInfo, lastUsed],
  );
  // The Agents panel and the counter strip: the same agents as the rail.
  const agentLines: AgentLine[] = useMemo(
    () =>
      agents.map((a) => {
        const short = agentShort(a.lastUsedAt ?? null, now);
        return {
          id: a.id,
          name: a.name,
          status: a.connected
            ? "live"
            : short === "never"
              ? "never used"
              : `${short} ago`,
          live: a.connected,
        };
      }),
    [agents, now],
  );
  // When anything was last written: the newest write in the history, else the newest change.
  const lastWrite = useMemo(() => {
    const first = writes.recent[0];
    const at = first ? Date.parse(first.at) : NaN;
    if (Number.isFinite(at)) return at;
    return model.nodes.reduce(
      (m, n) => (n.locked ? m : Math.max(m, n.updatedAt)),
      0,
    );
  }, [writes, model]);

  // The zoomed-in level: from 180% in Rings, as the camera settles there. Zoomed in, the rail is
  // held shut and the panels come up; zooming out, or leaving the page, gives the rail back.
  const [zoomed, setZoomed] = useState(false);
  const zoomedRef = useRef(zoomed);
  zoomedRef.current = zoomed;
  const viewNow = useRef(view);
  viewNow.current = view;
  const onSettledK = useCallback(
    (k: number) => setZoomed(zoomedIn(viewNow.current, k)),
    [],
  );
  if (zoomed && view !== "rings") setZoomed(false);
  // A layout effect, before useInsets': the fold has started (`data-folding`) when the insets
  // look, so they wait for its end and measure once.
  useLayoutEffect(() => {
    holdRail(zoomed);
    return () => holdRail(false);
  }, [zoomed, holdRail]);
  // What covers the canvas, for the camera (only where the canvas runs under the glass).
  useInsets(rootRef, cameraRef, `${zoomed}.${fold.panel}.${fold.rail}`);

  const query = dq.trim();
  // In Rings by Links or Time a group's name is a note's title or a month, not a word the user
  // filed by, so the search does not light whole groups by it.
  const groupNames =
    view !== "rings" ||
    arrange === "folder" ||
    arrange === "category" ||
    arrange === "topic";
  // What the filter and the search light, without the selection. The bar's count follows only
  // this, so selecting a dot runs `lit` once (for `on`) and leaves the count alone.
  const base = useMemo(
    () => lit(model, { topics, kinds, members, q: dq, sel: null, groupNames }),
    [model, topics, kinds, members, dq, groupNames],
  );
  const counts = useMemo(() => shown(model, base), [model, base]);
  // With no selection `on` is `base` itself, so the canvas caches keyed on it still hit.
  const on = useMemo(
    () =>
      sel === null
        ? base
        : lit(model, { topics, kinds, members, q: dq, sel, groupNames }),
    [base, model, topics, kinds, members, dq, sel, groupNames],
  );
  const hits = query ? on.filter(Boolean).length : 0;
  const selNode = sel !== null ? model.nodes[sel] : undefined;
  const hotNode = hot !== null ? model.nodes[hot] : undefined;

  // Today's label rules; the canvas adds zoom-driven labels on top when Labels is on.
  const labels = useMemo(() => {
    const near = new Set(selNode?.nb ?? []);
    const out = new Set<number>();
    for (const n of model.nodes) {
      const label =
        on[n.i]! &&
        n.kind !== "root" &&
        (sel === n.i ||
          // Rings names its groups outside the circle, so its hubs carry no label of their own.
          (names && n.kind === "hub" && view === "orbit") ||
          (!!selNode && near.has(n.i) && selNode.nb.length <= 14) ||
          (!!query && hits <= 14) ||
          ((view === "timeline" || kinds.includes("agent")) &&
            n.kind === "agent"));
      if (label) out.add(n.i);
    }
    return out;
  }, [model, on, sel, selNode, names, view, query, hits, kinds]);

  // A pick toggles the selection; selecting frames the dot and its neighbours.
  const posRef = useRef(pos);
  posRef.current = pos;
  const selKeyRef = useRef(selKey);
  selKeyRef.current = selKey;
  const pick = useCallback(
    (i: number) => {
      const key = nodeKey(model, i);
      if (selKeyRef.current === key) return setSelKey(null);
      setSelKey(key);
      // A folded panel opens to show what was selected; a narrow window stacks and never folds.
      if (foldWide()) openPanel();
      // Rings draws no pulses, so nothing fires there.
      if (viewNow.current !== "rings")
        setFire({ from: i, at: performance.now() });
      const p = posRef.current;
      const n = model.nodes[i];
      // Framing the pick never crosses the zoom line: zoomed in it stays in (panning only), and
      // in Rings zoomed out it stays out (the panels come up only when the person zooms in).
      const cam = cameraRef.current;
      if (n && p[i] && cam) {
        if (zoomedRef.current) {
          // Zoomed in, the zoom stays where it is: the map only pans to the note.
          const k = Math.max(cam.k(), ZOOM_IN_K);
          cam.frameOn([p[i]!], k, k);
        } else
          cam.frameOn(
            [p[i]!, ...n.nb.map((j) => p[j]).filter((v) => v !== undefined)],
            1,
            viewNow.current !== "rings" ? 3 : PICK_OUT_K,
          );
      }
    },
    [model, openPanel],
  );
  const canvasPick = useCallback(
    (i: number | null) => {
      if (i === null) setSelKey(null);
      else pick(i);
    },
    [pick],
  );
  // Hot: after 80 ms on a dot (at once for keyboard focus); leaving clears it at once. A dot
  // that becomes hot fires its links.
  const becomeHot = useCallback(
    (i: number | null, at: { x: number; y: number } | null) => {
      if (hotTimer.current) clearTimeout(hotTimer.current);
      hotTimer.current = null;
      if (hotRef.current === i) return;
      hotRef.current = i;
      setHotNow(i);
      setAnchor(
        i === null ? null : (at ?? cameraRef.current?.screenOf(i) ?? null),
      );
      if (i !== null && viewNow.current !== "rings")
        setFire({ from: i, at: performance.now() });
    },
    [],
  );
  const setHot = useCallback(
    (i: number | null, at: { x: number; y: number } | null = null) => {
      if (hotTimer.current) clearTimeout(hotTimer.current);
      hotTimer.current = null;
      if (i === null) return becomeHot(null, null);
      hotTimer.current = setTimeout(() => becomeHot(i, at), HOT_DELAY_MS);
    },
    [becomeHot],
  );
  useEffect(
    () => () => {
      if (hotTimer.current) clearTimeout(hotTimer.current);
    },
    [],
  );
  const onFocusDot = useCallback(
    (i: number | null) => {
      setFocusDot(i);
      becomeHot(i, null);
    },
    [becomeHot],
  );
  // A hot dot that a refresh removed is no longer hot.
  if (hot !== null && !model.nodes[hot]) {
    hotRef.current = null;
    setHotNow(null);
  }

  // The soft dim: the hot dot's neighbourhood (no selection), or what a preview points at: the
  // filter with the previewed list as that one entry, the other lists and the search kept.
  const soft = useMemo(() => {
    if (preview) {
      const keep = lit(model, {
        topics: preview.topic != null ? [preview.topic] : topics,
        kinds: preview.kind != null ? [preview.kind] : kinds,
        members: preview.member != null ? [preview.member] : members,
        q: dq,
        sel: null,
        groupNames,
      });
      const out = new Set<number>();
      keep.forEach((v, i) => v && out.add(i));
      return out;
    }
    if (hot !== null && sel === null)
      return new Set([hot, ...(model.nodes[hot]?.nb ?? [])]);
    return null;
  }, [model, preview, hot, sel, topics, kinds, members, dq, groupNames]);
  // While a preview is on, the canvas also lights what it points at, so a row the filter leaves
  // out still shows: its dots at full strength, the rest of the filter at the soft dim.
  const drawn = useMemo(
    () => (preview && soft ? on.map((v, i) => v || soft.has(i)) : on),
    [on, preview, soft],
  );

  const switchView = (v: View) => {
    if (v !== "rings") wantZoom.current = false;
    setView(v);
    setHot(null);
    cameraRef.current?.fitView();
  };

  // The Today button: zoomed out, it zooms in on the busiest group (switching to Rings first);
  // zoomed in, it fits the map again.
  // The group's slots and its name outside the spikes: the frame's centre lies outward of the
  // rim, so the busy group faces the free area with its spikes and name in view, and the rest of
  // the ring runs off behind it.
  const zoomToBusiest = () => {
    const rim = cache.rim;
    const g = busy;
    const points: [number, number][] =
      rim && g !== null ? (rim.order[g] ?? []).map((i) => rim.pos[i]!) : [];
    const name = g !== null ? rim?.labels[g] : undefined;
    if (name) points.push([name.x, name.y]);
    cameraRef.current?.frameOn(
      points.length > 0 ? points : [[500, 380]],
      ZOOM_IN_K,
      ZOOM_TO_K,
    );
  };
  zoomRef.current = zoomToBusiest;
  const jumpToday = () => {
    if (zoomed) return cameraRef.current?.fitView();
    if (view !== "rings") {
      wantZoom.current = true;
      return switchView("rings");
    }
    zoomToBusiest();
  };

  // Any other way of moving the map, or of changing what Rings shows, cancels a pending zoom.
  const cancelZoom = useCallback(() => {
    wantZoom.current = false;
  }, []);

  const changeArrange = (a: Arrange) => {
    if (a === arrange) return;
    cancelZoom();
    setArrange(a);
    // The group filter and the preview name groups of the old arrangement.
    setTopicNames([]);
    setPreview(null);
    setHot(null);
    cameraRef.current?.fitView();
  };

  const changeKind = (k: string) => {
    cancelZoom();
    setPickedKind(k as Kind | "all");
    // As with a new arrangement: the group filter names groups of the old one.
    setTopicNames([]);
    setPreview(null);
    setHot(null);
    setSelKey(null);
    cameraRef.current?.fitView();
  };

  const filter =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setSelKey(null);
    };

  // Keys when focus is not in a text field, and only ones no other component handled (a popover,
  // radio group or dialog keeps its own arrows and Escape).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // `]` follows the fold keys' own rule, which lets AltGr and Option type it.
      if (e.key === "]") {
        if (foldKeyIgnored(e) || !sidePresent("panel") || !foldWide()) return;
        e.preventDefault();
        togglePanel();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (quietTarget(e.target)) return;
      const cam = cameraRef.current;
      // A key that moves the camera itself cancels a pending zoom.
      if (CAMERA_KEYS.has(e.key)) cancelZoom();
      switch (e.key) {
        case "+":
        case "=":
          cam?.zoomBy(1.25);
          break;
        case "-":
          cam?.zoomBy(1 / 1.25);
          break;
        case "0":
          cam?.fitView();
          break;
        case "ArrowLeft":
          cam?.panBy(PAN, 0);
          break;
        case "ArrowRight":
          cam?.panBy(-PAN, 0);
          break;
        case "ArrowUp":
          cam?.panBy(0, PAN);
          break;
        case "ArrowDown":
          cam?.panBy(0, -PAN);
          break;
        case "Escape":
          setSelKey(null);
          cam?.fitView();
          break;
        case "/":
          document.getElementById("hv-search")?.focus();
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePanel, sidePresent, cancelZoom]);

  return (
    <div
      ref={rootRef}
      className={s.root}
      data-zoomed={zoomed ? "" : undefined}
      data-busy={busy ?? ""}
    >
      <Shell current="map" agents={agents} inbox={inbox} now={now} />
      <main aria-label="Hive map" className={s.panel}>
        <Strip
          view={
            view === "rings"
              ? "Rings"
              : view === "timeline"
                ? "Timeline"
                : "Orbit"
          }
          grouping={view === "rings" ? GROUP_NAME[arrange] : null}
          items={counts.total}
          today={act.today}
          links={parsed.links.length}
          live={agentLines.filter((a) => a.live).length}
          agents={agentLines.length}
          lastWrite={lastWrite}
          now={now}
          needs={inbox ?? 0}
        />
        <TopBar
          view={view}
          onView={switchView}
          arrange={arrange}
          onArrange={changeArrange}
          kinds={kindRows.length > 0 ? kindOptions : []}
          kind={kind ?? "all"}
          onKind={changeKind}
          filter={
            <FilterBar
              model={model}
              heading={view === "rings" ? GROUP_HEADING[arrange] : "Topics"}
              rings={view === "rings"}
              topics={topics}
              onTopics={filter((next: number[]) =>
                setTopicNames(
                  next.flatMap((t) => {
                    const name = model.topics[t]?.name;
                    return name === undefined ? [] : [name];
                  }),
                ),
              )}
              kinds={kinds}
              onKinds={filter(setKinds)}
              members={members}
              onMembers={filter(setMemberIds)}
              q={q}
              onQ={filter(setQ)}
              onClearSearch={() => filter(setQ)("")}
              counts={counts}
              truncated={model.truncated}
              onClearAll={() => {
                setTopicNames([]);
                setKinds([]);
                setMemberIds([]);
                setQ("");
                setSelKey(null);
              }}
              onPreview={setPreview}
            />
          }
          today={
            <TodayButton
              today={act.today}
              needs={inbox ?? 0}
              open={zoomed}
              controls="hv-panels"
              onToggle={jumpToday}
            />
          }
        />
        <div className={s.stageFit} data-map-stage="">
          <MapCanvas
            model={model}
            scene={scene}
            view={view}
            pos={pos}
            orbit={isOrbit ? cache.orbit : null}
            lit={drawn}
            soft={soft}
            preview={preview}
            hot={hot}
            sel={sel}
            focusRing={focusDot}
            labelsOn={names}
            onNames={() => setNames((v) => !v)}
            legend={
              <Legend
                rings={view === "rings"}
                hubs={view === "rings" ? "Group hub" : "Topic hub"}
              />
            }
            labels={labels}
            onHover={setHot}
            onPick={canvasPick}
            cameraRef={cameraRef}
            fire={fire}
            onLanded={onLanded}
            onSettledK={onSettledK}
            onFit={cancelZoom}
            onUserCamera={cancelZoom}
          />
          <DotList
            model={model}
            pos={listPos}
            view={listView}
            lit={on}
            sel={sel}
            onFocusDot={onFocusDot}
            onPick={pick}
          />
        </div>
        {hotNode && anchor && (
          <Peek
            node={hotNode}
            model={model}
            owner={
              model.members.find((m) => m.id === hotNode.member)?.name ?? null
            }
            now={now}
            anchor={anchor}
          />
        )}
        <Panels
          model={model}
          act={act}
          feed={feed}
          grid={grid}
          agents={agentLines}
          now={now}
          inbox={inbox ?? 0}
          members={members}
          onMembers={filter(setMemberIds)}
          onPreview={setPreview}
          onPick={pick}
          shown={zoomed}
        />
      </main>
      <DetailRail
        model={model}
        sel={sel}
        agentInfo={agentInfo}
        now={now}
        onPick={pick}
        onHot={setHot}
        onPreview={setPreview}
        onClear={() => setSelKey(null)}
      />
    </div>
  );
}
