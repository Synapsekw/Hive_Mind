"use client";

// The Sync tab's block inside the Mac app: choose a folder, start, then the state of the sync and
// what the person can do about it. It only exists where `window.hiveDesktop` does; `Settings`
// hands the bridge in. The page never sends a path (the folder comes back from the Mac's own
// picker as "~/…" for showing) and never holds a key: `onStart` lets `Settings` make one and pass
// it straight to the app.
import { useEffect, useId, useRef, useState } from "react";
import {
  issueLabels,
  reviewChanges,
  readInventory,
  type Inventory,
  type Review,
  type Approval,
} from "./syncReview";
import { IDLE, type DesktopStatus, type HiveDesktop } from "./desktop";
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
  runWhen,
} from "./text";
import type { SyncKey, Workspace } from "./types";
import s from "./settings.module.css";

/** A confirming press sooner than this after the question opened is taken as a double click. */
const CONFIRM_AFTER_MS = 500;

export type StartSync = {
  workspaceId: string;
  expected: string | null;
  previewId: string;
  adopt: Approval[];
};
type Preview = {
  folder: string;
  name: string;
  review: Review;
  request: StartSync;
};

function ReviewPaths({ label, paths }: { label: string; paths: string[] }) {
  const [shown, setShown] = useState(100);
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className={s.text}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary className={s.what}>
        {label} <span className={s.count}>{paths.length}</span>
      </summary>
      {expanded && (
        <ul className={s.paths}>
          {paths.slice(0, shown).map((path) => (
            <li className={s.path} key={path}>
              {path}
            </li>
          ))}
        </ul>
      )}
      {shown < paths.length && (
        <button
          type="button"
          className={s.secondary}
          onClick={() => setShown((n) => n + 100)}
        >
          Show more
        </button>
      )}
    </details>
  );
}
export function DesktopSync({
  desktop,
  initialStatus = null,
  workspaces,
  liveKeyFor,
  busy,
  onStart,
  inventory,
  onStop,
  message,
}: {
  desktop: HiveDesktop;
  /** What the first render shows; null (the default) draws nothing until the app first answers. */
  initialStatus?: DesktopStatus | null;
  workspaces: Workspace[];
  liveKeyFor: (workspaceId: string) => SyncKey | null;
  busy: boolean;
  /** Settings makes the key and hands it to the app. */
  onStart: (request: StartSync) => void;
  inventory?: (
    workspaceId: string,
    after: string | null,
  ) => Promise<Inventory | null>;
  /** Settings revokes the key and stops the app's sync. */
  onStop: () => void;
  /** What Settings says after a start or stop, if anything. */
  message: string | null;
}) {
  const id = useId();
  // Null until the app first answers: nothing is drawn, so no Start form flashes for a Mac that
  // is already set up.
  const [status, setStatus] = useState<DesktopStatus | null>(initialStatus);
  // The app did not answer the first `status()`: say so instead of offering Start.
  const [unread, setUnread] = useState(false);
  // The folder chosen in the picker, in its display form, before sync has started. The app uses
  // a pick for one Start only, whatever its answer, so a Start forgets it here too.
  const [picked, setPicked] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState(false);
  const [adopt, setAdopt] = useState(false);
  const [workspaceId, setWorkspaceId] = useState(
    initialStatus?.workspaceId ?? workspaces[0]?.id ?? "",
  );
  // "Keep for now" hides the held-deletes question until the app next pushes a status.
  const [dismissed, setDismissed] = useState(false);
  const [stopping, setStopping] = useState(false);
  const askedAt = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  // Where the focus goes after the next render: a control marked `data-focus`.
  const target = useRef<string | null>(null);
  // Null until the first status: its arrival is not a flip.
  const wasSetUp = useRef<boolean | null>(
    initialStatus ? initialStatus.state !== "idle" : null,
  );
  // Set by a press that starts or stops; only a flip it causes moves the focus.
  const acted = useRef(false);

  useEffect(() => {
    let live = true;
    let got = false;
    const take = (next: DesktopStatus) => {
      if (!live) return;
      got = true;
      setUnread(false);
      setStatus(next);
      setDismissed(false);
      if (next.workspaceId) setWorkspaceId(next.workspaceId);
    };
    desktop.status().then(take, () => {
      if (live && !got) setUnread(true);
    });
    const off = desktop.onStatus(take);
    return () => {
      live = false;
      off();
    };
  }, [desktop]);

  const setUp = status !== null && status.state !== "idle";
  const forWorkspace = setUp
    ? (status.workspaceId ?? workspaceId)
    : workspaceId;
  const ready = picked !== null && workspaceId !== "" && !busy && !scanning;
  async function compare(folder: string, workspaceId: string) {
    if (!inventory) return setScanError(true);
    setScanError(false);
    setScanning(true);
    setAdopt(false);
    try {
      const [local, cloud] = await Promise.all([
        desktop.scan(),
        readInventory((after) => inventory(workspaceId, after)),
      ]);
      if (
        cloud.workspaceId !== workspaceId ||
        !workspaces.some((w) => w.id === workspaceId)
      )
        throw new Error("workspace changed");
      const review = reviewChanges(local.manifest, cloud.items, local.excluded);
      target.current = "cancel";
      setPreview({
        folder,
        name: cloud.name,
        review,
        request: {
          previewId: local.id,
          workspaceId,
          expected: cloud.activeId,
          adopt: review.adopt,
        },
      });
    } catch {
      setScanError(true);
    } finally {
      setScanning(false);
    }
  }
  async function choose(then: "pick" | "restart") {
    if (scanning || busy) return;
    setPicked(null);
    setScanError(false);
    const folder = await desktop.chooseFolder().catch(() => null);
    if (!folder) return;
    setPicked(folder);
    if (then === "restart" && forWorkspace) await compare(folder, forWorkspace);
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
    acted.current = true;
    onStop();
  }

  useEffect(() => {
    if (status === null) return;
    const flipped = wasSetUp.current !== null && wasSetUp.current !== setUp;
    wasSetUp.current = setUp;
    let want = target.current;
    target.current = null;
    // The block flipped because of a press here (started or stopped): the pressed control is
    // gone, so the focus, if it was left on the page, goes to the block's first control. The
    // first status arriving on page load is not a press and takes no focus.
    if (flipped && acted.current) {
      acted.current = false;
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

  if (status === null)
    return unread ? (
      <div className={`${s.syncBlock} ${s.desktopBlock}`}>
        <h3 className={s.label}>{DESKTOP_TITLE}</h3>
        <p className={s.meta} role="status">
          {desktopState({ ...IDLE, state: "error" })}
        </p>
      </div>
    ) : null;
  const wsName =
    workspaces.find((w) => w.id === status.workspaceId)?.name ?? null;

  if (setUp && !wsName)
    return (
      <p className={s.note}>
        This Mac syncs a different workspace. Switch to its hive to manage it.
      </p>
    );

  return (
    <div
      ref={root}
      tabIndex={-1}
      className={`${s.syncBlock} ${s.desktopBlock}`}
    >
      <h3 className={s.label}>{DESKTOP_TITLE}</h3>
      {scanError && (
        <p className={s.refused} role="alert">
          Couldn’t compare this folder. Check the drive and connection, then
          choose the folder again.
        </p>
      )}
      {scanning && (
        <p className={s.meta} role="status">
          Comparing paths and content…
        </p>
      )}
      {preview ? (
        <div className={s.syncBlock}>
          <p className={s.what}>
            <span className={s.name}>
              {preview.folder} → {preview.name}
            </span>
          </p>
          <p className={s.path}>Workspace {preview.request.workspaceId}</p>
          <p className={s.note}>
            No changes yet. Files on this Mac stay untouched. Synced notes
            become read-only in the hive. Existing sharing rules still apply.
          </p>
          {(
            [
              ["Add", preview.review.additions],
              ["Replace or reconnect", preview.review.replacements],
              ["Move", preview.review.moves],
              [
                "Unrelated notes with matching paths",
                preview.review.adopt.map((x) => x.path),
              ],
              ["Missing here · keep cloud copies", preview.review.removals],
              ["Too large or unreadable · skip", preview.review.excluded],
            ] as const
          ).map(([label, paths]) => (
            <ReviewPaths key={label} label={label} paths={paths} />
          ))}
          {preview.review.adopt.length > 0 && (
            <label className={s.ask}>
              <input
                type="checkbox"
                disabled={preview.review.adopt.length > 2000}
                checked={adopt}
                onChange={(e) => setAdopt(e.currentTarget.checked)}
              />{" "}
              {preview.review.adopt.length > 2000 ? (
                "Review up to 2,000 matches at a time. Narrow the folder or continue to skip these notes."
              ) : (
                <>
                  Replace the {preview.review.adopt.length} matching cloud{" "}
                  {preview.review.adopt.length === 1 ? "note" : "notes"} with
                  this folder’s versions and let sync manage them. Leave
                  unchecked to skip those notes.
                </>
              )}
            </label>
          )}
          {preview.request.expected && (
            <p className={s.ask}>
              {DESKTOP_REPLACES} Connection{" "}
              {preview.request.expected.slice(0, 8)} will stop after setup
              succeeds.
            </p>
          )}
          <div className={s.actions}>
            <button
              type="button"
              data-focus="cancel"
              className={s.secondary}
              onClick={() => {
                setPreview(null);
                setPicked(null);
                target.current = setUp ? "sync" : "choose";
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              className={s.confirm}
              onClick={() => {
                acted.current = true;
                setPicked(null);
                setPreview(null);
                onStart({
                  ...preview.request,
                  adopt: adopt ? preview.request.adopt : [],
                });
              }}
            >
              {preview.request.expected
                ? "Replace connection and sync"
                : DESKTOP_START}
            </button>
          </div>
        </div>
      ) : !setUp ? (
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
                    disabled={scanning}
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
                    if (ready && picked) void compare(picked, workspaceId);
                  }}
                >
                  Preview changes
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
                {wsName !== null && (
                  <span className={s.aside}>
                    {`${DESKTOP_WORKSPACE}: ${wsName}`}
                  </span>
                )}
              </p>
              <p className={s.meta} aria-live="polite">
                {desktopState(status)}
                {status.state !== "synced" && status.lastAt && (
                  <span>Last successful sync {runWhen(status.lastAt)} UTC</span>
                )}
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
                  {status.state === "needs-you"
                    ? "Retry sync"
                    : DESKTOP_SYNC_NOW}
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
          {!!status.issues?.length && (
            <li className={s.text}>
              <details>
                <summary className={s.ask}>Review files</summary>
                <ul className={s.paths}>
                  {status.issues.map((issue, i) => (
                    <li key={i} className={s.path}>
                      {issue.path} · {issueLabels[issue.reason]}
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          )}
          {status.state === "needs-you" && status.held > 0 && !dismissed && (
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
