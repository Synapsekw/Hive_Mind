"use client";
import { FindMemory } from "../shell/FindMemory";

// The vault screen. The only state holder: the chosen folder, the open folders and the filter,
// all client state that survives choosing a note. The tab comes from the URL. The open note
// comes from the URL on a load; a click on a note asks the server for that note alone
// (`actions.openNote`) and puts it in the address, so the list is not read again. Writes go
// through `actions`, and the database decides whether they are allowed.
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from "react";
import type { ImportActions } from "../import/types";
import { Shell, useWalkthrough } from "../shell/Shell";
import { NewNote } from "./NewNote";
import { AddNotes, type AddNotesKey } from "./AddNotes";
import { Connect } from "./Connect";
import { CONNECT, CONNECT_LINE } from "./connectText";
import { Attach } from "./Attach";
import { ATTACH, ATTACH_LINE } from "./attachText";
import { Folders } from "./Folders";
import dynamic from "next/dynamic";
import { IMPORT, IMPORT_LINE } from "./importText";
import { Recovery } from "./Recovery";
import { PanelDialog } from "./PanelDialog";
import { folderMark } from "./marks";
import { NoteList } from "./NoteList";
import { noteOfClick, openFrom, reduceOpen } from "./openNote";
import { Summary } from "./Summary";
import { byOwner, overview, sharedOverview } from "./overview";
import { Preview } from "./Preview";
import { ScopePicker } from "./ScopePicker";
import {
  DELETE_FAILED,
  DELETED,
  LINK_COPIED,
  LINK_NOT_COPIED,
  UNLINK_FAILED,
} from "./sentences";
import { ShareControl } from "./ShareControl";
import { Tabs } from "./Tabs";
import { TopicList } from "./TopicList";
import {
  ALL_NOTES,
  added,
  BY_FOLDERS,
  BY_TOPICS,
  NO_TOPIC,
  removed,
  SWITCH,
} from "./topicText";
import { topicTree } from "./topicTree";
import { buildTree, notesIn, type Scope, type TreeNode } from "./tree";
import type {
  OpenAnswer,
  TopicChange,
  VaultActions,
  VaultData,
  VaultNote,
} from "./types";
import s from "./vault.module.css";
import library from "./library.module.css";

const Import = dynamic(() => import("./Import").then((m) => m.Import), {
  loading: () => <p role="status">Loading import…</p>,
});

const ancestors = (path: string) => {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
};

function find(root: TreeNode, path: string): TreeNode | null {
  if (root.path === path) return root;
  for (const c of root.children) {
    if (path === c.path || path.startsWith(`${c.path}/`)) return find(c, path);
  }
  return null;
}

const count = (n: number) =>
  `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} ${n === 1 ? "note" : "notes"}`;

type Local = {
  tab: string;
  scope: Scope;
  opened: Set<string>;
  q: string;
  by: "folders" | "topics";
  /** The kinds open in the topic list. */
  kinds: Set<string>;
};

function fresh(data: VaultData, tab: string): Local {
  const open = data.open && "note" in data.open ? data.open.note : null;
  return {
    tab,
    scope: { kind: "all" },
    opened: new Set(open ? ancestors(open.path) : []),
    q: "",
    by: "folders",
    kinds: new Set(),
  };
}

