"use client";

import { useEffect, useRef, useState } from "react";
import {
  changedLines,
  type GetReview,
  type Review,
  type ReviewFile,
} from "./review";
import s from "./inbox.module.css";

export function ReviewFiles({ files }: { files: ReviewFile[] }) {
  if (!files.length) return <p className={s.aside}>No attached files</p>;
  return (
    <div className={s.reviewFiles}>
      <p className={s.label}>Attached files · {files.length}</p>
      <ul>
        {files.map((file, i) => (
          <li key={i}>
            {file.name}
            {file.size !== null && (
              <span> · {file.size.toLocaleString("en-US")} bytes</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Chunk the visual comparison by kind instead of mounting a node per line.
export function Comparison({
  previous,
  proposed,
}: Pick<Review, "previous" | "proposed">) {
  const rows = changedLines(previous?.body ?? null, proposed.body);
  const blocks: { kind: string; lines: string[] }[] = [];
  for (const { kind, line } of rows) {
    const last = blocks.at(-1);
    if (last?.kind === kind) last.lines.push(line);
    else blocks.push({ kind, lines: [line] });
  }
  return blocks.map(({ kind, lines }, i) => {
    const content = lines.join("\n") || "\u00a0";
    if (kind === "remove") return <del key={i}>{content}</del>;
    if (kind === "add") return <ins key={i}>{content}</ins>;
    return <div key={i}>{content}</div>;
  });
}

export function RevisionReview({
  id,
  load,
  release,
  disabled = false,
}: {
  id: string;
  load: GetReview;
  release: (token: string) => Promise<boolean>;
  disabled?: boolean;
}) {
  const [review, setReview] = useState<Review | null | undefined>();
  const [attempt, setAttempt] = useState(0);
  const [held, setHeld] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [done, setDone] = useState(false);
  const loading = useRef(load);
  const submitting = useRef(false);
  useEffect(() => {
    loading.current = load;
  });
  useEffect(() => {
    let live = true;
    loading
      .current(id)
      .catch(() => null)
      .then((value) => {
        if (live) setReview(value);
      });
    return () => {
      live = false;
    };
  }, [id, attempt]);
  function reload() {
    setReview(undefined);
    setHeld(false);
    setAttempt((n) => n + 1);
  }
  async function submit(token: string) {
    if (disabled || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    const ok = await release(token).catch(() => false);
    submitting.current = false;
    setBusy(false);
    if (ok) setDone(true);
    else {
      setStale(true);
      reload();
    }
  }
  if (done)
    return (
      <p role="status" className={s.aside}>
        Revision released.
      </p>
    );
  if (held || review === null)
    return (
      <div className={s.actions}>
        <p className={s.aside}>
          {held
            ? "Kept on hold."
            : "This revision is no longer available. Refresh to check for changes."}
        </p>
        <button type="button" className={s.secondary} onClick={reload}>
          Review again
        </button>
      </div>
    );
  if (!review || review.id !== id)
    return (
      <p role="status" className={s.aside}>
        Loading revision…
      </p>
    );
  const { previous, proposed } = review;
  const names = review.readers.map((r) => r.name);
  return (
    <div className={s.review} aria-busy={busy}>
      {stale && (
        <p role="alert" className={s.refused}>
          Release failed. Check the latest revision and readers before trying
          again.
        </p>
      )}
      <div className={s.reviewGrid}>
        <div className={s.changes}>
          <p className={s.label}>Revision {proposed.version} · On hold</p>
          {previous && previous.title !== proposed.title && (
            <del>{previous.title}</del>
          )}
          <strong>{proposed.title}</strong>
          <p className={s.path}>{review.path}</p>
          <div
            className={s.diff}
            tabIndex={0}
            role="region"
            aria-label="Proposed changes"
          >
            {previous && previous.frontmatter !== proposed.frontmatter && (
              <del>{previous.frontmatter}</del>
            )}
            {(proposed.frontmatter !== "{}" ||
              (previous && previous.frontmatter !== proposed.frontmatter)) && (
              <code>{proposed.frontmatter}</code>
            )}
            <Comparison previous={previous} proposed={proposed} />
          </div>
          <ReviewFiles files={review.files} />
        </div>
        <div className={s.readers}>
          <p className={s.label}>Who can read it after release</p>
          <strong>
            {review.visibility === "group"
              ? "Everyone in this hive"
              : names.length
                ? "You and " + names.join(", ")
                : "Only you"}
          </strong>
          {names.length > 0 && review.visibility === "group" && (
            <p>{names.join(", ")}</p>
          )}
          <p>
            {review.source} ·{" "}
            {review.visibility === "private" && names.length
              ? "Includes accepted links"
              : review.visibility === "members"
                ? "Selected members"
                : review.visibility === "group"
                  ? "Shared with the hive"
                  : "Private"}
          </p>
          {review.files.length > 0 && (
            <p>Attached files follow this note’s access.</p>
          )}
          {previous && (
            <p>
              Readers still see revision {previous.version} until you release
              the changes.
            </p>
          )}
        </div>
      </div>
      <div className={s.actions} data-actions>
        <button
          type="button"
          className={s.secondary}
          disabled={busy || disabled}
          onClick={() => setHeld(true)}
        >
          Keep on hold
        </button>
        <button
          type="button"
          className={s.primary}
          disabled={busy || disabled}
          onClick={() => void submit(review.token)}
        >
          Release revision {proposed.version}
        </button>
      </div>
    </div>
  );
}
