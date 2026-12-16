"use client";

import { useRef, useState } from "react";
import { useEntryDialog } from "../shell/useEntryDialog";
import { NOTE_TEXT_LIMIT, NOTE_TITLE_LIMIT, type VaultActions } from "./types";
import s from "./vault.module.css";
import css from "./NewNote.module.css";

export function NewNote({
  workspace,
  create,
  onSaved,
}: {
  workspace: { id: string; name: string };
  create: VaultActions["createNote"];
  onSaved: (id: string) => void;
}) {
  const { button, dialog } = useEntryDialog("new");
  const id = useRef<string | null>(null);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const ready = !!(title.trim() && text.trim()) && !busy;

  async function save() {
    if (!ready) return;
    setFailed(false);
    setBusy(true);
    let saved: string;
    try {
      // Keep this draft and its id together across retries. Closing and
      // reopening the composer in the same workspace also keeps the draft.
      id.current ??= crypto.randomUUID();
      const result = await create(workspace.id, id.current, title.trim(), text);
      if (!result.ok) {
        setFailed(true);
        return;
      }
      saved = id.current;
    } catch {
      setFailed(true);
      return;
    } finally {
      setBusy(false);
    }
    dialog.current?.close();
    id.current = null;
    setTitle("");
    setText("");
    onSaved(saved);
  }

  return (
    <>
      <button
        type="button"
        ref={button}
        aria-haspopup="dialog"
        className={s.primary + " " + css.launch}
        onClick={() => dialog.current?.showModal()}
      >
        New note
      </button>
      <dialog
        ref={dialog}
        className={css.composer}
        aria-label="New note"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <h2>New note</h2>
          <p className={css.privacy}>
            <svg
              width="15"
              height="15"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              aria-hidden="true"
            >
              <rect x="3" y="7" width="10" height="7" rx="1.5" />
              <path d="M5 7V5a3 3 0 0 1 6 0v2" />
            </svg>
            <span>
              Private in {workspace.name}. You choose who to share it with
              later.
            </span>
          </p>
          <label>
            Title
            <input
              required
              maxLength={NOTE_TITLE_LIMIT}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            Note text
            <textarea
              required
              rows={7}
              maxLength={NOTE_TEXT_LIMIT}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={busy}
            />
          </label>
          {failed && (
            <p role="alert">
              Couldn’t confirm the save. Your draft is still here. Try again.
            </p>
          )}
          <div className={css.actions}>
            <button
              type="button"
              className={s.secondary}
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
            <button type="submit" className={s.primary} disabled={!ready}>
              {busy ? "Saving…" : "Save note"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
