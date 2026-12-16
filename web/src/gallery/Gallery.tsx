"use client";
import { FindMemory } from "../shell/FindMemory";

// The gallery screen and its only state holder: the loaded files, sessions, folders and which
// files each folder holds, the filters (backed by the address), the selected file, the open
// viewer and an upload in progress. Children get values and callbacks.
//
// Scopes, chips, folders, the view switch and selecting a card are client state over the loaded
// files: no request. Only when more files exist than are loaded and a server-side filter is on
// (`needsServer`) is the server asked, once per change after a 250 ms pause; an answer to an
// earlier change, or one arriving after the server filter is gone, is dropped. A server answer
// pages like the unfiltered list: "Load more" asks for the same filter after its last file.
// A vault folder whose whole answer is in (asked without kinds or dates, no next page) answers
// its type chips, date chips, name search and sort here, with no further request.
//
// The first view is the grid by vault folder (outputs first) when the hive has vault files, the
// session view otherwise; files are shown and sorted by their own date, newest first. Every write
// goes through `actions`; the database decides what it may do, and the screen changes only when
// the server agrees.
import {
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Shell } from "../shell/Shell";
import { useSlidingPill } from "../shell/useSlidingPill";
import pillCss from "../shell/SlidingPill.module.css";
import { AddToFolder } from "./AddToFolder";
import { DRAG_TYPE, FileCard } from "./FileCard";
import { Facts, FilePanel } from "./FilePanel";
import { countChips, FilterBar } from "./FilterBar";
import {
  applyFilters,
  byVaultFolder,
  dateOf,
  DEFAULT_FILTERS,
  folderTree,
  groupBySession,
  needsServer,
  scopeCounts,
  toServerFilter,
  VAULT_PREFIX,
  vaultOf,
  viewable as canView,
} from "./filters";
import { SessionStream } from "./SessionStream";
import { BrowseFiles } from "./BrowseFiles";
import {
  filesLabel,
  filesText,
  homeSharing,
  sectionTitle,
  uploadTitle,
} from "./text";
import type {
  Cursor,
  Filters,
  GalleryActions,
  GalleryData,
  GalleryFile,
  GalleryFolder,
  GallerySession,
  NoteChoice,
  NoteRef,
  View,
} from "./types";
import { UploadDialog } from "./UploadDialog";
import { useGalleryUrl } from "./useGalleryUrl";
import { vaultTree } from "./vault-tree";
import { Viewer } from "./Viewer";
import s from "./gallery.module.css";
import library from "../vault/library.module.css";

const PAUSE = 250;
const VIEWS: { key: View; label: string }[] = [
  { key: "session", label: "By session" },
  { key: "grid", label: "Grid" },
];
const EMPTY = new Set<string>();

type Memberships = Map<string, Set<string>>;

/** Adds the folders each file says it is in. */
function withFolders(m: Memberships, files: GalleryFile[]): Memberships {
  const next = new Map(m);
  for (const f of files)
    for (const id of f.folders) {
      const set = new Set(next.get(id) ?? []);
      set.add(f.id);
      next.set(id, set);
    }
  return next;
}

function withSessions(
  m: Map<string, GallerySession>,
  list: GallerySession[],
): Map<string, GallerySession> {
  if (list.length === 0) return m;
  const next = new Map(m);
  for (const x of list) if (!next.has(x.id)) next.set(x.id, x);
  return next;
}

/** Appends the files not there yet. */
function merge(list: GalleryFile[], more: GalleryFile[]): GalleryFile[] {
  const have = new Set(list.map((f) => f.id));
  return [...list, ...more.filter((f) => !have.has(f.id))];
}

/** By the file's own date (a vault file's date on disk), newest first. */
const newestFirst = (a: GalleryFile, b: GalleryFile) =>
  dateOf(b).localeCompare(dateOf(a)) || b.id.localeCompare(a.id);

