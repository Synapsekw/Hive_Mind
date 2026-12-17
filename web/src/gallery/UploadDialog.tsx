"use client";

// A retry checks the existing slot before any second PUT.
import { useEffect, useRef, useState } from "react";
import { NotePicker } from "./NotePicker";
import { mimeFor } from "./mime";
import { audienceText, homeSharing, folderPath, sizeText } from "./text";
import type {
  GalleryActions,
  GalleryFile,
  GalleryFolder,
  NoteChoice,
  NoteRef,
  Slot,
} from "./types";
import s from "./gallery.module.css";

export const UPLOAD_MAX = 50 * 1024 * 1024;
const FILES_MAX = 20;

type Status = "pending" | "uploading" | "done" | "failed" | "refused";
type Row = {
  file: File;
  status: Status;
  slot: Slot | null;
};

const STATUS: Record<Status, string> = {
  pending: "Waiting",
  uploading: "Uploading…",
  done: "Uploaded",
  failed: "Failed",
  refused: "Too large: 50 MB at most.",
};

const rowsOf = (files: File[]): Row[] =>
  files.map((file) => ({
    file,
    status: file.size > UPLOAD_MAX ? "refused" : "pending",
    slot: null,
  }));

export function UploadDialog({
  files,
  folders,
  actions,
  onAdded,
  onEnded,
  onClose,
}: {
  files: File[];
  /** In tree order. */
  folders: GalleryFolder[];
  actions: Pick<
    GalleryActions,
    "startUpload" | "finishUpload" | "endUpload" | "findMyNotes"
  >;
  /** A file has landed: show it in the gallery. */
  onAdded(
    file: GalleryFile,
    batch: string,
    note: NoteRef | null,
    source: File,
  ): void;
  onEnded(batch: string): void;
  onClose(): void;
}) {
  const [rows, setRowsState] = useState<Row[]>(() => rowsOf(files));
  // The rows as of now, for the upload's own steps, which run across renders.
  const live = useRef(rows);
  const setRows = (change: (list: Row[]) => Row[]) => {
    live.current = change(live.current);
    setRowsState(live.current);
  };
  const [note, setNote] = useState<NoteChoice | null>(null);
  const [picking, setPicking] = useState(false);
  const [folderId, setFolderId] = useState<string>("");
  const [said, setSaid] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  // startUpload is on its way: nothing may close the dialog or call the batch finished.
  const [starting, setStarting] = useState(false);
  // The batch once it has started: its id and the home note the server resolved.
  const batch = useRef<{
    id: string;
    noteId: string | null;
    ended: boolean;
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, []);

  const [closing, setClosing] = useState(false);
  const [closeFailed, setCloseFailed] = useState(false);
  const finishing = useRef(false);
  const busy =
    starting || closing || rows.some((r) => r.status === "uploading");
  const waiting = rows.filter((r) => r.status === "pending");
  const tooMany = rows.filter((r) => r.status !== "refused").length > FILES_MAX;
  const canStart =
    !started &&
    !picking &&
    (!note || !!note.access) &&
    waiting.length > 0 &&
    !tooMany;
  const folder = folderId || null;
  const sharing = homeSharing(note) === "through-note";

  const setStatus = (i: number, status: Status) =>
    setRows((list) => list.map((r, j) => (j === i ? { ...r, status } : r)));

  async function end() {
    const b = batch.current;
    if (!b || b.ended) return true;
    if (finishing.current) return false;
    finishing.current = true;
    setClosing(true);
    try {
      // A batch with unresolved slots must never publish a session on a changed home.
      const home = live.current.some((r) => r.status === "failed")
        ? null
        : b.noteId;
      if (!(await actions.endUpload(b.id, home)).ok) throw new Error();
      b.ended = true;
      setCloseFailed(false);
      onEnded(b.id);
      return true;
    } catch {
      setCloseFailed(true);
      return false;
    } finally {
      finishing.current = false;
      setClosing(false);
    }
  }

  async function send(i: number, slot: Slot | null, recover = false) {
    const b = batch.current;
    const row = live.current[i];
    if (!b || !row || !slot || (!recover && !slot.url)) {
      setStatus(i, "failed");
      return false;
    }
    setStatus(i, "uploading");
    try {
      const put = async (url: string) => {
        const response = await fetch(url, {
          method: "PUT",
          body: row.file,
          headers: { "content-type": mimeFor(slot.name), "x-upsert": "false" },
        });
        if (!response.ok) throw new Error();
      };
      const finish = () =>
        actions.finishUpload(b.id, slot.id, slot.name, folder);
      if (!recover && slot.url) await put(slot.url);
      let result = await finish();
      if (result.state === "missing" && recover) {
        await put(result.url);
        result = await finish();
      }
      if (result.state !== "recorded") {
        if (result.state === "changed")
          setSaid(
            "Access changed or this upload expired. Close and review the destination again.",
          );
        if (result.state === "invalid")
          setSaid(
            "The stored file does not match this upload. Choose the file again.",
          );
        throw new Error();
      }
      onAdded(result.file, b.id, result.file.note, row.file);
      setStatus(i, "done");
      return true;
    } catch {
      setStatus(i, "failed");
      return false;
    }
  }

  async function settle() {
    // Every file done: the batch is over. A failed one keeps it open for Retry.
    if (
      live.current.every((r) => r.status === "done" || r.status === "refused")
    )
      await end();
  }

  async function start() {
    if (!canStart) return;
    setStarted(true);
    setStarting(true);
    setSaid(null);
    const sending = live.current
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => r.status === "pending");
    let answer: Awaited<ReturnType<GalleryActions["startUpload"]>> = null;
    try {
      answer = await actions.startUpload({
        files: sending.map(({ r }) => ({
          name: r.file.name,
          size: r.file.size,
        })),
        noteId: note?.id ?? null,
        ...(note?.access ? { stamp: note.access.stamp } : {}),
        folderId: folder,
      });
    } catch {
      answer = null;
    }
    if (!answer) {
      setStarting(false);
      setStarted(false);
      setSaid(
        "Couldn't start the upload. Check the active hive and home note, then retry.",
      );
      return;
    }
    batch.current = { id: answer.batch, noteId: answer.noteId, ended: false };
    const slots = answer.slots;
    setRows((list) =>
      list.map((r, i) => {
        const at = sending.findIndex((x) => x.i === i);
        return at === -1 ? r : { ...r, slot: slots[at] ?? null };
      }),
    );
    // Each send marks its row uploading before its first wait, so `busy` never lapses.
    const sends = sending.map(({ i }, at) => send(i, slots[at] ?? null));
    setStarting(false);
    await Promise.all(sends);
    await settle();
  }

  async function retry(i: number) {
    if (closing || live.current[i]?.status !== "failed") return;
    if (await send(i, live.current[i]?.slot ?? null, true)) await settle();
  }

  async function close() {
    if (busy) return;
    if (await end()) onClose();
  }

  const finished = started && !busy;
  return (
    <div className={s.scrim}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-title"
        className={s.dialog}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            // While a start or a file is on its way, Escape does nothing.
            void close();
          }
        }}
      >
        <h2 id="upload-title" className={s.dialogTitle}>
          Upload files
        </h2>
        {!started && (
          <label className={s.choose}>
            <input
              type="file"
              multiple
              aria-label="Choose files"
              className={s.srOnly}
              onChange={(e) => {
                const chosen = [...(e.currentTarget.files ?? [])];
                e.currentTarget.value = "";
                setRows((list) => [...list, ...rowsOf(chosen)]);
              }}
            />
            <span aria-hidden="true">Choose files…</span>
          </label>
        )}
        {rows.length > 0 && (
          <ul role="list" aria-label="Files to upload" className={s.uploads}>
            {rows.map((r, i) => (
              <li key={i} className={s.upload} data-status={r.status}>
                <span className={s.uploadName} dir="auto" title={r.file.name}>
                  {r.slot?.name ?? r.file.name}
                </span>
                <span className={s.factQuiet}>{sizeText(r.file.size)}</span>
                <span className={s.uploadStatus} role="status">
                  {STATUS[r.status]}
                </span>
                {r.status === "failed" && r.slot && (
                  <button
                    type="button"
                    className={s.textButton}
                    onClick={() => retry(i)}
                  >
                    Retry
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {tooMany && (
          <p role="alert" className={s.refused}>
            At most {FILES_MAX} files at a time.
          </p>
        )}
        <div className={s.dialogField}>
          <span className={s.label}>Home note</span>
          <p className={s.factQuiet}>
            Choose a shared note to give its readers access. A folder alone
            keeps your files private.
          </p>
          {picking ? (
            <NotePicker
              findMyNotes={actions.findMyNotes}
              allowNone
              onPick={(n) => {
                setNote(n);
                setPicking(false);
              }}
              onCancel={() => setPicking(false)}
            />
          ) : (
            <p className={s.factText}>
              {note
                ? note.title + " · " + audienceText(note.access)
                : "No home note · Only you"}{" "}
              {!started && (
                <button
                  type="button"
                  className={s.textButton}
                  onClick={() => setPicking(true)}
                >
                  Change home note
                </button>
              )}
            </p>
          )}
        </div>
        <label className={s.dialogField}>
          <span className={s.label}>Folder</span>
          <select
            className={s.select}
            value={folderId}
            disabled={started}
            onChange={(e) => setFolderId(e.currentTarget.value)}
          >
            <option value="">No folder</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {folderPath(f.id, folders)}
              </option>
            ))}
          </select>
        </label>
        {said && (
          <p role="alert" className={s.refused}>
            {said}
          </p>
        )}
        {finished && rows.some((r) => r.status === "failed") && (
          <p className={s.factQuiet}>
            Retry failed files before closing. Unrecorded uploads will be
            cleaned up.
          </p>
        )}
        <div className={s.dialogButtons}>
          {closeFailed ? (
            <>
              <p role="alert">
                Session close pending. Uploaded files are saved.
              </p>
              <button
                type="button"
                className={s.primary}
                disabled={busy}
                onClick={close}
              >
                Retry close
              </button>
              <button
                type="button"
                className={s.quiet}
                disabled={busy}
                onClick={onClose}
              >
                Close for now
              </button>
            </>
          ) : finished ? (
            <button type="button" className={s.primary} onClick={close}>
              Done
            </button>
          ) : (
            <>
              <button
                type="button"
                className={s.primary}
                aria-disabled={!canStart}
                aria-busy={busy || undefined}
                onClick={start}
              >
                {sharing
                  ? "Upload and share"
                  : waiting.length === 1
                    ? "Upload 1 file"
                    : `Upload ${waiting.length} files`}
              </button>
              <button
                type="button"
                className={s.secondary}
                aria-disabled={busy}
                onClick={close}
              >
                Cancel
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
