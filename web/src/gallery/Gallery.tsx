"use client";
// One collection and one set of filters across all layouts. A completed metadata
// page can answer local refinements. Indexed text always goes through the database.
import { GalleryBrowser } from "./GalleryBrowser";
import { useIndexing } from "./useIndexing";
import { extension } from "./kind";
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
import { AddToFolder } from "./AddToFolder";
import { DRAG_TYPE, FileCard } from "./FileCard";
import { Facts, FilePanel } from "./FilePanel";
import { FilterBar } from "./FilterBar";
import {
  applyFilters,
  sortFiles,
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
import { homeSharing, uploadTitle } from "./text";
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

const PAUSE = 250;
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

export function Gallery({
  data,
  now: initialNow,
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
  const [clock, setClock] = useState<number | null>(null);
  const now = clock ?? initialNow;
  useEffect(() => {
    // Preserve the fixture clock while advancing real sessions across local midnight.
    if (Math.abs(Date.now() - initialNow) > 86400000) {
      setClock(initialNow);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      const t = Date.now();
      setClock(t);
      timer = setTimeout(tick, new Date(t).setHours(24, 0, 0, 0) - t + 1);
    }
    tick();
    return () => clearTimeout(timer);
  }, [initialNow]);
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
  const [filters, setFilters] = useGalleryUrl();
  const [dragging, setDragging] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [revision, refresh] = useState(0);
  const positions = useRef<Partial<Record<View, number>>>({});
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
  // A complete vault result can answer metadata refinements without a round trip.
  const wideKey = JSON.stringify(
    toServerFilter({ ...DEFAULT_FILTERS, folder: filters.folder }, now),
  );
  const settled =
    asServer.vault !== null &&
    (!asServer.q || filters.searchIn === "name") &&
    serverResult?.key === wideKey &&
    !serverResult.next
      ? serverResult
      : null;
  const serverKey =
    !settled && needsServer(filters, next === null)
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
    setServerError(false);
    const timer = setTimeout(async () => {
      let page: Awaited<ReturnType<GalleryActions["loadPage"]>> = null;
      try {
        page = await actions.loadPage(JSON.parse(serverKey), null);
      } catch {
        page = null;
      }
      if (turn !== asked.current) return;
      setServerError(!page);
      if (!page) {
        setServerResult(null);
        return;
      }
      setServerResult({ key: serverKey, files: page.files, next: page.next });
      setSessions((m) => withSessions(m, page.sessions));
      setMemberships((m) => withFolders(m, page.files));
    }, PAUSE);
    return () => {
      clearTimeout(timer);
      ++asked.current;
    };
    // `actions` are the server's, fixed for the page: only the filter starts a new ask.
  }, [serverKey, revision]);

  const answer =
    serverKey !== null && serverResult?.key === serverKey ? serverResult : null;
  const waitingForClock = clock === null && filters.date !== "any";
  const pending =
    waitingForClock || (serverKey !== null && !answer && !serverError);
  const pool = settled?.files ?? answer?.files ?? files;
  const vaultFolder = vaultOf(filters.folder);
  const { shown, groups, inOrder, slides } = useMemo(() => {
    // A content hit may be outside the short excerpt. Trust the server's match
    // and exact ordering (including microsecond ties) on a filtered page.
    const local = answer ? { ...filters, q: "" } : filters;
    const matches = waitingForClock
      ? []
      : applyFilters(pool, local, sessions, folderFiles, now);
    const shown = answer ? matches : sortFiles(matches, filters.sort, folders);
    const groups =
      filters.view === "session" ? groupBySession(shown, sessions) : null;
    const inOrder = groups ? groups.flatMap((g) => g.files) : shown;
    return { shown, groups, inOrder, slides: inOrder.filter(viewable) };
  }, [
    pool,
    answer,
    filters,
    folders,
    sessions,
    folderFiles,
    now,
    viewable,
    waitingForClock,
  ]);
  const slide = viewing ? slides.findIndex((f) => f.id === viewing) : -1;
  const picked = inspecting
    ? (shown.find((f) => f.id === selected) ?? null)
    : null;

  // On small screens details sit above the files. Show a new selection
  // and focus the close button for keyboard navigation.
  function showDetails() {
    const close = details.current;
    if (!viewing && close && window.matchMedia("(width < 1100px)").matches) {
      close.focus({ preventScroll: true });
      close.scrollIntoView({ block: "start" });
    }
  }
  useEffect(showDetails, [picked?.id]);
  function inspect(id: string) {
    setSelected(id);
    setInspecting(true);
    if (picked?.id === id) showDetails();
  }
  function openOrInspect(id: string) {
    const f = shown.find((item) => item.id === id);
    if (f && viewable(f)) open(id);
    else inspect(id);
  }
  useEffect(() => {
    if (viewing || uploading || filters.view !== "focus" || !inOrder.length)
      return;
    function move(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        !(e.key === "ArrowLeft" || e.key === "ArrowRight")
      )
        return;
      if (
        e.target instanceof Element &&
        (e.target.closest(
          "input,select,textarea,[contenteditable],dialog,[role=dialog]",
        ) ||
          scroller.current?.contains(e.target))
      )
        return;
      e.preventDefault();
      const at = Math.max(
        0,
        inOrder.findIndex((f) => f.id === selected),
      );
      setSelected(
        inOrder[
          (at + (e.key === "ArrowLeft" ? -1 : 1) + inOrder.length) %
            inOrder.length
        ]!.id,
      );
    }
    window.addEventListener("keydown", move);
    return () => window.removeEventListener("keydown", move);
  }, [viewing, uploading, filters.view, inOrder, selected]);

  const coverage = useMemo(() => {
    const indexed = files.filter(
      (f) => f.textStatus === "ready" || f.textStatus === "partial",
    ).length;
    // Never describe the first loaded page as the entire library.
    if (next) return "Content matches use indexed text across the library";
    return `${indexed} of ${files.length} files indexed`;
  }, [files, next]);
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
  const agents = [
    ...new Set([...(data.agents ?? []), ...sessionList.map((x) => x.agent)]),
  ];
  const extensions = useMemo(
    () =>
      [
        ...new Set([
          ...(data.extensions ?? []),
          ...(filters.extensions ?? []),
          ...files.map((x) => extension(x.name)),
        ]),
      ]
        .filter((x) => /^[a-z0-9]{1,16}$/.test(x))
        .sort(),
    [data.extensions, files, filters.extensions],
  );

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
    const box = scroller.current;
    if (patch.view && patch.view !== filters.view) {
      if (box) positions.current[filters.view] = box.scrollTop;
      const view = patch.view;
      requestAnimationFrame(() => {
        if (!box) return;
        box.scrollTop = positions.current[view] ?? 0;
        const item = Array.from(
          box.querySelectorAll<HTMLElement>("[data-file]"),
        ).find((el) => el.dataset.file === selected);
        if (item && view !== "focus") item.scrollIntoView({ block: "nearest" });
      });
    } else {
      positions.current = {};
      if (box) box.scrollTop = 0;
      setInspecting(false);
    }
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
    if (
      serverKey &&
      (filters.sort === "folder" || filters.q.trim() || filters.folder)
    )
      refresh((x) => x + 1);
    patchFile(fileId, (f) => ({
      ...f,
      folders: on
        ? [...new Set([...f.folders, folderId])]
        : f.folders.filter((id) => id !== folderId),
    }));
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
    if (ok) {
      setFolders((list) => list.map((f) => (f.id === id ? { ...f, name } : f)));
      if (serverKey && (filters.q.trim() || filters.sort === "folder"))
        refresh((x) => x + 1);
    }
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
    else if (serverKey && (filters.q.trim() || filters.sort === "folder"))
      refresh((x) => x + 1);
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
    if (serverKey) refresh((x) => x + 1);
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

  const indexing = useIndexing(
    actions,
    (id, textStatus) => patchFile(id, (f) => ({ ...f, textStatus })),
    () => refresh((x) => x + 1),
  );
  function added(
    file: GalleryFile,
    batch: string,
    note: NoteRef | null,
    source: File,
  ) {
    indexing.uploaded(file, source);
    setFiles((list) => merge([file], list));
    // Shown under a server filter too, when it matches (applyFilters decides, as for any file).
    if (
      serverKey &&
      (filters.q.trim() || (filters.sort && filters.sort !== "latest"))
    )
      refresh((x) => x + 1);
    else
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
      localDates={clock !== null}
      now={now}
      onSelect={() => inspect(f.id)}
      onOpen={viewable(f) ? () => open(f.id) : undefined}
    />
  );

  const empty: ReactNode = shown.length
    ? null
    : pending
      ? "Searching…"
      : !files.length && !pool.length && !filters.q.trim()
        ? "No files yet. Files your agents save, and files you upload, appear here."
        : serverError
          ? null
          : "No files match these filters.";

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
            <FilterBar
              coverage={coverage}
              indexing={indexing.control}
              dragging={dragging}
              filters={filters}
              onChange={change}
              onUpload={() => setUploading([])}
              extensions={extensions}
              agents={agents}
              sessions={sessionList}
              members={data.members}
              folders={folders}
              count={shown.length}
              more={!!moreAfter}
              pending={pending}
            >
              <BrowseFiles
                more={!!next}
                results={
                  pending
                    ? "…"
                    : serverError
                      ? undefined
                      : `${shown.length}${moreAfter ? "+" : ""}`
                }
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
            </FilterBar>
            {indexing.status}
            <div
              ref={scroller}
              className={s.scroller}
              data-view={filters.view}
              aria-busy={pending}
            >
              {serverError && (
                <p role="alert" className={s.refused}>
                  Couldn&apos;t search the full library. Showing loaded matches.{" "}
                  <button
                    className={s.textButton}
                    onClick={() => refresh((x) => x + 1)}
                  >
                    Retry
                  </button>
                </p>
              )}
              {empty ? (
                <p role="status" className={s.empty}>
                  {empty}
                </p>
              ) : groups ? (
                <SessionStream groups={groups} now={now} card={card} />
              ) : (
                <GalleryBrowser
                  localDates={clock !== null}
                  view={filters.view === "session" ? "grid" : filters.view}
                  files={inOrder}
                  folders={folders}
                  selected={selected}
                  now={now}
                  query={filters.q}
                  onSelect={setSelected}
                  onOpen={openOrInspect}
                  onDetails={inspect}
                />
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
                setInspecting(false);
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
