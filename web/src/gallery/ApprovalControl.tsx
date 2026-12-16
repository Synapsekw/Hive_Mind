"use client";
import { useEffect, useRef, useState } from "react";
import type { GalleryActions, GalleryFile } from "./types";
import { audienceText } from "./text";
import {
  approvedLink,
  approvalDate,
  type Approval,
  type ApprovalActions,
  type ApprovedDocument,
  type Review,
} from "./approved";
import { DocumentList } from "./ApprovedLibrary";
import s from "./approved.module.css";

type Props = {
  file: GalleryFile;
  actions: Pick<GalleryActions, "downloadFile" | "openFile" | "saveIndex">;
  approvals: ApprovalActions;
};

export function ApprovalControl({ file, actions, approvals }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const run = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [choice, setChoice] = useState<ApprovedDocument | null>(null);
  const [mode, setMode] = useState<
    "review" | "choose" | "withdraw" | "done" | "prepare"
  >("review");
  const [published, setPublished] = useState<Approval | null>(null);
  useEffect(() => () => run.current?.abort(), []);
  if (!file.mine) return null;
  if (file.textStatus === "unavailable" || file.note?.access?.held)
    return (
      <p className={s.note}>
        {file.note?.access?.held
          ? "Resolve the hold on this note before approval."
          : "No readable text for AI. Try a searchable PDF or text file."}
      </p>
    );

  async function load(prepare = false) {
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    setBusy(true);
    setError("");
    setChoice(null);
    setReview(null);
    setMode("review");
    try {
      let data = await approvals.review(file.id);
      if (!data && !file.textStatus && file.indexVersion && actions.saveIndex) {
        if (!prepare) {
          setMode("prepare");
          return;
        }
        const { indexOne } = await import("./indexFiles");
        await indexOne(file, actions, controller.signal, () => {});
        data = await approvals.review(file.id);
      }
      if (controller.signal.aborted) return;
      if (!data) throw new Error();
      setReview(data);
      setPublished(
        data.approval_id &&
          data.document_id &&
          data.approved_at &&
          data.revision
          ? {
              approval_id: data.approval_id,
              document_id: data.document_id,
              revision: data.revision,
              approved_at: data.approved_at,
            }
          : null,
      );
    } catch {
      if (!controller.signal.aborted)
        setError(
          "No readable text available. Check access or try a searchable PDF or text file.",
        );
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function save() {
    if (busy || !review) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "withdraw" && published) {
        if (!(await approvals.withdraw(published.approval_id)))
          throw new Error();
        setPublished(null);
        setMode("done");
      } else {
        const result = await approvals.approve(
          file.id,
          review.stamp,
          choice?.approval_id ?? null,
        );
        if (!result) throw new Error();
        setPublished(result);
        setMode("review");
        setChoice(null);
      }
    } catch {
      setError(
        "Couldn’t confirm the change. Check the latest text and access before trying again.",
      );
    } finally {
      setBusy(false);
    }
  }
  const readers = review?.access ? audienceText(review.access) : "Only you";
  return (
    <>
      <button
        className={s.review}
        type="button"
        onClick={() => {
          dialog.current?.showModal();
          void load();
        }}
      >
        Review for AI
      </button>
      <dialog
        ref={dialog}
        aria-label="Review for AI"
        className={s.dialog}
        onCancel={(e) => {
          if (busy && review) e.preventDefault();
        }}
        onClose={() => {
          run.current?.abort();
          setReview(null);
          setPublished(null);
          setChoice(null);
        }}
      >
        <div className={s.stack}>
          <div className={s.top}>
            <span>Document approval</span>
            <button
              type="button"
              disabled={busy && !!review}
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
          </div>
          <h2 dir="auto">{review?.title ?? file.name}</h2>
          {busy && (
            <p role="status">{review ? "Saving…" : "Checking the document…"}</p>
          )}
          {error ? (
            <p role="alert">
              {error} <button onClick={() => void load()}>Check again</button>
            </p>
          ) : mode === "prepare" ? (
            <>
              <p>
                Read this file in your browser and save searchable text for its
                existing readers. You’ll review the text before approving it for
                AI.
              </p>
              <button className={s.primary} onClick={() => void load(true)}>
                Prepare text
              </button>
            </>
          ) : mode === "done" ? (
            <p role="status">
              Approval withdrawn. Future requests for approved documents will
              skip this file.
            </p>
          ) : mode === "choose" ? (
            <>
              <p>
                Choose one of your documents to replace. Its old citation will
                expire. The new file keeps its own readers.
              </p>
              <button type="button" onClick={() => setMode("review")}>
                Cancel replacement
              </button>
              <DocumentList
                actions={approvals}
                mine
                choose={(doc) => {
                  setChoice(doc);
                  setMode("review");
                }}
              />
            </>
          ) : mode === "withdraw" ? (
            <>
              <p>
                Remove this version from approved search and future AI reads?
                The file stays in the Library.
              </p>
              <div className={s.row}>
                <button disabled={busy} onClick={() => void save()}>
                  Confirm withdrawal
                </button>
                <button disabled={busy} onClick={() => setMode("review")}>
                  Cancel
                </button>
              </div>
            </>
          ) : (
            review && (
              <>
                {published && (
                  <div className={s.row} role="status">
                    <b>
                      Approved · v{published.revision} ·{" "}
                      {approvalDate(published.approved_at)}
                    </b>
                    <a
                      href={approvedLink(
                        published.document_id,
                        published.approval_id,
                      )}
                    >
                      View approved text
                    </a>
                  </div>
                )}
                <div>
                  <strong>{readers}</strong>
                  <p>
                    Anyone who can read this file can use the approved text with
                    Claude or ChatGPT. This includes people you share it with
                    later.
                  </p>
                  {readers === "Only you" && (
                    <p>
                      To include colleagues, first choose a shared home note in
                      the file details. Changing the home note clears approval.
                    </p>
                  )}
                </div>
                {review.status === "partial" && (
                  <p className={s.warning}>
                    Partial text. Some of the file is missing. Only approve this
                    extract if it makes sense on its own.
                  </p>
                )}
                <pre tabIndex={0} dir="auto">
                  {review.body}
                </pre>
                {published ? (
                  <button disabled={busy} onClick={() => setMode("withdraw")}>
                    Withdraw approval
                  </button>
                ) : (
                  <>
                    {choice && (
                      <p>
                        Replacing{" "}
                        <strong>
                          {choice.title} · v{choice.revision}
                        </strong>
                        . The previous citation will expire and access will
                        follow this file.
                      </p>
                    )}
                    <div className={s.row}>
                      <button
                        className={s.primary}
                        disabled={busy}
                        onClick={() => void save()}
                      >
                        {choice
                          ? "Approve version " + (choice.revision + 1)
                          : "Approve for AI"}
                      </button>
                      {choice ? (
                        <button disabled={busy} onClick={() => setChoice(null)}>
                          Cancel replacement
                        </button>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() => setMode("choose")}
                        >
                          Replace an approved document
                        </button>
                      )}
                    </div>
                  </>
                )}
              </>
            )
          )}
        </div>
      </dialog>
    </>
  );
}
