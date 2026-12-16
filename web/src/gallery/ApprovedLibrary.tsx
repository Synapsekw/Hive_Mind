"use client";
import { useEffect, useState } from "react";
import { Shell } from "../shell/Shell";
import {
  approvalDate,
  approvedLink,
  type ApprovedDocument,
  type ApprovalActions,
  type Listing,
  type Passage,
  type Target,
} from "./approved";
import s from "./approved.module.css";

function Summary({ doc }: { doc: ApprovedDocument }) {
  return (
    <span className={s.meta}>
      <b>Approved · v{doc.revision}</b> {doc.owner_name} ·{" "}
      {approvalDate(doc.approved_at)}{" "}
      {doc.status === "partial" && "· Partial text"}
    </span>
  );
}

export function DocumentList({
  actions,
  mine = false,
  query = "",
  choose,
}: {
  actions: ApprovalActions;
  mine?: boolean;
  query?: string;
  choose: (row: ApprovedDocument, term: string) => void;
}) {
  const [input, setInput] = useState(query);
  const [term, setTerm] = useState(query);
  const [request, setRequest] = useState({ after: null as string | null });
  const [page, setPage] = useState<Listing | null>(null);
  const [state, setState] = useState<"loading" | "error" | "ready">("loading");
  useEffect(() => {
    let live = true;
    actions
      .search(term, request.after, mine)
      .catch(() => null)
      .then((result) => {
        if (!live) return;
        if (!result) {
          setState("error");
          return;
        }
        setPage((previous) =>
          request.after && previous
            ? {
                documents: [...previous.documents, ...result.documents],
                next: result.next,
              }
            : result,
        );
        setState("ready");
      });
    return () => {
      live = false;
    };
  }, [term, request, mine, actions]);
  function fetchPage(after: string | null) {
    setState("loading");
    if (!after) setPage(null);
    setRequest({ after });
  }
  return (
    <div className={s.stack}>
      <form
        role="search"
        className={s.row}
        onSubmit={(e) => {
          e.preventDefault();
          setTerm(input.trim());
          fetchPage(null);
        }}
      >
        <input
          type="search"
          placeholder="Search titles or text"
          aria-label="Search approved documents"
          maxLength={200}
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
        <button className={s.primary}>Search</button>
      </form>
      {page?.documents.map((doc) => (
        <button
          className={s.item}
          type="button"
          key={doc.approval_id}
          onClick={() => choose(doc, term)}
        >
          <strong dir="auto">{doc.title}</strong>
          <Summary doc={doc} />
          <span dir="auto">{doc.excerpt}</span>
        </button>
      ))}
      {state === "loading" ? (
        <p role="status">Checking current approvals…</p>
      ) : state === "error" ? (
        <p role="alert">
          Couldn’t load approvals.{" "}
          <button type="button" onClick={() => fetchPage(request.after)}>
            Retry
          </button>
        </p>
      ) : !page?.documents.length ? (
        <p role="status">
          {term
            ? "No matching documents. Try a shorter phrase."
            : mine
              ? "You haven’t approved a document yet."
              : "No approved documents to show yet. Open a file you own in the Library and choose Review for AI."}
        </p>
      ) : page.next ? (
        <button type="button" onClick={() => fetchPage(page.next)}>
          Load more
        </button>
      ) : null}
    </div>
  );
}

