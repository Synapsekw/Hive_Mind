"use client";
import { useEffect, useState } from "react";
import { switchHive } from "../app/hives/actions";
import { useAccount } from "./AccountContext";
import s from "./notice.module.css";
export function announceHive(id: string) {
  try {
    localStorage.setItem("hm-current-hive", id);
  } catch {
    /* the server checks every saved selection */
  }
}
export function HiveChange() {
  const [stale, setStale] = useState(false);
  const current = useAccount()?.hiveId;
  useEffect(() => {
    if (!current) return;
    const changed = (e: StorageEvent) => {
      if (e.key === "hm-current-hive") setStale(e.newValue !== current);
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [current]);
  return stale ? (
    <aside role="alert" className={s.stale}>
      Another tab switched hives. Copy any draft, then{" "}
      <a href="/">reload the current hive</a> before saving.
    </aside>
  ) : null;
}
export function VisitHive({
  id,
  note,
  name,
}: {
  id: string;
  note: string;
  name: string;
}) {
  const [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  return (
    <>
      <button
        type="button"
        className={s.action}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const ok = await switchHive(id).catch(() => ({ ok: false }));
          if (ok.ok) {
            announceHive(id);
            location.replace("/vault?note=" + encodeURIComponent(note));
          } else {
            setBusy(false);
            setFailed(true);
          }
        }}
      >
        Switch to {name} and open note
      </button>
      {failed && (
        <p role="alert">
          This note is unavailable. Check your membership and try again.
        </p>
      )}
    </>
  );
}
