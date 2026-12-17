"use client";
import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useAccount } from "./AccountContext";
import { searchMemory, type Hit } from "../app/search";
import s from "./FindMemory.module.css";
const Note = dynamic(() =>
  import("../map/WheelReader").then((m) => m.NoteBody),
);
const File = dynamic(() =>
  import("../map/WheelReader").then((m) => m.FileBody),
);

export function FindMemory({ q, clear }: { q: string; clear: () => void }) {
  const account = useAccount();
  if (!q.trim() || !account?.hiveId) return null;
  return (
    <Finder
      key={account.hiveId + q}
      q={q.trim()}
      hive={account.hiveId}
      clear={clear}
    />
  );
}
function Finder({
  q,
  hive,
  clear,
}: {
  q: string;
  hive: string;
  clear: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [more, setMore] = useState(false);
  const [hit, setHit] = useState<Hit | null>(null);
  const cursor = useRef<string | null>(null);
  const scroll = useRef(0);
  async function read(after: string | null) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const result = await searchMemory(hive, q, after);
      if (!result) {
        setError(true);
        return;
      }
      setPage((p) => (after ? [...p, ...result.hits] : result.hits));
      cursor.current = result.next;
      setMore(!!result.next);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const back = () => {
    setHit(null);
    requestAnimationFrame(() => {
      if (dialog.current) dialog.current.scrollTop = scroll.current;
    });
  };
  return (
    <>
      <button
        className={s.go}
        type="button"
        onClick={() => {
          dialog.current?.showModal();
          setHit(null);
          cursor.current = null;
          setPage([]);
          void read(null);
        }}
      >
        Search hive
      </button>
      <dialog
        aria-label="Search this hive"
        ref={dialog}
        className={s.panel}
        onCancel={(e) => {
          if (hit) {
            e.preventDefault();
            back();
          }
        }}
      >
        <div className={s.bar}>
          {hit ? (
            <button type="button" onClick={back}>
              ← Results
            </button>
          ) : (
            <strong>Search this hive</strong>
          )}
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
        <h2>{hit ? hit.title : "“" + q + "”"}</h2>
        {hit ? (
          <article>
            {hit.kind === "note" ? (
              <>
                <a href={"/vault?note=" + hit.id}>Open in Vault ↗</a>
                <Note id={hit.id} demo={false} />
              </>
            ) : (
              <File id={hit.id} name={hit.title} demo={false} />
            )}
          </article>
        ) : (
          <>
            <a href={"/gallery?approved=1&q=" + encodeURIComponent(q)}>
              Search approved documents →
            </a>
            {(["note", "file"] as const).map(
              (kind) =>
                page.some((x) => x.kind === kind) && (
                  <section key={kind}>
                    <h3>{kind === "note" ? "Notes" : "Files"}</h3>
                    {page
                      .filter((x) => x.kind === kind)
                      .map((row) => (
                        <button
                          type="button"
                          key={row.kind + row.id}
                          className={s.hit}
                          onClick={() => {
                            scroll.current = dialog.current?.scrollTop ?? 0;
                            setHit(row);
                            dialog.current?.scrollTo(0, 0);
                          }}
                        >
                          <span>{row.kind}</span>
                          <strong>{row.title}</strong>
                          <small>{row.location}</small>
                        </button>
                      ))}
                  </section>
                ),
            )}
            {!busy && !page.length && !error && (
              <button
                type="button"
                onClick={() => {
                  dialog.current?.close();
                  clear();
                }}
              >
                Clear search
              </button>
            )}
            <p role="status">
              {busy
                ? "Searching…"
                : error
                  ? "Search unavailable. Please try again."
                  : page.length === 0
                    ? "No readable notes or files match."
                    : more
                      ? "More matches available."
                      : "End of results"}
            </p>
            {!busy && (error || more) && (
              <button type="button" onClick={() => void read(cursor.current)}>
                {error ? "Retry" : "More results"}
              </button>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