export function Vault({
  data: served,
  now,
  actions,
  importer,
  inbox,
}: {
  data: VaultData;
  now: number;
  actions: VaultActions;
  /** Importing a folder of notes. Without it the vault offers no import. */
  importer?: ImportActions;
  /** How much waits in the inbox, for the rail. */
  inbox?: number;
}) {
  const base = usePathname();
  const walkthrough = useWalkthrough();
  const landing = useRef(served.open);
  useEffect(() => {
    const opened = landing.current;
    if (base !== "/vault" || !opened || !("note" in opened)) return;
    const mark = () => {
      if (document.hidden || !landing.current) return;
      landing.current = null;
      void import("../lib/supabase/browser")
        .then(async ({ createBrowserSupabase }) => {
          await createBrowserSupabase().rpc("touch_memory", {
            p_hive: served.hive.id,
            p_note: opened.note.id,
          });
        })
        .catch(() => {});
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [base, served.hive.id]);
  const router = useRouter();
  // Notes deleted here. They stay out even if a refresh is slow to drop them.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  // Links ended here. They stay out even if a refresh is slow to drop them.
  const [unlinked, setUnlinked] = useState<ReadonlySet<string>>(new Set());
  // What the last delete came to, or that an unlink did not work. It is shown until the person
  // opens another note, deletes or unlinks again, or dismisses it.
  const [said, setSaid] = useState<{ text: string; failed: boolean } | null>(
    null,
  );
  // The open note, held here: the one served, or the one the person last asked for.
  const [opening, dispatch] = useReducer(reduceOpen, served.open, openFrom);
  // A new server render (a load, a tab, a re-read after a change) brings its own open note; it
  // is taken unless the person has since asked for another.
  const [seenOpen, setSeenOpen] = useState(served.open);
  if (seenOpen !== served.open) {
    setSeenOpen(served.open);
    dispatch({ type: "served", open: served.open });
  }
  // The note this screen shows or is on its way to, readable at once by the click that comes
  // before the next render and by a delete that finishes after it.
  const wanted = useRef<string | null>(opening.wanted);
  useEffect(() => {
    wanted.current = opening.wanted;
  }, [opening.wanted]);
  // The id of the latest request for a note.
  const seq = useRef(0);
  // The note the preview shows now.
  const shownId =
    opening.open && "note" in opening.open ? opening.open.note.id : null;
  // Deletes on their way, by note: a second request for the same note joins the first.
  const deleting = useRef(new Map<string, Promise<boolean>>());
  // The panel in the dialog over the vault: the import, connecting wiki links, attaching topics,
  // or none; never two. While one is at work it cannot be closed, and the dialog covers the bar,
  // so no other can be opened.
  const [panel, setPanel] = useState<"import" | "connect" | "attach" | null>(
    null,
  );
  const [recovery, setRecovery] = useState<{
    source: string | null;
    workspace: string;
  } | null>(null);
  const recoveryRef = useRef<HTMLButtonElement>(null);
  const [panelBusy, setPanelBusy] = useState(false);
  // The workspace the connect and attach panels were opened on: they keep it, whatever tab is
  // opened meanwhile.
  const [connectIn, setConnectIn] = useState<{
    id: string;
    name: string;
  } | null>(null);
  // The Add notes button, where the focus goes back to when a panel closes.
  const addRef = useRef<HTMLButtonElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const importing = panel === "import";
  const connecting = panel === "connect" && connectIn !== null;
  const attaching = panel === "attach" && connectIn !== null;
  function closePanel() {
    setPanel(null);
    // Add notes is not there on "Shared with me", reached while a run was in flight: the
    // filter is, so the focus never falls to the page.
    (addRef.current ?? filterRef.current)?.focus();
  }
  const main = useRef<HTMLElement>(null);
  const [picking, setPicking] = useState(false);
  // Where the focus goes once a deleted note has left the page.
  const target = useRef<{ row: HTMLElement | null } | null>(null);

  /**
   * Opens a note without reloading the page: the preview keeps what it shows until the note
   * arrives, and only the latest request's answer is shown. `href`, when given, is pushed as
   * the new address. A note of another tab than the one on screen is then read again by the
   * server, which picks its tab, as a load of its address would.
   */
  async function openNote(id: string | null, href: string | null) {
    const at = ++seq.current;
    if (id !== wanted.current) setSaid(null);
    wanted.current = id;
    dispatch({ type: "request", id, seq: at });
    if (href !== null && href !== window.location.href)
      window.history.pushState(null, "", href);
    if (id === null) return;
    let result: OpenAnswer;
    try {
      result = await actions.openNote(id);
    } catch {
      result = { ok: false };
    }
    dispatch({ type: "answer", seq: at, result });
    if (at !== seq.current || !result.ok || !result.open) return;
    if (!("note" in result.open)) return;
    const n = result.open.note;
    const tab = n.member_id === served.me ? n.workspace_id : "shared";
    const shownTab = served.tab.kind === "shared" ? "shared" : served.tab.id;
    if (tab !== shownTab) router.refresh();
  }

  // A plain click on a link to a note of this screen (a row, a linked note) opens it here.
  // Any other click (a modifier, another button, a new tab) is the browser's.
  function follow(e: MouseEvent<HTMLElement>) {
    const link = (e.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (!link) return;
    const id = noteOfClick(e, link, window.location);
    if (id === null) return;
    e.preventDefault();
    if (id === shownId && !opening.pending) {
      backToNotes.current?.focus();
      return;
    }
    void openNote(id, link.href);
  }

  // Back and forward: the note the address names, without adding an entry.
  const onPop = useRef<() => void>(() => {});
  onPop.current = () => {
    if (window.location.pathname !== base) return;
    const id = new URLSearchParams(window.location.search).get("note");
    if (id === shownId && !opening.pending) return;
    void openNote(id, null);
  };
  useEffect(() => {
    const pop = () => onPop.current();
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  // When the panes stack, opening a note from deep in the list must bring it
  // into view. On desktop the return button is hidden and focus stays on the row.
  const backToNotes = useRef<HTMLButtonElement>(null);
  const lastShown = useRef(shownId);
  useEffect(() => {
    if (lastShown.current !== shownId || opening.failed)
      backToNotes.current?.focus();
    lastShown.current = shownId;
  }, [shownId, opening.failed]);

  function dismiss() {
    // The button leaves the page: the focus goes to the open note's row, else as after a delete.
    target.current = {
      row:
        main.current?.querySelector<HTMLElement>(
          'nav[aria-label="Notes"] a[aria-current="page"]',
        ) ?? null,
    };
    setSaid(null);
  }

  // Kept apart from the open note, so opening one does not make the list anew.
  const notes = useMemo(
    () =>
      gone.size === 0
        ? served.notes
        : served.notes.filter((n) => !gone.has(n.id)),
    [served.notes, gone],
  );
  const data = useMemo<VaultData>(() => {
    let open = opening.open;
    if (open && "note" in open && (gone.size > 0 || unlinked.size > 0))
      open = gone.has(open.note.id)
        ? null
        : { ...open, links: open.links.filter((l) => !unlinked.has(l.id)) };
    if (notes === served.notes && open === served.open) return served;
    return { ...served, notes, open };
  }, [served, notes, opening.open, gone, unlinked]);

  // Runs after every render, once the deleted note's row is out of the page.
  useEffect(() => {
    const want = target.current;
    if (!want) return;
    target.current = null;
    // The row beside the deleted one; else the first note; else the open tab.
    const next =
      (want.row?.isConnected ? want.row : null) ??
      main.current?.querySelector<HTMLElement>('nav[aria-label="Notes"] a') ??
      main.current?.querySelector<HTMLElement>(
        'nav[aria-label="Workspaces"] [aria-current="page"]',
      );
    next?.focus();
  });

  // The tab on screen when Delete was pressed.
  const shown = served.tab;
  function deleteNote(
    id: string,
    token: string,
    keep: boolean,
  ): Promise<boolean> {
    const pending = deleting.current.get(id);
    if (pending) return pending;
    const run = (async () => {
      setSaid(null);
      let ok = false;
      try {
        ok = (await actions.deleteNote(id, token, keep)).ok === true;
      } catch {
        ok = false;
      }
      deleting.current.delete(id);
      if (!ok) {
        setSaid({ text: DELETE_FAILED, failed: true });
        // It may have been refused because the note is already gone: re-read.
        router.refresh();
        return false;
      }
      // Asked of what the person last opened, not of this render or of the address: they may
      // have opened another note while the delete ran, and that one must stay open.
      const stillOpen = wanted.current === id;
      const at = document.activeElement;
      const note = main.current?.querySelector('section[aria-label="Note"]');
      // The focus is moved only from the note that is leaving, or from nowhere.
      if (stillOpen && (!at || at === document.body || note?.contains(at))) {
        const rows = [
          ...(main.current?.querySelectorAll<HTMLElement>(
            'nav[aria-label="Notes"] a',
          ) ?? []),
        ];
        const i = rows.findIndex(
          (el) => el.getAttribute("aria-current") === "page",
        );
        target.current = {
          row: i < 0 ? null : (rows[i + 1] ?? rows[i - 1] ?? null),
        };
      }
      setGone((set) => new Set(set).add(id));
      setSaid({ text: DELETED, failed: false });
      if (stillOpen) {
        // Close the note: the same address without it. The note chose the tab, so the address
        // now names that tab itself; else a bare link to the note would fall back to the first
        // workspace.
        wanted.current = null;
        dispatch({ type: "request", id: null, seq: ++seq.current });
        const q = new URLSearchParams(window.location.search);
        q.delete("note");
        if (shown.kind === "shared") {
          q.delete("ws");
          q.set("tab", "shared");
        } else {
          q.delete("tab");
          q.set("ws", shown.id);
        }
        router.replace(`${base}?${q}`, { scroll: false });
      }
      router.refresh();
      return true;
    })();
    deleting.current.set(id, run);
    return run;
  }

  // Ends a link of the open note. The database decides whether it may be ended and what is
  // still readable afterwards; the page is read again either way.
  async function unlink(linkId: string): Promise<boolean> {
    const from = wanted.current;
    setSaid(null);
    let ok = false;
    try {
      ok = (await actions.unlink(linkId)).ok === true;
    } catch {
      ok = false;
    }
    if (!ok) {
      setSaid({ text: UNLINK_FAILED, failed: true });
      router.refresh();
      return false;
    }
    // The row and its question leave the page. The focus goes to the open note's row in the
    // list, and only from the note the link was on, or from nowhere.
    const at = document.activeElement;
    const note = main.current?.querySelector('section[aria-label="Note"]');
    if (
      wanted.current === from &&
      (!at || at === document.body || note?.contains(at))
    )
      target.current = {
        row:
          main.current?.querySelector<HTMLElement>(
            'nav[aria-label="Notes"] a[aria-current="page"]',
          ) ?? null,
      };
    setUnlinked((set) => new Set(set).add(linkId));
    router.refresh();
    return true;
  }

  // Takes a topic off a note. The database decides whether the caller may; the page is read again
  // once, and only when it worked. A refusal is said beside the chips, not here.
  async function removeTopic(
    noteId: string,
    topicId: string,
  ): Promise<boolean> {
    setSaid(null);
    let ok = false;
    try {
      ok = (await actions.detachTopic(noteId, topicId)).ok === true;
    } catch {
      ok = false;
    }
    if (!ok) return false;
    const name = served.topics.find((t) => t.id === topicId)?.name ?? "";
    setSaid({ text: removed(name), failed: false });
    router.refresh();
    return true;
  }

  async function addTopic(
    noteId: string,
    topicId: string,
  ): Promise<TopicChange> {
    setSaid(null);
    let change: TopicChange = { ok: false, reason: "failed" };
    try {
      change = await actions.addTopic(noteId, topicId);
    } catch {
      change = { ok: false, reason: "failed" };
    }
    if (!change.ok) return change;
    const name = served.topics.find((t) => t.id === topicId)?.name ?? "";
    setSaid({ text: added(name), failed: false });
    router.refresh();
    return change;
  }

  const tabKey = data.tab.kind === "shared" ? "shared" : data.tab.id;
  const [local, setLocal] = useState<Local>(() => fresh(data, tabKey));
  // A new tab starts from "All notes" with nothing filtered.
  if (local.tab !== tabKey) {
    setLocal(fresh(data, tabKey));
    setPicking(false);
    // The connect and attach panels belong to the workspace they were opened on. A run goes on
    // to its counts.
    if ((panel === "connect" || panel === "attach") && !panelBusy)
      setPanel(null);
  }

  const shared = data.tab.kind === "shared";
  const wsId = data.tab.kind === "workspace" ? data.tab.id : null;
  // A workspace tab is always one of the person's own.
  const ownWorkspace = wsId
    ? (data.workspaces.find((w) => w.id === wsId) ?? null)
    : null;
  const tree = useMemo(
    () => buildTree(data.notes, data.folders),
    [data.notes, data.folders],
  );
  const held = data.notes.filter((n) => n.quarantined).length;
  const byTopic = useMemo(
    () => topicTree(data.notes, data.topics),
    [data.notes, data.topics],
  );

  // Drop a chosen folder, "Held" or topic that the refreshed data no longer has.
  let scope = local.scope;
  const folderNode = scope.kind === "folder" ? find(tree, scope.path) : null;
  const topicNow = scope.kind === "topic" ? scope.id : null;
  if (
    (scope.kind === "folder" && !folderNode) ||
    (scope.kind === "held" && held === 0) ||
    (scope.kind === "topic" &&
      !byTopic.kinds.some((k) => k.topics.some((x) => x.id === topicNow))) ||
    (scope.kind === "untopiced" && byTopic.none === 0)
  )
    scope = { kind: "all" };

  const summary = useMemo(
    () =>
      shared
        ? { kind: "shared" as const, data: sharedOverview(data.notes) }
        : {
            kind: "workspace" as const,
            data: overview(data.notes, tree, now),
          },
    [data.notes, tree, now, shared],
  );
  const wsName =
    ownWorkspace?.name ??
    data.workspaces.find((w) => w.id === wsId)?.name ??
    "";

  const listed = useMemo(
    () => notesIn(data.notes, scope, local.q),
    [data.notes, scope, local.q],
  );
  const groups = useMemo(
    () => (shared ? byOwner(listed, data.members) : null),
    [shared, listed, data],
  );

  const hrefWorkspace = (id: string) => `${base}?ws=${encodeURIComponent(id)}`;
  const hrefShared = `${base}?tab=shared`;
  // The note alone: the open note decides the tab.
  const hrefNote = (id: string) => `${base}?note=${encodeURIComponent(id)}`;
  const hrefFor = (n: VaultNote) =>
    shared
      ? `${hrefShared}&note=${encodeURIComponent(n.id)}`
      : `${hrefWorkspace(wsId!)}&note=${encodeURIComponent(n.id)}`;

  const openId = data.open && "note" in data.open ? data.open.note.id : null;

  let empty: string | null = null;
  if (data.notes.length === 0)
    empty = shared
      ? "Nobody has shared a note with you yet."
      : "Choose New note to write your first private note.";
  else if (listed.length === 0) empty = "No notes match the filter.";

  const more = data.truncated
    ? shared
      ? "Showing the first 500 notes."
      : "Showing the first 2,000 notes."
    : null;

  let title = shared ? "Shared with me" : "All notes";
  if (scope.kind === "held") title = "Held";
  if (scope.kind === "folder") title = scope.path;
  if (scope.kind === "untopiced") title = NO_TOPIC;
  if (scope.kind === "topic")
    title = data.topics.find((x) => x.id === scope.id)?.name ?? ALL_NOTES;

  const scopeList = (
    <>
      <div
        role="group"
        aria-label={SWITCH}
        className={`${library.tabs} ${s.switch}`}
      >
        {(
          [
            ["folders", BY_FOLDERS],
            ["topics", BY_TOPICS],
          ] as const
        ).map(([by, label]) => (
          <button
            key={by}
            type="button"
            className={library.tab}
            aria-pressed={local.by === by}
            onClick={() =>
              setLocal((l) =>
                l.by === by ? l : { ...l, by, scope: { kind: "all" } },
              )
            }
          >
            {label}
          </button>
        ))}
      </div>
      {local.by === "topics" ? (
        <TopicList
          tree={byTopic}
          total={data.notes.length}
          hiveEmpty={data.topics.length === 0}
          scope={scope}
          opened={local.kinds}
          onScope={(next) => {
            setPicking(false);
            setLocal((l) => ({ ...l, scope: next }));
          }}
          onToggle={(kind) =>
            setLocal((l) => {
              const kinds = new Set(l.kinds);
              if (kinds.has(kind)) kinds.delete(kind);
              else kinds.add(kind);
              return { ...l, kinds };
            })
          }
        />
      ) : (
        <Folders
          root={tree}
          scope={scope}
          opened={local.opened}
          held={held}
          members={data.members}
          onScope={(next) => {
            setPicking(false);
            setLocal((l) => {
              const opened = new Set(l.opened);
              if (next.kind === "folder") opened.add(next.path);
              return { ...l, scope: next, opened };
            });
          }}
          onToggle={(path) =>
            setLocal((l) => {
              const opened = new Set(l.opened);
              if (opened.has(path)) opened.delete(path);
              else opened.add(path);
              return { ...l, opened };
            })
          }
        />
      )}
    </>
  );

  const header = (
    <div className={s.listHead}>
      <div className={s.listTitleRow}>
        {shared ? (
          <h2 className={s.listTitle} title={title}>
            {title}
          </h2>
        ) : (
          <ScopePicker title={title} open={picking} onOpenChange={setPicking}>
            {scopeList}
          </ScopePicker>
        )}
        <span className={s.listCount}>{count(listed.length)}</span>
      </div>
      {scope.kind === "folder" && folderNode && wsId && (
        <ShareControl
          key={`${wsId}:${scope.path}`}
          subject="folder"
          path={scope.path}
          mark={folderMark(folderNode.rule, data.members)}
          current={
            folderNode.rule
              ? {
                  visibility: folderNode.rule.visibility,
                  shared_with: folderNode.rule.shared_with,
                }
              : { visibility: null, shared_with: [] }
          }
          hive={data.hive}
          members={data.members}
          me={data.me}
          loadPreview={() => actions.preview(wsId, scope.path)}
          onSave={(c) => actions.saveFolder(wsId, scope.path, c)}
        />
      )}
    </div>
  );

  return (
    <div data-workspace="" className={s.root}>
      <Shell current="vault" inbox={inbox} />
      <main
        ref={main}
        aria-label="Vault"
        className={`${s.panel} rise`}
        style={{ "--rise-delay": "0.08s" } as CSSProperties}
        onClickCapture={follow}
      >
        <div className={library.bar}>
          <Tabs
            data={data}
            hrefWorkspace={hrefWorkspace}
            hrefShared={hrefShared}
          />
          <label className={library.filter}>
            <span className={s.srOnly}>Filter notes</span>
            <input
              ref={filterRef}
              type="search"
              placeholder="Filter notes"
              title="Filter by title or path"
              value={local.q}
              onChange={(e) => {
                const q = e.currentTarget.value;
                setLocal((l) => ({ ...l, q }));
              }}
            />
          </label>
          {local.q.trim() && (
            <FindMemory
              q={local.q}
              clear={() => setLocal((l) => ({ ...l, q: "" }))}
            />
          )}
          {wsId && (
            <button
              ref={recoveryRef}
              type="button"
              className={`${s.quiet} ${s.archiveButton}`}
              title="Recently deleted"
              aria-label="Recently deleted"
              onClick={() => setRecovery({ source: null, workspace: wsId })}
            >
              <svg
                aria-hidden="true"
                width="17"
                height="17"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.5"
              >
                <path d="M2 3v5h5M2.6 8a7.5 7.5 0 1 1 .8 6M10 6v4l3 2" />
              </svg>
              <span>Recently deleted</span>
            </button>
          )}
          {ownWorkspace && (
            <NewNote
              key={ownWorkspace.id}
              workspace={ownWorkspace}
              create={actions.createNote}
              onSaved={(id) => {
                setLocal(fresh(data, tabKey));
                setSaid({ text: "Saved privately.", failed: false });
                router.push(
                  hrefNote(id) +
                    "&ws=" +
                    encodeURIComponent(ownWorkspace.id) +
                    (walkthrough ? "&live=1" : ""),
                  { scroll: false },
                );
              }}
            />
          )}
          {importer && !shared && (
            <AddNotes
              buttonRef={addRef}
              items={[
                { key: "import", name: IMPORT, line: IMPORT_LINE },
                ...(ownWorkspace
                  ? ([
                      { key: "connect", name: CONNECT, line: CONNECT_LINE },
                      { key: "attach", name: ATTACH, line: ATTACH_LINE },
                    ] as const)
                  : []),
              ]}
              onChoose={(key: AddNotesKey) => {
                if (key !== "import") setConnectIn(ownWorkspace);
                setPanel(key);
              }}
            />
          )}
        </div>
        {recovery && recovery.workspace === wsId && (
          <Recovery
            key={wsId}
            {...recovery}
            actions={actions}
            onClose={() => {
              setRecovery(null);
              recoveryRef.current?.focus();
            }}
          />
        )}
        {/* How the last delete or unlink went. The status element is always here, so it is announced. */}
        <div
          className={said ? s.said : s.srOnly}
          data-failed={said?.failed || undefined}
        >
          <p role="status" className={s.saidText}>
            {said?.text ?? ""}
          </p>
          {said && (
            <button
              type="button"
              className={s.quiet}
              aria-label="Dismiss message"
              onClick={dismiss}
            >
              Dismiss
            </button>
          )}
        </div>
        {importer && importing && (
          <PanelDialog label={IMPORT} busy={panelBusy} onClose={closePanel}>
            <Import
              workspaces={data.workspaces}
              current={wsId}
              actions={importer}
              hrefWorkspace={hrefWorkspace}
              onClose={closePanel}
              onBusy={setPanelBusy}
            />
          </PanelDialog>
        )}
        {importer && connecting && connectIn && (
          <PanelDialog label={CONNECT} busy={panelBusy} onClose={closePanel}>
            <Connect
              workspace={connectIn}
              connect={importer.connect}
              onClose={closePanel}
              onBusy={setPanelBusy}
            />
          </PanelDialog>
        )}
        {importer && attaching && connectIn && (
          <PanelDialog label={ATTACH} busy={panelBusy} onClose={closePanel}>
            <Attach
              workspace={connectIn}
              attach={importer.attach}
              onClose={closePanel}
              onBusy={setPanelBusy}
            />
          </PanelDialog>
        )}
        <div className={s.cols}>
          <NoteList
            header={header}
            notes={listed}
            groups={groups}
            openId={openId}
            hrefFor={hrefFor}
            now={now}
            members={data.members}
            topics={data.topics}
            empty={empty}
            more={more}
          />
          <Preview
            back={
              <button
                type="button"
                ref={backToNotes}
                className={s.back}
                onClick={() => {
                  dismiss();
                  void openNote(
                    null,
                    shared ? hrefShared : hrefWorkspace(wsId!),
                  );
                }}
              >
                <span aria-hidden="true">←</span> Back to notes
              </button>
            }
            data={data}
            pending={opening.pending}
            failed={opening.failed}
            onSave={actions.saveNote}
            onRelease={actions.release}
            onReview={actions.reviewNote}
            onDelete={deleteNote}
            onDeletePreview={actions.deletePreview}
            onHistory={(source) => {
              if (wsId) setRecovery({ source, workspace: wsId });
            }}
            onUnlink={unlink}
            onRemoveTopic={removeTopic}
            onAddTopic={addTopic}
            hrefNote={hrefNote}
            idle={
              summary.kind === "shared" ? (
                <Summary
                  kind="shared"
                  data={summary.data}
                  hrefFor={hrefFor}
                  now={now}
                />
              ) : (
                <Summary
                  kind="workspace"
                  name={wsName}
                  data={summary.data}
                  hrefFor={hrefFor}
                  now={now}
                  onReview={() => {
                    setPicking(false);
                    setLocal((l) => ({
                      ...l,
                      by: "folders",
                      scope: { kind: "held" },
                    }));
                  }}
                />
              )
            }
            onCopied={(ok) =>
              setSaid({
                text: ok ? LINK_COPIED : LINK_NOT_COPIED,
                failed: !ok,
              })
            }
          />
        </div>
      </main>
    </div>
  );
}