function Reader({
  target,
  actions,
  open,
}: {
  target: Target;
  actions: ApprovalActions;
  open: (t: Target) => void;
}) {
  const [doc, setDoc] = useState<Passage | null | undefined>(undefined);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    actions
      .read(target)
      .catch(() => null)
      .then((value) => {
        if (active) setDoc(value);
      });
    return () => {
      active = false;
    };
  }, [target, actions]);
  if (doc === undefined) return <p role="status">Checking this version…</p>;
  if (!doc)
    return (
      <div className={s.stack}>
        <h2>This version is unavailable</h2>
        <p>
          It may have changed, been withdrawn or be outside your access. Check
          that you’re in the right team.
        </p>
        {target.approval && (
          <button
            onClick={() => open({ id: target.id, approval: null, part: 1 })}
          >
            Open latest version
          </button>
        )}
      </div>
    );
  const href = approvedLink(doc.document_id, doc.approval_id, doc.part);
  const move = (part: number) =>
    open({ id: doc.document_id, approval: doc.approval_id, part });
  return (
    <article className={s.stack}>
      <h1 dir="auto">{doc.title}</h1>
      <Summary doc={doc} />
      {doc.status === "partial" && (
        <p className={s.warning}>
          Partial text. Check the original file before relying on missing
          details.
        </p>
      )}
      <div className={s.row}>
        <button
          className={s.primary}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                doc.title +
                  " · v" +
                  doc.revision +
                  " · " +
                  doc.owner_name +
                  " · " +
                  approvalDate(doc.approved_at) +
                  " · Part " +
                  doc.part +
                  "\n" +
                  location.origin +
                  href,
              );
              setMessage("Citation copied");
            } catch {
              setMessage("Use Citation link to copy the address.");
            }
          }}
        >
          Copy citation
        </button>

        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                "Use Hive Mind to call hive_read_document with document_id " +
                  doc.document_id +
                  " and approval_id " +
                  doc.approval_id +
                  ". Read all parts and summarize the key facts for my report. Include a citation with the title, revision, approval date and source link. Flag partial coverage or missing facts. If the version has changed, ask for the latest approved link.",
              );
              setMessage("AI prompt copied");
            } catch {
              setMessage(
                "Copy the citation link and paste it into a chat with Hive Mind enabled.",
              );
            }
          }}
        >
          Copy AI prompt
        </button>
        <button
          onClick={async () => {
            const result = await actions
              .original(doc.document_id, doc.approval_id)
              .catch(() => null);
            if (result) window.location.assign(result.url);
            else
              setMessage(
                "Couldn’t download this version. Check the latest approval and your access.",
              );
          }}
        >
          Download original
        </button>
      </div>
      <div className={s.row}>
        <a href={href}>Citation link</a>
        <a href={approvedLink(doc.document_id)}>Latest version</a>
      </div>
      {message && <p role="status">{message}</p>}
      <pre dir="auto" tabIndex={0}>
        {doc.text}
      </pre>
      <div className={s.row}>
        {doc.part > 1 && (
          <button onClick={() => move(doc.part - 1)}>Previous part</button>
        )}
        <span>Part {doc.part}</span>
        {doc.next_part && (
          <button onClick={() => move(doc.next_part!)}>Next part</button>
        )}
      </div>
    </article>
  );
}

export function ApprovedLibrary({
  actions,
  initial = null,
  query = "",
  inbox = 0,
}: {
  actions: ApprovalActions;
  initial?: Target | null;
  query?: string;
  inbox?: number;
}) {
  const [target, setTarget] = useState(initial);
  const [search, setSearch] = useState(query);
  function open(t: Target | null) {
    setTarget(t);
    window.scrollTo(0, 0);
  }
  return (
    <div data-workspace="">
      <Shell current="gallery" inbox={inbox} />
      <main className={s.library}>
        {target ? (
          <>
            <button type="button" className={s.back} onClick={() => open(null)}>
              ← Approved documents
            </button>
            <Reader
              key={JSON.stringify(target)}
              target={target}
              actions={actions}
              open={open}
            />
          </>
        ) : (
          <>
            <div className={s.row}>
              <a href="/gallery">← All files</a>
              <a href="/settings?tab=agents&connect=1">
                Connect Claude or ChatGPT
              </a>
            </div>
            <header>
              <h1>Approved documents</h1>
              <p>
                Find the current approved version of each document you can
                access. Connected Claude and ChatGPT can read the same approved
                text.
              </p>
            </header>
            <DocumentList
              actions={actions}
              query={search}
              choose={(doc, term) => {
                setSearch(term);
                open({
                  id: doc.document_id,
                  approval: doc.approval_id,
                  part: 1,
                });
              }}
            />
          </>
        )}
      </main>
    </div>
  );
}
