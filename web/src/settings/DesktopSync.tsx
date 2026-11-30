"use client";

// The Sync tab's block inside the Mac app: choose a folder, start, then the state of the sync and
// what the person can do about it. It only exists where `window.hiveDesktop` does; `Settings`
// hands the bridge in. The page never sends a path (the folder comes back from the Mac's own
// picker as "~/…" for showing) and never holds a key: `onStart` lets `Settings` make one and pass
// it straight to the app.
import { useEffect, useId, useRef, useState } from "react";
import type { DesktopStatus, HiveDesktop } from "./desktop";
import {
  DESKTOP_CHANGE,
  DESKTOP_CHOOSE,
  DESKTOP_FOLDER,
  DESKTOP_KEEP_FOR_NOW,
  DESKTOP_REMOVE,
  DESKTOP_REPLACES,
  DESKTOP_START,
  DESKTOP_STOP,
  DESKTOP_STOP_ASIDE,
  DESKTOP_SYNC_NOW,
  DESKTOP_TITLE,
  DESKTOP_WORKSPACE,
  SYNC_KEEP,
  desktopHeld,
  desktopState,
} from "./text";
import type { SyncKey, Workspace } from "./types";
import s from "./settings.module.css";

/** A confirming press sooner than this after the question opened is taken as a double click. */
const CONFIRM_AFTER_MS = 500;