export function Gallery({
  data,
  now,
  actions,
  inbox,
  viewable = canView,
}: {
  data: GalleryData;
  now: number;
  actions: GalleryActions;
  /** How much waits in the inbox, for the rail. */
  inbox?: number;
  /** Which files open in the viewer (the dev page can open every file). */
  viewable?: (f: GalleryFile) => boolean;
}) {
  const [files, setFiles] = useState(data.files);
  const [sessions, setSessions] = useState(
    () => new Map(data.sessions.map((x) => [x.id, x])),
  );
  const [folders, setFolders] = useState<GalleryFolder[]>(data.folders);
  // Every membership the loader handed over (files not loaded yet included), and the loaded
  // files' own.
  const [memberships, setMemberships] = useState<Memberships>(() => {
    const m: Memberships = new Map();
    for (const { folder_id, file_id } of data.memberships ?? [])
      m.set(folder_id, (m.get(folder_id) ?? new Set()).add(file_id));
    return withFolders(m, data.files);
  });
  const vaultNodes = useMemo(
    () => vaultTree(data.vaultFolders ?? []),
    [data.vaultFolders],
  );
  // With vault files the gallery opens as the grid by folder, the deliverables first.
  const [filters, setFilters] = useGalleryUrl(
    vaultNodes.length > 0 ? "grid" : "session",
  );
  const [dragging, setDragging] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const chipCount = countChips(filters);
  const [next, setNext] = useState(data.next);
  const [selected, setSelected] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [serverResult, setServerResult] = useState<{
    key: string;
    files: GalleryFile[];
    next: Cursor | null;
  } | null>(null);
  const [serverError, setServerError] = useState(false);
  const [uploading, setUploading] = useState<File[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [moreError, setMoreError] = useState(false);

  const scroller = useRef<HTMLDivElement>(null);
  // The files as of now, for an upload that ends after renders it did not see.
  const filesNow = useRef(files);
  useEffect(() => {
    filesNow.current = files;
  });
  const focusCard = useRef<string | null>(null);
  const details = useRef<HTMLButtonElement>(null);
  const asked = useRef(0);
  const views = useRef<HTMLDivElement>(null);
  const pill = useSlidingPill(views, '[aria-pressed="true"]', filters.view);

  const folderFiles = useCallback(
    (id: string) => memberships.get(id) ?? EMPTY,
    [memberships],
  );
  const tree = useMemo(() => folderTree(folders), [folders]);
  const ordered = useMemo(
    () => tree.flatMap((t) => [t.folder, ...t.children]),
    [tree],
  );

  // The server is asked only when the loaded files cannot answer. A vault folder whose whole
  // answer is in (asked without kinds or dates, no next page) answers its kind, date and name
  // narrowing here, with no request.
  const asServer = toServerFilter(filters, now);
  const wideKey = JSON.stringify({
    ...asServer,
    kinds: [],
    from: null,
    to: null,
  });
  const settled =
    asServer.vault !== null &&
    serverResult?.key === wideKey &&
    serverResult.next === null
      ? serverResult
      : null;
  const serverKey =
    settled === null && needsServer(filters, next === null)
      ? JSON.stringify(asServer)
      : null;
  useEffect(() => {
    // Every change of the server filter, its clearing included, outdates what is on its way.
    const turn = ++asked.current;
    setMoreError(false);
    if (serverKey === null) {
      setServerError(false);
      return;
    }
    const timer = setTimeout(async () => {
      let page: Awaited<ReturnType<GalleryActions["loadPage"]>> = null;
      try {
        page = await actions.loadPage(JSON.parse(serverKey), null);
      } catch {
        page = null;
      }
      if (turn !== asked.current) return;
      setServerError(!page);
      if (!page) return;
      setServerResult({ key: serverKey, files: page.files, next: page.next });
      setSessions((m) => withSessions(m, page.sessions));
      setMemberships((m) => withFolders(m, page.files));
    }, PAUSE);
    return () => clearTimeout(timer);
    // `actions` are the server's, fixed for the page: only the filter starts a new ask.
  }, [serverKey]);

  // While the server's answer is on its way, the loaded files that match stand in for it.
  const pool = settled
    ? settled.files
    : serverKey !== null && serverResult?.key === serverKey
      ? serverResult.files
      : files;
  // Opening a file or moving through the viewer leaves the visible order intact.
  const vaultFolder = vaultOf(filters.folder);
  const { shown, groups, sections, inOrder, slides } = useMemo(() => {
    const shown = applyFilters(pool, filters, sessions, folderFiles, now);
    const groups =
      filters.view === "session" ? groupBySession(shown, sessions) : null;
    const sorted = groups ? null : [...shown].sort(newestFirst);
    // The grid by top vault folder, unless one vault folder is already chosen.
    const sections =
      sorted && vaultFolder === null && sorted.some((f) => f.vaultDir != null)
        ? byVaultFolder(sorted)
        : null;
    const inOrder = groups
      ? groups.flatMap((g) => g.files)
      : sections
        ? sections.flatMap((x) => x.files)
        : sorted!;
    return {
      shown,
      groups,
      sections,
      inOrder,
      slides: inOrder.filter(viewable),
    };
  }, [pool, filters, sessions, folderFiles, now, vaultFolder]);
  const slide = viewing ? slides.findIndex((f) => f.id === viewing) : -1;
  const picked = shown.find((f) => f.id === selected) ?? null;

  // On small screens details sit above the files. Show a new selection
  // without interrupting desktop double-click or Enter.
  function showDetails() {
    const close = details.current;
    if (!viewing && close && window.matchMedia("(width < 1100px)").matches) {
      close.focus({ preventScroll: true });
      close.scrollIntoView({ block: "start" });
    }
  }
  useEffect(showDetails, [selected]);

  const counts = useMemo(() => scopeCounts(files), [files]);
  const loadedIds = useMemo(() => new Set(files.map((f) => f.id)), [files]);
  const folderCounts = useMemo(
    () =>
      new Map(
        folders.map((f) => [
          f.id,
          [...folderFiles(f.id)].filter((id) => loadedIds.has(id)).length,
        ]),
      ),
    [folders, folderFiles, loadedIds],
  );
  const holdingOf = (fileId: string) =>
    new Set(
      folders.filter((f) => folderFiles(f.id).has(fileId)).map((f) => f.id),
    );
  const sessionList = [...sessions.values()].sort((a, b) =>
    b.started_at.localeCompare(a.started_at),
  );
  const agents = [...new Set(sessionList.map((x) => x.agent))];

  // Runs after every render, once the viewer is gone and the page is no longer inert.
  useEffect(() => {
    const want = focusCard.current;
    if (!want) return;
    focusCard.current = null;
    [...(scroller.current?.querySelectorAll<HTMLElement>("[data-file]") ?? [])]
      .find((el) => el.dataset.file === want)
      ?.focus();
  });

  function change(patch: Partial<Filters>) {
    setFilters({ ...filters, ...patch });
  }

  /** The same change to a file wherever it is held. */
  function patchFile(id: string, fn: (f: GalleryFile) => GalleryFile) {
    const apply = (list: GalleryFile[]) =>
      list.map((f) => (f.id === id ? fn(f) : f));
    setFiles(apply);
    setServerResult((r) => (r ? { ...r, files: apply(r.files) } : r));
  }

  function setMember(folderId: string, fileId: string, on: boolean) {
    setMemberships((m) => {
      const nextMap = new Map(m);
      const set = new Set(nextMap.get(folderId) ?? []);
      if (on) set.add(fileId);
      else set.delete(fileId);
      nextMap.set(folderId, set);
      return nextMap;
    });
  }

  async function toggleFolder(folderId: string, fileId: string, on: boolean) {
    let ok = false;
    try {
      ok = (
        on
          ? await actions.addToFolder(folderId, [fileId])
          : await actions.removeFromFolder(folderId, fileId)
      ).ok;
    } catch {
      ok = false;
    }
    if (ok) setMember(folderId, fileId, on);
    return ok;
  }

  async function createFolder(name: string, parentId: string | null) {
    let made: GalleryFolder | null = null;
    try {
      made = await actions.createFolder(name, parentId);
    } catch {
      made = null;
    }
    if (made) setFolders((list) => [...list, made]);
    return !!made;
  }

  async function renameFolder(id: string, name: string) {
    let ok = false;
    try {
      ok = (await actions.renameFolder(id, name)).ok;
    } catch {
      ok = false;
    }
    if (ok)
      setFolders((list) => list.map((f) => (f.id === id ? { ...f, name } : f)));
    return ok;
  }

  async function deleteFolder(id: string) {
    let ok = false;
    try {
      ok = (await actions.deleteFolder(id)).ok;
    } catch {
      ok = false;
    }
    if (!ok) return false;
    // Its sub-folders go with it; the files stay.
    const gone = new Set([
      id,
      ...folders.filter((f) => f.parent_id === id).map((f) => f.id),
    ]);
    setFolders((list) => list.filter((f) => !gone.has(f.id)));
    setMemberships((m) => new Map([...m].filter(([k]) => !gone.has(k))));
    if (filters.folder && gone.has(filters.folder)) change({ folder: null });
    return true;
  }

  async function deleteFile(id: string) {
    let ok = false;
    try {
      ok = (await actions.deleteFile(id)).ok;
    } catch {
      ok = false;
    }
    if (!ok) return false;
    const drop = (list: GalleryFile[]) => list.filter((f) => f.id !== id);
    setFiles(drop);
    setServerResult((r) => (r ? { ...r, files: drop(r.files) } : r));
    setSelected((x) => (x === id ? null : x));
    setViewing((x) => (x === id ? null : x));
    return true;
  }

  async function setHome(file: GalleryFile, note: NoteChoice | null) {
    if (
      (file.note && !file.note.access) ||
      (note && !note.access) ||
      file.sharing === "unknown"
    )
      return false;
    try {
      const moved = await actions.setHome(
        file.id,
        note?.id ?? null,
        file.note?.access?.stamp ?? null,
        note?.access?.stamp ?? null,
      );
      if (moved.ok) {
        patchFile(file.id, (f) => ({
          ...f,
          note: moved.note,
          sharing: homeSharing(moved.note),
        }));
        return true;
      }
    } catch {
      // A lost response may have followed a successful move. Re-read before another change.
    }
    patchFile(file.id, (f) => ({ ...f, note: null, sharing: "unknown" }));
    return false;
  }

  function added(file: GalleryFile, batch: string, note: NoteRef | null) {
    setFiles((list) => merge([file], list));
    // Shown under a server filter too, when it matches (applyFilters decides, as for any file).
    setServerResult((r) => (r ? { ...r, files: merge([file], r.files) } : r));
    setMemberships((m) => withFolders(m, [file]));
    setSessions((m) =>
      m.has(batch)
        ? m
        : new Map(m).set(batch, {
            id: batch,
            title: uploadTitle(file.created_at),
            agent: "Browser upload",
            started_at: file.created_at,
            ended_at: null,
            note,
            mine: true,
          }),
    );
  }

  function ended(batch: string) {
    setSessions((m) => {
      const x = m.get(batch);
      if (!x) return m;
      const last = filesNow.current
        .filter((f) => f.session_id === batch)
        .reduce((t, f) => (f.created_at > t ? f.created_at : t), x.started_at);
      return new Map(m).set(batch, { ...x, ended_at: last });
    });
  }

  async function more() {
    if (!next || loading) return;
    setLoading(true);
    setMoreError(false);
    let page: Awaited<ReturnType<GalleryActions["loadPage"]>> = null;
    try {
      page = await actions.loadPage(toServerFilter(DEFAULT_FILTERS, now), next);
    } catch {
      page = null;
    }
    setLoading(false);
    if (!page) return setMoreError(true);
    const fresh = page.files;
    setFiles((list) => merge(list, fresh));
    setSessions((m) => withSessions(m, page.sessions));
    setMemberships((m) => withFolders(m, fresh));
    setNext(page.next);
  }

  /** The next page of the server's answer, for the same filter. */
  async function moreFiltered() {
    const key = serverKey;
    const after = serverResult?.key === key ? serverResult.next : null;
    if (key === null || !after || loading) return;
    const turn = asked.current;
    setLoading(true);
    setMoreError(false);
    let page: Awaited<ReturnType<GalleryActions["loadPage"]>> = null;
    try {
      page = await actions.loadPage(JSON.parse(key), after);
    } catch {
      page = null;
    }
    setLoading(false);
    // The filter changed or was cleared while this was on its way.
    if (turn !== asked.current) return;
    if (!page) return setMoreError(true);
    const fresh = page.files;
    const cursor = page.next;
    setServerResult((r) =>
      r && r.key === key
        ? { key, files: merge(r.files, fresh), next: cursor }
        : r,
    );
    setSessions((m) => withSessions(m, page.sessions));
    setMemberships((m) => withFolders(m, fresh));
  }

  function open(id: string) {
    setSelected(id);
    setViewing(id);
  }

  function closeViewer() {
    focusCard.current = viewing;
    setViewing(null);
  }

  const card = (f: GalleryFile) => (
    <FileCard
      key={f.id}
      file={f}
      selected={selected === f.id}
      now={now}
      onSelect={() => {
        if (selected === f.id) showDetails();
        setSelected(f.id);
      }}
      onOpen={viewable(f) ? () => open(f.id) : undefined}
    />
  );

  const clearChips = () =>
    change({
      kinds: [],
      date: "any",
      from: null,
      to: null,
      session: null,
      agent: null,
      owner: null,
    });
  const clearEverything = () =>
    setFilters({ ...DEFAULT_FILTERS, view: filters.view });

  let empty: ReactNode = null;
  if (files.length === 0 && pool.length === 0)
    empty =
      "No files yet. Files your agents save, and files you upload, appear here.";
  else if (shown.length === 0)
    empty = (
      <>
        {next
          ? "No matches in loaded files. Load more to keep looking."
          : "No files match these filters."}{" "}
        <button
          type="button"
          className={s.textButton}
          onClick={clearEverything}
        >
          Clear all
        </button>
      </>
    );

  // Where "Load more" continues: the unfiltered list, or the server's answer to this filter.
  const moreAfter = settled
    ? null
    : serverKey === null
      ? next
      : serverResult?.key === serverKey
        ? serverResult.next
        : null;

  const viewed = slide !== -1 ? slides[slide]! : null;
  const sessionOf = (f: GalleryFile) =>
    (f.session_id && sessions.get(f.session_id)) || null;
  const modal = viewed !== null || uploading !== null;

  return (
    <>
      <div data-workspace="" className={s.page} inert={modal || undefined}>
        <Shell current="gallery" inbox={inbox} />
        <main
          aria-label="Gallery"
          className={`${s.panel} rise`}
          data-panel={picked ? "" : undefined}
          style={{ "--rise-delay": "0.08s" } as CSSProperties}
          onDragStart={(e) => {
            if (e.dataTransfer.types.includes(DRAG_TYPE)) setDragging(true);
          }}
          onDragEnd={() => setDragging(false)}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) e.preventDefault();
          }}
          onDrop={(e) => {
            const dropped = [...e.dataTransfer.files];
            if (dropped.length === 0) return;
            e.preventDefault();
            setUploading(dropped);
          }}
        >
          <div className={s.center}>
            <div
              className={`${library.bar} ${s.toolbar}`}
              data-dragging={dragging || undefined}
            >
              <BrowseFiles
                dragging={dragging}
                counts={counts}
                scope={filters.scope}
                folder={filters.folder}
                tree={tree}
                folderCounts={folderCounts}
                onScope={(scope) => change({ scope, folder: null })}
                onFolder={(folder) => change({ folder })}
                onCreate={createFolder}
                onRename={renameFolder}
                onDelete={deleteFolder}
                onDropFile={(folderId, fileId) => {
                  if (!folderFiles(folderId).has(fileId))
                    void toggleFolder(folderId, fileId, true);
                }}
                vault={vaultNodes}
                vaultCapped={data.vaultCapped ?? false}
                vaultFolder={vaultFolder}
                onVaultFolder={(path) =>
                  change({ folder: `${VAULT_PREFIX}${path}` })
                }
              />
              <div
                ref={views}
                role="group"
                aria-label="View"
                className={`${library.tabs} ${s.views}`}
              >
                <span
                  aria-hidden="true"
                  className={pillCss.pill}
                  style={pill}
                />
                {VIEWS.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    className={library.tab}
                    aria-pressed={filters.view === v.key}
                    onClick={() => {
                      change({ view: v.key });
                      scroller.current?.scrollTo({ top: 0 });
                    }}
                  >
                    {v.label}
                  </button>
                ))}
              </div>
              <div className={`${library.filter} ${s.fileSearch}`}>
                <input
                  type="search"
                  aria-label="Filter by name"
                  placeholder="Filter by name"
                  value={filters.q}
                  maxLength={200}
                  onChange={(e) => change({ q: e.currentTarget.value })}
                />
              </div>
              <FindMemory q={filters.q} clear={() => change({ q: "" })} />
              <button
                type="button"
                className={s.filterToggle}
                aria-expanded={showFilters}
                onClick={() => setShowFilters(!showFilters)}
              >
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                >
                  <path d="M2 5h2m3 0h7M2 11h7m3 0h2" />
                  <circle cx="5.5" cy="5" r="1.5" />
                  <circle cx="10.5" cy="11" r="1.5" />
                </svg>
                Filters
                {chipCount > 0 && <span>{chipCount}</span>}
              </button>
              <button
                type="button"
                className={s.primary}
                onClick={() => setUploading([])}
              >
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M8 10V2m-3.5 3.5L8 2l3.5 3.5M2 10v2a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-2" />
                </svg>
                Upload
              </button>
            </div>
            {showFilters && (
              <FilterBar
                filters={filters}
                sessions={sessionList}
                agents={agents}
                members={data.members}
                onChange={change}
                onClearAll={clearChips}
              />
            )}
            <div ref={scroller} className={s.scroller}>
              {serverError && (
                <p role="alert" className={s.refused}>
                  Couldn&apos;t search the older files. These are the loaded
                  ones.
                </p>
              )}
              {empty ? (
                <p role="status" className={s.empty}>
                  {empty}
                </p>
              ) : groups ? (
                <SessionStream groups={groups} now={now} card={card} />
              ) : sections ? (
                <div className={s.stream}>
                  {sections.map((sec) => {
                    const title = sectionTitle(sec.folder);
                    return (
                      <section
                        key={sec.folder ?? "-"}
                        aria-label={title}
                        className={s.group}
                      >
                        <header className={s.groupHead}>
                          <h3 className={s.groupTitle}>{title}</h3>
                          <p className={s.groupMeta}>
                            {filesText(sec.files.length)}
                          </p>
                        </header>
                        <ul
                          role="list"
                          aria-label={filesLabel(title)}
                          className={s.grid}
                        >
                          {sec.files.map(card)}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              ) : (
                <ul role="list" aria-label="Files" className={s.grid}>
                  {inOrder.map(card)}
                </ul>
              )}
              {(moreAfter || moreError) && (
                <div className={s.foot}>
                  {moreError && (
                    <p role="alert" className={s.refused}>
                      Couldn&apos;t load more files.
                    </p>
                  )}
                  {moreAfter && (
                    <button
                      type="button"
                      className={s.secondary}
                      aria-busy={loading || undefined}
                      onClick={serverKey === null ? more : moreFiltered}
                    >
                      {loading ? "Loading…" : "Load more"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          {picked && (
            <FilePanel
              key={picked.id}
              closeRef={details}
              file={picked}
              session={sessionOf(picked)}
              folders={ordered}
              holding={holdingOf(picked.id)}
              now={now}
              actions={actions}
              onOpen={viewable(picked) ? () => open(picked.id) : undefined}
              onClose={() => {
                focusCard.current = picked.id;
                setSelected(null);
              }}
              onDelete={() => deleteFile(picked.id)}
              onToggleFolder={(folderId, on) =>
                toggleFolder(folderId, picked.id, on)
              }
              onSetHome={(note) => setHome(picked, note)}
            />
          )}
        </main>
      </div>
      {viewed && (
        <Viewer
          files={slides}
          index={slide}
          actions={actions}
          onMove={(to) => {
            const f = slides[to];
            if (f) open(f.id);
          }}
          onClose={closeViewer}
          aside={
            <Facts
              file={viewed}
              session={sessionOf(viewed)}
              folders={ordered}
              holding={holdingOf(viewed.id)}
              now={now}
            />
          }
          toolbar={
            <AddToFolder
              key={viewed.id}
              folders={ordered}
              holding={holdingOf(viewed.id)}
              onToggle={(folderId, on) => toggleFolder(folderId, viewed.id, on)}
            />
          }
        />
      )}
      {uploading && (
        <UploadDialog
          files={uploading}
          folders={ordered}
          actions={actions}
          onAdded={added}
          onEnded={ended}
          onClose={() => setUploading(null)}
        />
      )}
    </>
  );
}
