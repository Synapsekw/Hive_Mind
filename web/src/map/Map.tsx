"use client";
import { FindMemory } from "../shell/FindMemory";

// Both views share the current grouping, filters and stable note keys.
import {
  useDeferredValue,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { activity, agentStatus, buildModel } from "./graph";
import { HistoryView } from "./HistoryView";
import { WheelReader } from "./WheelReader";
import { wheelItems } from "./wheel";
import { useMemoryActivity } from "./useMemoryActivity";
import { useRingSignals } from "./ringSignals";
import { agoWords } from "./ago";
import { rimLayout, type RimLayout } from "./rim";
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
import { zoomedIn } from "./zoomState";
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
  rim: RimLayout | null;
};

const PAN = 60;
/** How close the Today button comes in on the busiest group (the zoom line is 1.8). */
const ZOOM_TO_K = 2.3;
/** In Rings zoomed out, the closest a pick frames: short of the zoom line. */
const PICK_OUT_K = 1.6;
/** Name for a group step in the wheel. */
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
  historyUnavailable,
  initialNote,
  demo = false,
  sampleActivity,
}: {
  payload: MapPayload;
  now: number;
  /** How much waits in the inbox, for the rail. */
  inbox?: number;
  /** The write history (`map_writes`): spikes, the hot notes, the feed and the freshness grid. */
  writes?: MapWrites;
  historyUnavailable?: boolean;
  initialNote?: string;
  demo?: boolean;
  sampleActivity?: unknown;
}) {
  // A single map. Expand its controls in place for search, filtering and precise camera tools.
  const [toolsOpen, setToolsOpen] = useState(false);
  const full = !toolsOpen;
  const openTools = useCallback((search: boolean) => {
    setToolsOpen(true);
    if (search)
      requestAnimationFrame(() =>
        document.getElementById("hv-search")?.focus(),
      );
  }, []);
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
  const recentSignals = useRingSignals(payload, writes, now);
  const [focusedActor, setFocusedActor] = useState<string>();
  const actors = useMemoryActivity(payload, sampleActivity, !demo);
  const signals = useMemo(
    () => ({
      ...recentSignals,
      live: demo && !sampleActivity ? recentSignals.live : new Map(),
      trails: demo && !actors.length ? recentSignals.trails : [],
      actors,
      focus: actors.some((a) => a.id === focusedActor)
        ? focusedActor
        : undefined,
    }),
    [actors, recentSignals, focusedActor, sampleActivity, demo],
  );
  const [browseKey, setBrowseKey] = useState<string | null>(null);
  const [historyDay, setHistoryDay] = useState<string>();
  const [expanded, setExpanded] = useState(false);
  const cameraRef = useRef<CameraApi | null>(null);
  const hotTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hotRef = useRef<number | null>(null);
  const { fold, togglePanel, openPanel, closeRail } = useFold();
  const rootRef = useRef<HTMLDivElement>(null);
  const sidePresent = useFoldSidePresent();

  // A refresh that delivers the same payload keeps the model, so no layout runs again.
  const sig = useMemo(() => JSON.stringify(payload), [payload]);
  const parsed = useMemo(() => JSON.parse(sig) as MapPayload, [sig]);
  // Retain one model per arrangement across view changes.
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
        rim: null,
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
  if (arrange === "topic" && kind !== null)
    entry = entryOf(
      `rings:topic:${kind}`,
      (p) => grouping(p, "topic", dayNow, 12, kind),
      () => ofKind(parsed, kind),
    );
  else
    entry = entryOf(
      arrange === "time" ? `rings:time:${dayNow}` : `rings:${arrange}`,
      () => grouping(parsed, arrange, dayNow),
    );
  const model = entry.model;
  const act = useMemo(() => activity(model, now), [model, now]);
  const marks = useMemo(
    () => writeMarks(model, writes, now),
    [model, writes, now],
  );
  const feedRaw = useMemo(
    () => feedRows(model, writes, now, 50),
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

  const rim = (entry.rim ??= rimLayout(model));
  const pos = rim.pos;
  const scene = useMemo(
    () => buildScene(model, "rings", pos, act, now, rim, null, marks, busy),
    [model, pos, act, now, rim, marks, busy],
  );
  const wantZoom = useRef(false);
  const zoomRef = useRef<() => void>(() => {});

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
            connected: demo
              ? status === "connected"
              : actors.some((a) => a.agent === n.id),
            lastUsedAt: lastUsed.get(n.id!) ?? null,
          };
        }),
    [model, agentInfo, lastUsed, actors, demo],
  );
  // The Agents panel: the same agents as the rail.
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
              : short === "now"
                ? "last used just now"
                : `last used ${short} ago`,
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

  // The zoomed-in level: from 180% in Rings, as the camera settles there. Dismiss temporary
  // navigation labels as the reader opens.
  const [zoomed, setZoomed] = useState(false);
  const [showEmpty, setShowEmpty] = useState(false);
  useEffect(() => {
    if (fold.panel === "shut" || zoomed) setShowEmpty(false);
  }, [fold.panel, zoomed]);
  const zoomedRef = useRef(zoomed);
  zoomedRef.current = zoomed;
  const viewNow = useRef(view);
  viewNow.current = view;
  const onSettledK = useCallback(
    (k: number) => setZoomed(zoomedIn(viewNow.current, k)),
    [],
  );
  if (zoomed && view !== "rings") setZoomed(false);
  useLayoutEffect(() => {
    if (zoomed) closeRail();
  }, [closeRail, zoomed]);
  // What covers the canvas, for the camera (only where the canvas runs under the glass).
  useInsets(
    rootRef,
    cameraRef,
    view +
      String(full) +
      String(showEmpty || sel !== null) +
      `${zoomed}.${fold.panel}`,
  );

  const query = dq.trim();
  // In Rings by Links or Time a group's name is a note's title or a month, not a word the user
  // filed by, so the search does not light whole groups by it.
  const groupNames =
    arrange === "folder" || arrange === "category" || arrange === "topic";
  // What the filter and the search light, without the selection. The bar's count follows only
  // this, so selecting a dot runs `lit` once (for `on`) and leaves the count alone.
  const base = useMemo(
    () => lit(model, { topics, kinds, members, q: dq, sel: null, groupNames }),
    [model, topics, kinds, members, dq, groupNames],
  );
  const filteredFeed = useMemo(
    () => feed.filter((r) => base[r.node]).slice(0, 6),
    [feed, base],
  );
  const recent = filteredFeed[0];
  const items = useMemo(
    () =>
      wheelItems(
        rim.order,
        base.map((v, i) => v && !model.nodes[i].locked),
      ),
    [model, rim, base],
  );
  const slots = useMemo(
    () => new Map(items.map((item, j) => [nodeKey(model, item.i), j])),
    [items, model],
  );
  const startAt = useMemo(
    () =>
      items.findIndex(
        (item) => item.group === busy && model.nodes[item.i].kind === "note",
      ),
    [items, model, busy],
  );
  const at =
    (browseKey ? slots.get(browseKey) : undefined) ??
    (selKey ? slots.get(selKey) : undefined) ??
    (startAt < 0 ? 0 : startAt);
  // Keep the same note on the reading line even when a new write changes rim order.
  const currentKey = nodeKey(model, items[at]?.i ?? null);
  useEffect(() => {
    if (zoomed && currentKey && browseKey !== currentKey)
      setBrowseKey(currentKey);
  }, [zoomed, currentKey, browseKey]);
  const byIndex = useMemo(
    () => new Map(items.map((node, i) => [node.i, i])),
    [items],
  );
  const reader = useMemo(
    () => ({ items, at, slots: byIndex }),
    [items, at, byIndex],
  );
  const choose = (i: number) => {
    setBrowseKey(nodeKey(model, i));
    setSelKey(null);
  };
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
          (!!selNode && near.has(n.i) && selNode.nb.length <= 14) ||
          (!!query && hits <= 14) ||
          (kinds.includes("agent") && n.kind === "agent"));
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
      setShowEmpty(false);
      setBrowseKey(key);
      if (selKeyRef.current === key) return setSelKey(null);
      setSelKey(key);
      // A folded panel opens to show what was selected; a narrow window stacks and never folds.
      if (foldWide()) openPanel();
      const p = posRef.current;
      const n = model.nodes[i];
      // Framing the pick never crosses the zoom line: zoomed in it stays in (panning only), and
      // in Rings zoomed out it stays out (the panels come up only when the person zooms in).
      const cam = cameraRef.current;
      if (n && p[i] && cam) {
        if (!zoomedRef.current)
          cam.frameOn(
            [p[i]!, ...n.nb.map((j) => p[j]).filter((v) => v !== undefined)],
            1,
            PICK_OUT_K,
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
    },
    [],
  );
  const setHot = useCallback(
    (i: number | null, at: { x: number; y: number } | null = null) => {
      if (hotTimer.current) clearTimeout(hotTimer.current);
      hotTimer.current = null;
      if (i === null || full) return becomeHot(i, at);
      hotTimer.current = setTimeout(() => becomeHot(i, at), HOT_DELAY_MS);
    },
    [becomeHot, full],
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
    if (!full && hot !== null && sel === null)
      return new Set([hot, ...(model.nodes[hot]?.nb ?? [])]);
    return null;
  }, [full, model, preview, hot, sel, topics, kinds, members, dq, groupNames]);
  // While a preview is on, the canvas also lights what it points at, so a row the filter leaves
  // out still shows: its dots at full strength, the rest of the filter at the soft dim.
  const drawn = useMemo(
    () => (preview && soft ? on.map((v, i) => v || soft.has(i)) : on),
    [on, preview, soft],
  );

  const switchView = (v: View) => {
    if (v === "timeline") {
      wantZoom.current = false;
      setHistoryDay(undefined);
    }
    setPreview(null);
    setView(v);
    setHot(null);
    cameraRef.current?.fitView();
  };

  // Both zoom actions enter the same dial. The selected slot (or busiest group)
  // determines the reading point, independent of the current camera position.
  const zoomToBusiest = () => {
    const api = cameraRef.current;
    if (api) api.zoomBy(ZOOM_TO_K / api.k());
  };
  zoomRef.current = zoomToBusiest;
  useEffect(() => {
    if (view !== "rings" || !wantZoom.current) return;
    const id = requestAnimationFrame(() => {
      if (!wantZoom.current) return;
      wantZoom.current = false;
      zoomRef.current();
    });
    return () => cancelAnimationFrame(id);
  }, [view]);
  const showNote = (i: number) => {
    setHot(null);
    choose(i);
    if (view !== "rings") {
      wantZoom.current = true;
      switchView("rings");
    } else if (!zoomed) zoomToBusiest();
  };
  const jumpToday = () => {
    if (zoomed) return cameraRef.current?.fitView();
    setBrowseKey(selKey);
    if (view !== "rings") {
      wantZoom.current = true;
      return switchView("rings");
    }
    zoomToBusiest();
  };

  const enter = (i: number | null) => {
    if (i !== null) {
      const n = model.nodes[i];
      if (n.kind === "agent" || n.locked) {
        openTools(false);
        pick(i);
        return;
      }
      if (n.kind === "note" || n.kind === "file") {
        showNote(i);
        return;
      }
      const first = items.find((slot) => slot.group === n.topic);
      if (first) {
        showNote(first.i);
        return;
      }
    }
    if (items.length && !zoomed) jumpToday();
  };
  const enterRef = useRef(enter);
  enterRef.current = enter;
  const enterDot = useCallback((i: number) => enterRef.current(i), []);
  // Any other way of moving the map, or of changing what Rings shows, cancels a pending zoom.
  const cancelZoom = useCallback(() => {
    wantZoom.current = false;
  }, []);

  const changeArrange = (a: Arrange) => {
    if (a === arrange) return;
    cancelZoom();
    setBrowseKey(null);
    setArrange(a);
    // The group filter and the preview name groups of the old arrangement.
    setTopicNames([]);
    setPreview(null);
    setHot(null);
    cameraRef.current?.fitView();
  };

  const changeKind = (k: string) => {
    cancelZoom();
    setBrowseKey(null);
    setPickedKind(k as Kind | "all");
    // As with a new arrangement: the group filter names groups of the old one.
    setTopicNames([]);
    setPreview(null);
    setHot(null);
    setSelKey(null);
    cameraRef.current?.fitView();
  };

  const member = payload.members.find((m) => m.is_me)?.id;
  const [readKey, setReadKey] = useState<string | null>(null);
  const [resultIndex, setResultIndex] = useState(0);
  const restoreOnce = useRef(false);
  useLayoutEffect(() => {
    if (restoreOnce.current || !member) return;
    restoreOnce.current = true;
    const pinned =
      initialNote &&
      model.nodes.find(
        (n) => n.kind === "note" && n.id === initialNote && !n.locked,
      );
    if (pinned && !window.history.state?.hmWheel) {
      const key = nodeKey(model, pinned.i);
      setReadKey(key);
      setBrowseKey(key);
      const frame = requestAnimationFrame(() => enterRef.current(pinned.i));
      return () => {
        cancelAnimationFrame(frame);
        restoreOnce.current = false;
      };
    }
    const state = window.history.state?.hmWheel;
    if (!state || state.member !== member || state.path !== location.pathname)
      return;
    const { current, reading } = state;
    if (
      current &&
      !model.nodes.some((n) => nodeKey(model, n.i) === current && !n.locked)
    )
      return;
    setQ(state.q);
    setMemberIds(state.members);
    setTopicNames(state.names);
    setKinds(state.kinds);
    setArrange(state.arrange);
    setPickedKind(state.kind);
    setBrowseKey(current);
    setReadKey(reading);
    setView(state.view);
    if (state.view === "rings" && state.zoomed) {
      const frame = requestAnimationFrame(() =>
        requestAnimationFrame(() => zoomRef.current()),
      );
      return () => {
        cancelAnimationFrame(frame);
        restoreOnce.current = false;
      };
    }
  }, [member]);
  useEffect(() => {
    if (!member || q !== dq) return;
    const state = {
      member,
      path: location.pathname,
      current: currentKey,
      reading: zoomed ? readKey : null,
      q,
      names: topicNames,
      kinds,
      members: memberIds,
      arrange,
      kind: pickedKind,
      view,
      zoomed,
    };
    const remember = () => {
      if (location.pathname === state.path)
        window.history.replaceState(
          { ...window.history.state, hmWheel: state },
          "",
          location.href,
        );
    };
    const leave = (ev: MouseEvent) => {
      if ((ev.target as Element)?.closest?.("a[href]")) remember();
    };
    document.addEventListener("click", leave, true);
    window.addEventListener("pagehide", remember);
    return () => {
      document.removeEventListener("click", leave, true);
      window.removeEventListener("pagehide", remember);
    };
  }, [
    member,
    currentKey,
    readKey,
    q,
    dq,
    topicNames,
    kinds,
    memberIds,
    arrange,
    pickedKind,
    view,
    zoomed,
  ]);
  const resetSearch = () => {
    setTopicNames([]);
    setKinds([]);
    setMemberIds([]);
    setQ("");
    setSelKey(null);
    setResultIndex(0);
  };
  const openMatch = (index: number) => {
    if (!items[index]) return;
    const n = items[index].i;
    setReadKey(nodeKey(model, n));
    setToolsOpen(false);
    showNote(n);
  };
  const activeResult = Math.min(resultIndex, Math.max(0, items.length - 1));
  const searchKeys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (
      (e.target as Element).id !== "hv-search" ||
      !q.trim() ||
      e.nativeEvent.isComposing
    )
      return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (q === dq) openMatch(activeResult);
    }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
      e.preventDefault();
      setResultIndex(
        (activeResult + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
          items.length,
      );
    }
  };

  const filter =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setBrowseKey(null);
      setSelKey(null);
    };

  // Keys when focus is not in a text field, and only ones no other component handled (a popover,
  // radio group or dialog keeps its own arrows and Escape).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (
        full &&
        !quietTarget(e.target) &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        if (e.key === "/" || e.key === "]") {
          e.preventDefault();
          openTools(e.key === "/");
          return;
        }
        if (e.key === "Escape" && viewNow.current === "timeline") {
          setView("rings");
          return;
        }
        if (
          viewNow.current === "rings" &&
          !zoomedRef.current &&
          [
            "+",
            "=",
            "ArrowUp",
            "ArrowDown",
            "ArrowLeft",
            "ArrowRight",
          ].includes(e.key)
        ) {
          e.preventDefault();
          const api = cameraRef.current;
          if (api) api.zoomBy(ZOOM_TO_K / api.k());
          return;
        }
      }
      // `]` follows the fold keys' own rule, which lets AltGr and Option type it.
      if (e.key === "]") {
        if (foldKeyIgnored(e) || !sidePresent("panel") || !foldWide()) return;
        e.preventDefault();
        if (!selKeyRef.current && !showEmpty) {
          setShowEmpty(true);
          openPanel();
        } else {
          setShowEmpty(false);
          togglePanel();
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (quietTarget(e.target)) return;
      const cam = cameraRef.current;
      if (!cam && e.key !== "/") return;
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
  }, [
    togglePanel,
    openPanel,
    showEmpty,
    sidePresent,
    cancelZoom,
    full,
    openTools,
  ]);

  return (
    <div
      ref={rootRef}
      onKeyDownCapture={searchKeys}
      className={s.root}
      data-map-shell=""
      data-full={full ? "" : undefined}
      data-tools={full ? undefined : ""}
      data-zoomed={zoomed ? "" : undefined}
      data-empty-panel={sel === null && !showEmpty ? "" : undefined}
      data-busy={busy ?? ""}
    >
      <Shell current="map" agents={agents} inbox={inbox} now={now} />
      <main aria-label="Hive map" className={s.panel}>
        <TopBar
          full={full}
          filtered={
            !!(query || members.length || topics.length || kinds.length)
          }
          onWorkspace={openTools}
          onFull={() => {
            setToolsOpen(false);
            setHot(null);
            setSelKey(null);
            setPreview(null);
            if (!zoomed) cameraRef.current?.fitView();
            requestAnimationFrame(() =>
              document.getElementById("hv-tools")?.focus(),
            );
          }}
          view={view}
          onView={switchView}
          arrange={arrange}
          onArrange={changeArrange}
          kinds={kindRows.length > 0 ? kindOptions : []}
          kind={kind ?? "all"}
          onKind={changeKind}
          finder={<FindMemory q={q} clear={resetSearch} />}
          filter={
            <FilterBar
              model={model}
              heading={GROUP_HEADING[arrange]}
              rings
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
              onQ={filter((v: string) => {
                setQ(v);
                setResultIndex(0);
              })}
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
        {view === "timeline" ? (
          <div className={s.altView} data-view="timeline">
            <HistoryView
              unavailable={historyUnavailable}
              model={model}
              writes={writes}
              now={now}
              lit={base}
              initialDay={historyDay}
              onPick={showNote}
            />
          </div>
        ) : (
          <>
            <div className={s.stageFit} data-map-stage="">
              <MapCanvas
                full={full}
                onEnter={enter}
                model={model}
                scene={scene}
                pos={pos}
                reader={zoomed ? reader : undefined}
                signals={signals}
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
                    rings
                    hubs={view === "rings" ? "Group hub" : "Topic hub"}
                  />
                }
                labels={labels}
                onHover={setHot}
                onPick={canvasPick}
                cameraRef={cameraRef}
                onSettledK={onSettledK}
                onFit={cancelZoom}
                onUserCamera={cancelZoom}
              />
              {!zoomed && (!items.length || (!full && !!query)) && (
                <section
                  className={s.results}
                  data-map-overlay=""
                  aria-label="Map results"
                >
                  {items.length > 0 ? (
                    <>
                      <strong>
                        {items.length}{" "}
                        {items.length === 1 ? "match" : "matches"} on map
                      </strong>
                      {items
                        .slice(
                          Math.max(0, activeResult - 2),
                          Math.max(0, activeResult - 2) + 5,
                        )
                        .map((item) => {
                          const n = model.nodes[item.i];
                          return (
                            <button
                              key={item.i}
                              data-current={
                                item.i === items[activeResult]?.i || undefined
                              }
                              type="button"
                              onClick={() => openMatch(byIndex.get(item.i)!)}
                            >
                              {n.title}
                              <small>
                                {n.kind} · {n.folder}
                              </small>
                            </button>
                          );
                        })}
                    </>
                  ) : (
                    <strong role="status">
                      {query || kinds.length || topics.length || members.length
                        ? "No matching readable items"
                        : "No readable notes yet"}
                    </strong>
                  )}
                  {query || kinds.length || topics.length || members.length ? (
                    <button type="button" onClick={resetSearch}>
                      Clear map filters
                    </button>
                  ) : (
                    <>
                      <a href="/vault?new=1">Write a private note</a>
                      <a href="/gallery?approved=1">Approved library</a>
                      <a href="/settings?tab=agents&connect=1">Connect AI</a>
                    </>
                  )}
                </section>
              )}
              {zoomed ? (
                <WheelReader
                  full={full}
                  reader={reader}
                  model={model}
                  now={now}
                  camera={cameraRef}
                  onChoose={choose}
                  opened={readKey}
                  setOpened={setReadKey}
                  group={GROUP_NAME[arrange]}
                  expanded={expanded}
                  onExpand={() => setExpanded((v) => !v)}
                  demo={demo}
                />
              ) : (
                <div className={s.overview}>
                  {full && (
                    <>
                      <div className={s.hud}>
                        <strong>
                          {model.topics.length}{" "}
                          {arrange === "folder" ? "folder" : "group"}
                          {model.topics.length === 1 ? "" : "s"}
                        </strong>
                        <div>
                          {counts.shown !== counts.total
                            ? counts.shown + " of "
                            : ""}
                          {counts.total} items{" "}
                          {historyUnavailable ? (
                            <button
                              type="button"
                              onClick={() => location.reload()}
                            >
                              History unavailable · Retry
                            </button>
                          ) : (
                            lastWrite > 0 && (
                              <>
                                ·{" "}
                                {writes.recent.length
                                  ? "Last write"
                                  : "Last change"}{" "}
                                {agoWords(now - lastWrite)}
                              </>
                            )
                          )}
                        </div>
                      </div>
                      {items.length > 0 ? (
                        <>
                          <span className={s.hint}>
                            Pick a {arrange === "folder" ? "folder" : "group"}{" "}
                            or scroll up to zoom in
                          </span>
                          <button
                            type="button"
                            className={s.enter}
                            data-map-overlay=""
                            onClick={jumpToday}
                          >
                            Zoom in
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 20 20"
                              fill="none"
                              aria-hidden="true"
                              stroke="currentColor"
                              strokeWidth="1.55"
                              strokeLinecap="round"
                            >
                              <circle cx="8.5" cy="8.5" r="6.4" />
                              <path d="M13.5 13.5 18 18M8.5 5.5v6m-3-3h6" />
                            </svg>
                          </button>
                        </>
                      ) : null}
                    </>
                  )}
                </div>
              )}
              {full && items.length > 0 && !zoomed && actors.length > 0 && (
                <div
                  className={s.participants}
                  aria-label="Memory activity"
                  data-map-overlay=""
                >
                  {actors.map((a) => (
                    <button
                      type="button"
                      key={a.id}
                      data-memory={a.kind}
                      data-slot={a.slot}
                      aria-pressed={a.id === focusedActor}
                      onClick={() =>
                        setFocusedActor(
                          focusedActor === a.id ? undefined : a.id,
                        )
                      }
                      title={
                        a.name +
                        (a.agent ? " · " + a.owner + "’s agent" : "") +
                        (a.note ? " · " + a.title : "")
                      }
                    >
                      <strong>
                        <span aria-hidden="true">{a.agent ? "✧" : "●"}</span>{" "}
                        {a.name}
                      </strong>
                      {a.agent && <small>{a.owner}’s agent</small>}
                      <span>
                        {a.kind === "write"
                          ? "✎ Wrote"
                          : a.kind === "read"
                            ? "◉ Read"
                            : a.agent
                              ? "Active"
                              : "On the map"}
                      </span>
                      {a.note && <small>{a.title}</small>}
                    </button>
                  ))}
                </div>
              )}
              {recent?.hot && (!zoomed || full) && (
                <button
                  type="button"
                  data-map-overlay=""
                  className={s.latest}
                  data-latest=""
                  onClick={() => showNote(recent.node)}
                >
                  <span>{recent.who} updated</span>
                  <strong>{recent.where} ↗</strong>
                </button>
              )}
              <div inert={zoomed}>
                <DotList
                  model={model}
                  pos={pos}
                  view="rings"
                  lit={on}
                  sel={sel}
                  onFocusDot={onFocusDot}
                  onPick={full ? enterDot : pick}
                />
              </div>
            </div>
            {!zoomed &&
              (!full || hotNode?.kind === "agent" || hotNode?.locked) &&
              hotNode &&
              anchor && (
                <Peek
                  node={hotNode}
                  model={model}
                  owner={
                    model.members.find((m) => m.id === hotNode.member)?.name ??
                    null
                  }
                  now={now}
                  anchor={anchor}
                />
              )}
            <Panels
              full={full}
              model={model}
              act={act}
              feed={filteredFeed}
              expanded={!full && expanded}
              current={items[at]?.i ?? null}
              writes={writes}
              lit={base}
              onBrowse={choose}
              onHistory={(day) => {
                switchView("timeline");
                setHistoryDay(day);
              }}
              grid={grid}
              agents={agentLines}
              now={now}
              inbox={inbox ?? 0}
              members={members}
              onMembers={filter(setMemberIds)}
              onPreview={setPreview}
              onPick={choose}
              shown={zoomed}
            />
          </>
        )}
      </main>
      {!full && view === "rings" && !zoomed && (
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
      )}
    </div>
  );
}
