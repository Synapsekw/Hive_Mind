"use client";
import { useState, useRef } from "react";
import type { Member } from "./types";
import { changeMember } from "../app/settings/membership";
import s from "./settings.module.css";
export function MemberActions({
  hive,
  name,
  m,
  owner,
}: {
  hive: string;
  name: string;
  m: Member;
  owner: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [transfer, setTransfer] = useState(false);
  const [withdraw, setWithdraw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (m.role === "owner" || (!owner && !m.isMe)) return null;
  const action = m.isMe ? "Leave hive" : "Remove member";
  const label = transfer ? "Transfer ownership" : action;
  const open = (handoff: boolean) => {
    setTransfer(handoff);
    setWithdraw(false);
    setError(false);
    ref.current?.showModal();
  };
  return (
    <div className={s.memberActions}>
      <button className={s.secondary} type="button" onClick={() => open(false)}>
        {action}
      </button>
      {!m.isMe && (
        <button
          className={s.secondary}
          type="button"
          onClick={() => open(true)}
        >
          Transfer ownership
        </button>
      )}
      <dialog
        ref={ref}
        className={s.memberDialog}
        aria-label={label}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2 className={s.dialogTitle}>
          {transfer
            ? "Transfer " + name + " to " + m.name + "?"
            : m.isMe
              ? "Leave " + name + "?"
              : "Remove " + m.name + " from " + name + "?"}
        </h2>
        {transfer ? (
          <p>
            You’ll become a member. {m.name} can invite or remove people and
            delete this hive. Only the new owner can transfer it back.
          </p>
        ) : (
          <>
            <p>
              {m.isMe ? "You" : m.name} will lose access immediately, including
              agents and sync. Rejoining requires a new invitation and creates a
              new space. Private notes stay inaccessible.
            </p>
            <p>
              Downloads already saved stay with their recipients. Existing file
              links can work for up to ten minutes.
            </p>
            <label>
              <input
                type="checkbox"
                checked={withdraw}
                disabled={busy}
                onChange={(e) => setWithdraw(e.target.checked)}
              />{" "}
              Withdraw shared notes and attached files
            </label>
            <p>
              {withdraw
                ? "Existing readers will lose access, including through accepted links."
                : "Current sharing and author names will be preserved."}
            </p>
          </>
        )}
        {error && (
          <p role="alert">
            Couldn’t change membership. Check your hive, roles and ownership
            limits, then refresh.
          </p>
        )}
        <div className={s.dialogFoot}>
          <button
            type="button"
            className={s.secondary}
            disabled={busy}
            onClick={() => ref.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className={s.confirm}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const ok = await changeMember(
                hive,
                m.id,
                transfer ? "transfer" : m.isMe ? "leave" : "remove",
                withdraw,
              ).catch(() => false);
              if (ok) location.replace(m.isMe ? "/" : "/settings?tab=people");
              else {
                setError(true);
                setBusy(false);
              }
            }}
          >
            {busy ? "Saving…" : label}
          </button>
        </div>
      </dialog>
    </div>
  );
}
