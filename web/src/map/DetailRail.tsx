// The side panel: what the selected note is, who wrote it and what it connects to; with nothing
// selected, a line saying so (today's activity is in the zoomed-in map's panels). Every title is
// rendered as a text node.
import Link from "next/link";
import { Fragment, useLayoutEffect, useRef } from "react";
import type { Preview } from "./MapCanvas";
import type { MapModel, ModelNode } from "./types";
import { KIND_NAMES } from "../topics/types";
import { foldWide, useFold, useFoldSide } from "../shell/FoldProvider";
import { Shape } from "./Shape";
import { focusHome } from "./focusHome";
import s from "./map.module.css";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function date(t: number, now: number): string {
  const d = new Date(t);
  const base = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return d.getUTCFullYear() === new Date(now).getUTCFullYear()
    ? base
    : `${base} ${d.getUTCFullYear()}`;
}

function Facts({
  model,
  n,
  owner,
  now,
}: {
  model: MapModel;
  n: ModelNode;
  owner: string;
  now: number;
}) {
  const folder = n.folder ?? "";
  if (n.locked)
    return (
      <p className={s.meta}>
        {folder ? `${folder}. ` : ""}
        {owner} has not shared this, so you see where it sits but not what it
        says.
      </p>
    );
  return (
    <>
      <dl className={s.facts}>
        {n.path && (
          <>
            <dt>Path</dt>
            <dd title={n.path}>{n.path}</dd>
          </>
        )}
        <dt>Folder</dt>
        <dd>{folder}</dd>
        {n.held && (
          <>
            <dt>Topics</dt>
            <dd>
              {n.held.map((t, i) => (
                <Fragment key={i}>
                  {i > 0 && ", "}
                  {t.name} <span className={s.meta}>{KIND_NAMES[t.kind]}</span>
                </Fragment>
              ))}
            </dd>
          </>
        )}
        <dt>Owner</dt>
        <dd>{owner}</dd>
        <dt>Written</dt>
        <dd>{date(n.createdAt, now)}</dd>
        <dt>Changed</dt>
        <dd>{date(n.updatedAt, now)}</dd>
      </dl>
      {n.byAgent && <p className={s.meta}>Written by an agent</p>}
    </>
  );
}

function Selected({
  model,
  n,
  status,
  selfHosted,
  now,
  onPick,
  onHot,
  onClear,
}: {
  model: MapModel;
  n: ModelNode;
  status: string;
  selfHosted: boolean;
  now: number;
  onPick: (i: number) => void;
  onHot: (i: number | null) => void;
  onClear: () => void;
}) {
  const nameOf = (id: string | null) =>
    model.members.find((m) => m.id === id)?.name ?? "Someone";
  const owner = nameOf(n.member);
  const nbs = n.nb.map((i) => model.nodes[i]!);
  const nbName = (b: ModelNode) =>
    b.title +
    (b.topic >= 0 && b.kind !== "hub" && b.topic !== n.topic
      ? `, ${model.topics[b.topic]!.name}`
      : "");

  let body;
  if (n.kind === "note" || n.kind === "file")
    body = <Facts model={model} n={n} owner={owner} now={now} />;
  else if (n.kind === "hub")
    body = (
      <p className={s.meta}>
        {model.topics[n.topic]!.count} notes and files in this topic.
      </p>
    );
  else if (n.kind === "agent")
    body = (
      <p className={s.meta}>
        {selfHosted ? "Self-hosted agent" : "Agent"}, {status}. It writes only
        to {owner}&apos;s space.
      </p>
    );
  else
    body = (
      <p className={s.meta}>
        The centre of the map. It links to every topic, and each topic to its
        notes and files.
      </p>
    );

  return (
    <section className={s.sel}>
      <button type="button" className={s.back} onClick={onClear}>
        <span aria-hidden="true">‹</span> Clear
      </button>
      <div className={s.selHead}>
        <Shape model={model} n={n} d={9} />
        <h2 className={s.title} title={n.title}>
          {n.title}
        </h2>
      </div>
      {body}
      {n.kind === "note" && !n.locked && n.id && (
        <Link
          href={`/vault?note=${encodeURIComponent(n.id)}`}
          className={`${s.primaryLink} ${s.openLink}`}
        >
          Open in vault
        </Link>
      )}
      {nbs.length > 0 && (
        <div className={s.neighbours}>
          <span className={s.nbTitle}>
            {nbs.length === 1 ? "1 connection" : `${nbs.length} connections`}
          </span>
          {nbs.slice(0, 6).map((b) => (
            <button
              key={b.i}
              type="button"
              className={s.nb}
              onClick={() => onPick(b.i)}
              onPointerEnter={() => onHot(b.i)}
              onPointerLeave={() => onHot(null)}
            >
              <Shape model={model} n={b} d={9} />
              <span className={s.nbName}>{nbName(b)}</span>
            </button>
          ))}
          {nbs.length > 6 && (
            <span className={s.more}>and {nbs.length - 6} more</span>
          )}
        </div>
      )}
      <button type="button" className={s.clear} onClick={onClear}>
        Clear selection
      </button>
    </section>
  );
}

export function DetailRail({
  model,
  sel,
  agentInfo,
  now,
  onPick,
  onHot,
  onPreview,
  onClear,
}: {
  model: MapModel;
  sel: number | null;
  agentInfo: Map<string, { status: string; selfHosted: boolean }>;
  now: number;
  onPick: (i: number) => void;
  onHot: (i: number | null) => void;
  onPreview: (p: Preview | null) => void;
  onClear: () => void;
}) {
  const { fold, togglePanel } = useFold();
  // Tells the provider a panel is on the page, so the `]` key has something to fold.
  useFoldSide("panel");
  const folded = fold.panel === "shut";
  const asideRef = useRef<HTMLElement>(null);
  // Shutting hides the panel: a preview started there ends, and focus inside it moves to the
  // Today button (focusHome) rather than being lost. Before paint, while the focused element is
  // still the active element.
  useLayoutEffect(() => {
    // Under 700 px the panel is always shown and nothing folds, so there is nothing to end.
    if (!folded || !foldWide()) return;
    onPreview(null);
    const active = document.activeElement;
    if (active && asideRef.current?.contains(active)) focusHome();
  }, [folded, onPreview]);
  // Clearing the selection removes the button that was pressed: focus goes home with it.
  const clear = () => {
    const active = document.activeElement;
    const inside = !!active && !!asideRef.current?.contains(active);
    onClear();
    if (inside) focusHome();
  };
  const n = sel !== null ? model.nodes[sel] : undefined;
  const info = n?.kind === "agent" && n.id ? agentInfo.get(n.id) : undefined;
  return (
    <aside
      ref={asideRef}
      id="hv-details"
      aria-label="Details"
      className={s.details}
      data-inset="right"
    >
      <button
        type="button"
        className={s.foldBtn}
        aria-keyshortcuts="]"
        aria-label="Close details"
        title="Close details ( ] )"
        onClick={togglePanel}
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m4 4 8 8M12 4l-8 8" />
        </svg>
      </button>
      <div className={s.detailBody}>
        <div key={sel ?? "today"} className="rise">
          {n ? (
            <Selected
              model={model}
              n={n}
              status={info?.status ?? ""}
              selfHosted={info?.selfHosted ?? false}
              now={now}
              onPick={onPick}
              onHot={onHot}
              onClear={clear}
            />
          ) : (
            <p className={s.pnEmpty}>Select a note to see its details.</p>
          )}
        </div>
      </div>
    </aside>
  );
}
