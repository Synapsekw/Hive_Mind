"use client";

import { useEffect, useRef, useState } from "react";
import type { GalleryActions, GalleryFile, IndexedText } from "./types";
import s from "./gallery.module.css";

export function useIndexing(
  actions: GalleryActions,
  changed: (id: string, status: IndexedText["status"]) => void,
  refresh: () => void,
) {
  const job = useRef<AbortController | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");
  const uploads = useRef(Promise.resolve());
  const lifecycle = useRef<AbortController | null>(null);
  useEffect(() => {
    lifecycle.current = new AbortController();
    return () => {
      job.current?.abort();
      lifecycle.current?.abort();
    };
  }, []);
  function uploaded(file: GalleryFile, source: File) {
    const signal = lifecycle.current?.signal;
    if (!signal || !actions.saveIndex || !file.indexVersion) return;
    uploads.current = uploads.current
      .then(async () => {
        signal.throwIfAborted();
        const { indexOne } = await import("./indexFiles");
        await indexOne(file, actions, signal, changed, source);
        refresh();
      })
      .catch(() => {
        if (!signal.aborted)
          setMessage(
            "Uploaded. Use Search in → Index my files to retry indexing.",
          );
      });
  }
  async function start() {
    if (job.current) return;
    const run = new AbortController();
    job.current = run;
    setConfirm(false);
    setRunning(true);
    let total = 0,
      metadata = 0,
      partial = 0;
    setMessage("Checking your files…");
    try {
      const { indexFiles } = await import("./indexFiles");
      const failed = await indexFiles(actions, run.signal, (id, status) => {
        changed(id, status);
        total++;
        if (status === "unavailable") metadata++;
        if (status === "partial") partial++;
        setMessage(`Indexing your files · ${total} processed`);
      });
      setMessage(
        failed
          ? `${total} processed. ${failed} failed. Run indexing again to retry.`
          : total
            ? `${total} processed · ${total - partial - metadata} searchable · ${partial} partial · ${metadata} metadata only`
            : "Your search index is up to date.",
      );
    } catch {
      setMessage(
        run.signal.aborted
          ? "Indexing stopped. Resume from Search in."
          : "Indexing interrupted. Try again from Search in.",
      );
    } finally {
      job.current = null;
      setRunning(false);
      if (total) refresh();
    }
  }
  const control =
    actions.indexPage && actions.saveIndex && !running ? (
      confirm ? (
        <section>
          <p>
            Read your unindexed files in this browser and save searchable text
            in this hive. The same people who can read a file can search its
            text. Keep this tab open.
          </p>
          <button onClick={() => setConfirm(false)}>Cancel</button>
          <button onClick={start}>Start indexing</button>
        </section>
      ) : (
        <section>
          <button onClick={() => setConfirm(true)}>Index my files</button>
        </section>
      )
    ) : null;
  const status = message ? (
    <div className={s.indexProgress}>
      <span role="status">{message}</span>
      <button
        className={s.textButton}
        onClick={() => (running ? job.current?.abort() : setMessage(""))}
      >
        {running ? "Stop" : "Dismiss"}
      </button>
    </div>
  ) : null;
  return { control, status, uploaded };
}
