"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Comparison } from "../inbox/RevisionReview";
import { PanelDialog } from "./PanelDialog";
import type { ArchivedNote, HistoryEntry, RecoveryActions } from "./types";
import s from "./vault.module.css";

export function Recovery({
  workspace,
  source,
  actions,
  onClose,
}: {
  workspace: string;
  source: string | null;
  actions: RecoveryActions;
  onClose: () => void;
}) {
  const archived = source === null;
  const [choice, setChoice] = useState<{
    id: string;
    version: number | null;
  } | null>(source ? { id: source, version: null } : null);
  const [history, setHistory] = useState<HistoryEntry | null>();
  const [rows, setRows] = useState<ArchivedNote[] | null>();
  const [more, setMore] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [created, setCreated] = useState<string | null>(null);
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  });
  useEffect(() => {
    if (!archived) return;
    let active = true;
    actionsRef.current
      .recentlyDeleted(workspace, null)
      .catch(() => null)
      .then((page) => {
        if (active) {
          setRows(page);
          setMore(page?.length === 50);
        }
      });
    return () => {
      active = false;
    };
  }, [workspace, archived]);
  useEffect(() => {
    if (!choice) return;
    let active = true;
    actionsRef.current
      .history(choice.id, archived, choice.version)
      .catch(() => null)
      .then((row) => {
        if (active) setHistory(row);
      });
    return () => {
      active = false;
    };
  }, [choice, archived]);
  function open(id: string, version: number) {
    setError(false);
    setHistory(undefined);
    setChoice({ id, version });
  }
  async function nextPage() {
    const last = rows?.at(-1);
    if (!last || busy) return;
    setBusy(true);
    setError(false);
    const page = await actions
      .recentlyDeleted(workspace, last)
      .catch(() => null);
    setBusy(false);
    if (!page) {
      setError(true);
      return;
    }
    setRows([...(rows ?? []), ...page]);
    setMore(page.length === 50);
  }
  async function restore() {
    if (!history || !choice || busy || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(false);
    const restored = await actions
      .restore(choice.id, archived, history.proposed.version)
      .catch(() => null);
    if (restored) setCreated(restored);
    else setError(true);
    setBusy(false);
    saving.current = false;
  }
  const title = archived ? "Recently deleted" : "Revision history";
  const v = history?.proposed;
  return (
    <PanelDialog label={title} busy={busy} onClose={onClose}>
      <div className={s.recovery}>
        <div className={s.recoveryHead}>
          <h2 className={s.noteTitle}>{title}</h2>
          <button
            type="button"
            className={s.secondary}
            disabled={busy}
            onClick={onClose}
          >
            Close
          </button>
        </div>
        {created ? (
          <div className={s.actions}>
            <p role="status" className={s.sentence}>
              Private copy restored in Recovered.
            </p>
            <Link
              href={"/vault?note=" + encodeURIComponent(created)}
              className={s.quiet}
              onClick={onClose}
            >
              Open copy
            </Link>
          </div>
        ) : choice ? (
          <>
            {archived && (
              <button
                type="button"
                className={s.quiet}
                disabled={busy}
                onClick={() => {
                  setChoice(null);
                  setHistory(undefined);
                  setError(false);
                }}
              >
                ← All deleted notes
              </button>
            )}
            {history === undefined ? (
              <p role="status">Loading revision…</p>
            ) : !history || !v ? (
              <p role="alert">This revision is unavailable.</p>
            ) : (
              <>
                <div className={s.actions}>
                  <button
                    type="button"
                    className={s.secondary}
                    disabled={!history.previous || busy}
                    onClick={() =>
                      history.previous &&
                      open(choice.id, history.previous.version)
                    }
                  >
                    Older
                  </button>
                  <button
                    type="button"
                    className={s.secondary}
                    disabled={history.newer === null || busy}
                    onClick={() =>
                      history.newer !== null && open(choice.id, history.newer)
                    }
                  >
                    Newer
                  </button>
                </div>
                <p className={s.sentence}>
                  Revision {v.version}
                  {history.previous &&
                    " compared with " + history.previous.version}
                  {v.held && " · Held"}
                </p>
                {history.previous && history.previous.title !== v.title && (
                  <del>{history.previous.title}</del>
                )}
                <strong>{v.title}</strong>
                <div
                  className={s.recoveryText}
                  tabIndex={0}
                  role="region"
                  aria-label="Revision comparison"
                >
                  {history.previous &&
                    history.previous.frontmatter !== v.frontmatter && (
                      <del>{history.previous.frontmatter}</del>
                    )}
                  {v.frontmatter !== "{}" && <code>{v.frontmatter}</code>}
                  <Comparison previous={history.previous} proposed={v} />
                </div>
                <p className={s.sentence}>
                  Restore the text as a new private note in Recovered. Files,
                  links and previous sharing stay separate.{" "}
                  {v.held && "This revision will still need your review."}
                </p>
                <button
                  type="button"
                  className={s.primary}
                  onClick={restore}
                  disabled={busy}
                >
                  Restore private copy
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <p className={s.sentence}>
              Deleted notes in this workspace are available only to you for 30
              days.
            </p>
            {rows === undefined ? (
              <p role="status">Loading notes…</p>
            ) : rows === null ? (
              <p role="alert">Couldn’t load deleted notes.</p>
            ) : rows.length === 0 ? (
              <p>No notes to recover.</p>
            ) : (
              rows.map((row) => (
                <button
                  type="button"
                  className={s.recoveryItem}
                  key={row.id}
                  onClick={() => open(row.id, row.latest)}
                  disabled={busy}
                >
                  {row.title || "Untitled"}
                  <span>Expires {new Date(row.expires).toLocaleString()}</span>
                </button>
              ))
            )}
            {more && (
              <button
                type="button"
                className={s.secondary}
                disabled={busy}
                onClick={nextPage}
              >
                Load older notes
              </button>
            )}
          </>
        )}
        {error && (
          <p role="alert" className={s.refused}>
            Couldn’t finish. Check the revision or try again.
          </p>
        )}
      </div>
    </PanelDialog>
  );
}