export function DesktopSync({
  desktop,
  initialStatus,
  workspaces,
  liveKeyFor,
  busy,
  onStart,
  onStop,
  message,
}: {
  desktop: HiveDesktop;
  /** What the first render shows, until the app answers. */
  initialStatus: DesktopStatus;
  workspaces: Workspace[];
  liveKeyFor: (workspaceId: string) => SyncKey | null;
  busy: boolean;
  /** Settings makes the key and hands it to the app. */
  onStart: (workspaceId: string) => void;
  /** Settings revokes the key and stops the app's sync. */
  onStop: () => void;
  /** What Settings says after a start or stop, if anything. */
  message: string | null;
}) {
  const id = useId();
  const [status, setStatus] = useState(initialStatus);
  // The folder chosen in the picker, in its display form, before sync has started.
  const [picked, setPicked] = useState<string | null>(null);
  const [workspaceId, setWorkspaceId] = useState(
    initialStatus.workspaceId ?? workspaces[0]?.id ?? "",
  );
  // "Keep for now" hides the held-deletes question until the app next pushes a status.
  const [dismissed, setDismissed] = useState(false);
  const [stopping, setStopping] = useState(false);
  const askedAt = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  // Where the focus goes after the next render: a control marked `data-focus`.
  const target = useRef<string | null>(null);
  const wasSetUp = useRef(initialStatus.state !== "idle");

  useEffect(() => {
    let live = true;
    const take = (next: DesktopStatus) => {
      if (!live) return;
      setStatus(next);
      setDismissed(false);
      if (next.workspaceId) setWorkspaceId(next.workspaceId);
    };
    desktop.status().then(take, () => {});
    const off = desktop.onStatus(take);
    return () => {
      live = false;
      off();
    };
  }, [desktop]);

  const setUp = status.state !== "idle";
  const forWorkspace = setUp
    ? (status.workspaceId ?? workspaceId)
    : workspaceId;
  const ready = picked !== null && workspaceId !== "" && !busy;

  async function choose(then: "pick" | "restart") {
    const folder = await desktop.chooseFolder().catch(() => null);
    if (folder === null) return;
    setPicked(folder);
    if (then === "restart" && forWorkspace !== "") onStart(forWorkspace);
  }

  function ask() {
    askedAt.current = Date.now();
    target.current = "keep";
    setStopping(true);
  }

  function confirmStop() {
    if (Date.now() - askedAt.current < CONFIRM_AFTER_MS) return;
    target.current = "stop";
    setStopping(false);
    onStop();
  }

  useEffect(() => {
    const flipped = wasSetUp.current !== setUp;
    wasSetUp.current = setUp;
    let want = target.current;
    target.current = null;
    // The block flipped (started or stopped): the pressed control is gone, so the focus,
    // if it was left on the page, goes to the block's first control.
    if (flipped) {
      const at = document.activeElement;
      if (at === null || at === document.body || root.current?.contains(at))
        want = "first";
    }
    if (!want || !root.current) return;
    const all = root.current.querySelectorAll<HTMLElement>("[data-focus]");
    const to =
      want === "first"
        ? all[0]
        : [...all].find((el) => el.dataset.focus === want);
    (to ?? root.current).focus();
  });

  const single = workspaces.length === 1 ? workspaces[0]! : null;

  return (
    <div
      ref={root}
      tabIndex={-1}
      className={`${s.syncBlock} ${s.desktopBlock}`}
    >
      <h3 className={s.label}>{DESKTOP_TITLE}</h3>
      {!setUp ? (
        <ul role="list" aria-label={DESKTOP_TITLE} className={s.rows}>
          <li className={s.item}>
            <div className={s.text}>
              <p className={s.what}>
                <label htmlFor={`${id}-ws`} className={s.fieldLabel}>
                  {DESKTOP_WORKSPACE}
                </label>
              </p>
              {single ? (
                <p id={`${id}-ws`} className={s.name}>
                  {single.name}
                </p>
              ) : (
                <span className={s.selectBox}>
                  <select
                    id={`${id}-ws`}
                    className={s.select}
                    value={workspaceId}
                    onChange={(e) => setWorkspaceId(e.currentTarget.value)}
                    data-focus="workspace"
                  >
                    {workspaces.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </span>
              )}
            </div>
          </li>
          <li className={s.item}>
            <div className={s.text}>
              <p className={s.what}>
                <span className={s.fieldLabel}>{DESKTOP_FOLDER}</span>
              </p>
              {picked !== null && <p className={s.name}>{picked}</p>}
            </div>
            <div className={s.side}>
              <div className={s.actions}>
                <button
                  type="button"
                  className={s.secondary}
                  data-focus="choose"
                  onClick={() => void choose("pick")}
                >
                  {picked === null ? DESKTOP_CHOOSE : DESKTOP_CHANGE}
                </button>
                <button
                  type="button"
                  className={s.confirm}
                  aria-disabled={!ready || undefined}
                  onClick={() => {
                    if (ready) onStart(workspaceId);
                  }}
                >
                  {DESKTOP_START}
                </button>
              </div>
              {liveKeyFor(workspaceId) !== null && (
                <p className={s.aside}>{DESKTOP_REPLACES}</p>
              )}
            </div>
          </li>
        </ul>
      ) : (
        <ul role="list" aria-label={DESKTOP_TITLE} className={s.rows}>
          <li className={s.item}>
            <div className={s.text}>
              <p className={s.what}>
                <span className={s.name}>
                  {status.folder ?? picked ?? DESKTOP_FOLDER}
                </span>
              </p>
              <p className={s.meta} aria-live="polite">
                {status.state === "needs-you" ? null : desktopState(status)}
              </p>
            </div>
            <div className={s.side}>
              <div className={s.actions}>
                <button
                  type="button"
                  className={s.secondary}
                  data-focus="sync"
                  aria-disabled={busy || undefined}
                  onClick={() => {
                    if (!busy) void desktop.syncNow();
                  }}
                >
                  {DESKTOP_SYNC_NOW}
                </button>
                <button
                  type="button"
                  className={s.secondary}
                  aria-disabled={busy || undefined}
                  onClick={() => {
                    if (!busy) void choose("restart");
                  }}
                >
                  {DESKTOP_CHANGE}
                </button>
              </div>
            </div>
          </li>
          {status.state === "needs-you" && !dismissed && (
            <li className={s.item}>
              <div className={s.text}>
                <p className={s.ask} aria-live="polite">
                  {desktopHeld(status.held)}
                </p>
              </div>
              <div className={s.side}>
                <div className={s.actions}>
                  <button
                    type="button"
                    className={s.confirm}
                    onClick={() => void desktop.confirmDeletes()}
                  >
                    {DESKTOP_REMOVE}
                  </button>
                  <button
                    type="button"
                    className={s.secondary}
                    onClick={() => setDismissed(true)}
                  >
                    {DESKTOP_KEEP_FOR_NOW}
                  </button>
                </div>
              </div>
            </li>
          )}
          <li className={s.item}>
            <div className={s.text}>
              <p className={s.aside}>{DESKTOP_STOP_ASIDE}</p>
            </div>
            <div className={s.side}>
              {stopping ? (
                <div className={s.actions}>
                  <button
                    type="button"
                    className={s.confirm}
                    aria-disabled={busy || undefined}
                    onClick={() => {
                      if (!busy) confirmStop();
                    }}
                  >
                    {DESKTOP_STOP}
                  </button>
                  <button
                    type="button"
                    className={s.secondary}
                    data-focus="keep"
                    onClick={() => {
                      target.current = "stop";
                      setStopping(false);
                    }}
                  >
                    {SYNC_KEEP}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={s.secondary}
                  data-focus="stop"
                  aria-disabled={busy || undefined}
                  onClick={() => {
                    if (!busy) ask();
                  }}
                >
                  {DESKTOP_STOP}
                </button>
              )}
            </div>
          </li>
        </ul>
      )}
      {message !== null && (
        <p className={s.refused} role="status">
          {message}
        </p>
      )}
    </div>
  );
}
