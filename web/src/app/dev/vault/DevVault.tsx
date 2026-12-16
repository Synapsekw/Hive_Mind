"use client";

// The vault over the fixture with stand-in actions: each records its call on
// `window.__vaultCalls` (for the browser tests) and answers as the database would. A deleted
// note or an ended link leaves this page's sample data until the page is loaded again; a
// colleague's note that was read only through that link goes with it. With `fail`, every write
// is refused and the folder count is unavailable; with `slow`, deleting, unlinking and changing a note's topics take over
// a second.
// The import's stand-ins keep what was imported in memory, per workspace, with each note's two
// dates. Identical content remains unchanged. `failbatch` refuses a batch by its number ("2"), or every batch ("all");
// `taken` and `limit` refuse a new workspace with that reason; with `slow` a batch takes most
// of a second.
// Connecting wiki links answers from memory too: 90 notes, 40 a step, each step 7 links made, 2
// already there and 1 pointing at no note. `failconnect` refuses a step by its number ("2"), or
// every step ("all"); with `slow` a step takes as long as a batch.
// Attaching topics answers the same way over the same 90 notes: each step's notes are 3 in 5
// attached, 1 in 5 already attached and 1 in 5 with no topic (24, 8 and 8 of 40; 6, 2 and 2 of
// 10), 12 topics in the hive. `failattach` works as `failconnect`;
// `notopics` answers that the hive has none.
import { useMemo, useRef, useState } from "react";
import { fixturePreview, fixtureVault } from "../../../vault/fixture";
import type { AttachResult } from "../../../topics/types";
import type {
  BatchResult,
  ConnectResult,
  ImportActions,
  Outcome,
} from "../../../import/types";
import { MAX_TOPICS_PER_NOTE } from "../../../topics/types";
import type {
  OpenAnswer,
  TopicChange,
  VaultActions,
  VaultData,
} from "../../../vault/types";
import { Vault } from "../../../vault/Vault";

declare global {
  interface Window {
    __vaultCalls?: { name: string; args: unknown[] }[];
  }
}

/** How long `deleteNote` and `unlink` take with `slow`: long enough to press something meanwhile. */
const SLOW_WAIT = 1200;

/** How long an import batch takes with `slow`. */
const SLOW_BATCH = 900;

/** Connecting wiki links: every workspace answers as one of 90 notes, read 40 a step. */
const CONNECT_NOTES = 90;
const CONNECT_STEP = 40;

export type ImportFlags = {
  failbatch: string | null;
  failconnect: string | null;
  failattach: string | null;
  notopics: boolean;
  taken: boolean;
  limit: boolean;
};

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function record(name: string, args: unknown[]) {
  (window.__vaultCalls ??= []).push({ name, args });
}

export function DevVault({
  data: sample,
  noteId,
  now,
  fail,
  slow,
  failOpen = false,
  importFlags,
}: {
  data: VaultData;
  noteId?: string;
  now: number;
  fail: boolean;
  slow: boolean;
  /** Opening a note is refused, as when the read fails. */
  failOpen?: boolean;
  importFlags: ImportFlags;
}) {
  // Workspaces made by an import here, and what each workspace was sent, by path.
  const [madeWorkspaces, setMadeWorkspaces] = useState<
    readonly { id: string; name: string }[]
  >([]);
  const imported = useRef(new Map<string, string>());
  const batchNo = useRef(0);
  const connectNo = useRef(0);
  const attachNo = useRef(0);
  const [archived, setArchived] = useState<string[]>([]);
  const [deleted, setDeleted] = useState<readonly string[]>([]);
  const [unlinked, setUnlinked] = useState<readonly string[]>([]);
  // Each note's topics once changed here, by note id; a note not in it shows its sample's.
  const [changed, setChanged] = useState<Readonly<Record<string, string[]>>>(
    {},
  );
  // The note last opened through `openNote` on this sample, as the server would serve it on a
  // re-read of the address; a new sample (a load, a tab) brings its own.
  const [asked, setAsked] = useState<{
    sample: VaultData;
    open: VaultData["open"];
  } | null>(null);
  const [created, setCreated] = useState<
    Extract<VaultData["open"], { body: string }>[]
  >([]);
  const newNote = created.find((x) => x.note.id === noteId);
  const baseOpen =
    asked?.sample === sample ? asked.open : (newNote ?? sample.open);
  // A note as this page shows it now: a deleted note is missing, and so is a colleague's note
  // whose only link was ended.
  const view = (
    raw: VaultData["open"],
  ): { open: VaultData["open"]; closed: string | null } => {
    if (!raw || !("note" in raw)) return { open: raw, closed: null };
    const links = raw.links.filter((l) => !unlinked.includes(l.id));
    if (deleted.includes(raw.note.id))
      return { open: { missing: true }, closed: null };
    if (raw.note.access === "link" && links.length === 0)
      return { open: { missing: true }, closed: raw.note.id };
    return { open: { ...raw, links }, closed: null };
  };
  // The sample data without the notes deleted and the links ended here; asking for a deleted
  // note finds nothing, and neither does a colleague's note whose only link was ended.
  const data = useMemo<VaultData>(() => {
    if (
      created.length === 0 &&
      deleted.length === 0 &&
      unlinked.length === 0 &&
      madeWorkspaces.length === 0 &&
      Object.keys(changed).length === 0
    )
      return baseOpen === sample.open ? sample : { ...sample, open: baseOpen };
    const withTopics = <N extends { id: string; topics: string[] }>(n: N): N =>
      changed[n.id] ? { ...n, topics: changed[n.id]! } : n;
    const { open, closed } = view(baseOpen);
    return {
      ...sample,
      workspaces: [...sample.workspaces, ...madeWorkspaces],
      notes: [
        ...created
          .map((x) => x.note)
          .filter(
            (n) =>
              n.workspace_id ===
              (sample.tab.kind === "workspace" ? sample.tab.id : null),
          ),
        ...sample.notes,
      ]
        .filter((n) => !deleted.includes(n.id) && n.id !== closed)
        .map(withTopics),
      open,
    };
  }, [sample, baseOpen, deleted, unlinked, madeWorkspaces, changed, created]);
  /** A note's topics as this page shows them now. */
  const topicsNow = (noteId: string): string[] => {
    if (changed[noteId]) return changed[noteId]!;
    const open = baseOpen && "note" in baseOpen ? baseOpen.note : null;
    const found =
      sample.notes.find((n) => n.id === noteId) ??
      (open?.id === noteId ? open : null);
    return found ? found.topics : [];
  };
  const answer = async () =>
    fail ? { ok: false as const } : { ok: true as const };
  const actions: VaultActions = {
    createNote: async (workspace, id, title, body) => {
      record("createNote", [workspace, id]);
      if (slow) await wait(SLOW_WAIT);
      if (fail) return { ok: false };
      setCreated((rows) => [
        {
          note: {
            id,
            workspace_id: workspace,
            member_id: sample.me,
            path: "Notes/" + id + ".md",
            title,
            updated_at: new Date(now).toISOString(),
            by_agent: false,
            fromVault: false,
            visibility: "private",
            shared_with: [],
            quarantined: false,
            effective: "private",
            effective_with: [],
            rule_folder: null,
            access: "own",
            topics: [],
          },
          body,
          cut: false,
          links: [],
        },
        ...rows,
      ]);
      return { ok: true };
    },
    saveNote: (noteId, choice) => {
      record("saveNote", [noteId, choice]);
      return answer();
    },
    saveFolder: (workspaceId, path, choice) => {
      record("saveFolder", [workspaceId, path, choice]);
      return answer();
    },
    reviewNote: async (id) => {
      const note = sample.notes.find((n) => n.id === id);
      if (!note) return null;
      const opened =
        baseOpen && "note" in baseOpen && baseOpen.note.id === id
          ? baseOpen
          : null;
      return {
        id,
        hive: sample.hive.id,
        path: note.path,
        source: "Member default",
        visibility: "private",
        previous: null,
        proposed: {
          version: 1,
          title: note.title,
          body: opened?.body ?? "Draft",
          frontmatter: "{}",
        },
        token: "a".repeat(64),
        readers: [],
        files: [],
      };
    },
    release: (noteId, token) => {
      record("release", [noteId, token]);
      return answer();
    },
    deletePreview: async (id) => {
      const note = sample.notes.find((n) => n.id === id);
      return note
        ? {
            id,
            title: note.title,
            path: note.path,
            token: "c".repeat(64),
            versions: 2,
            references: 0,
            files: [{ name: "Plan.pdf", size: 54231 }],
            links: [{ name: "Ahmed", status: "accepted" }],
          }
        : null;
    },
    recentlyDeleted: async () =>
      archived.map((id) => ({
        id,
        title: sample.notes.find((n) => n.id === id)?.title ?? "Untitled",
        latest: 2,
        expires: "2027-01-01T12:00:00Z",
      })),
    history: async (id, _archived, version) => {
      const title = sample.notes.find((n) => n.id === id)?.title ?? "Untitled";
      const base = { title, body: "Before", version: 1, frontmatter: "{}" };
      return version === 1
        ? { previous: null, proposed: { ...base, held: false }, newer: 2 }
        : {
            previous: base,
            proposed: { ...base, body: "After", version: 2, held: false },
            newer: null,
          };
    },
    restore: async (id, archived, version) => {
      record("restore", [id, archived, version]);
      return fail ? null : "00000000-0000-4000-8000-000000000e00";
    },
    deleteNote: async (noteId, token, keep) => {
      record("deleteNote", [noteId, token, keep]);
      if (slow) await wait(SLOW_WAIT);
      if (!fail && keep) setArchived((ids) => [noteId, ...ids]);
      if (!fail) setDeleted((ids) => [...ids, noteId]);
      return answer();
    },
    unlink: async (linkId) => {
      record("unlink", [linkId]);
      if (slow) await wait(SLOW_WAIT);
      if (!fail) setUnlinked((ids) => [...ids, linkId]);
      return answer();
    },
    detachTopic: async (noteId, topicId) => {
      record("detachTopic", [noteId, topicId]);
      if (slow) await wait(SLOW_WAIT);
      // As the server: only a pair that is still attached is taken off.
      const carried = topicsNow(noteId);
      if (fail || !carried.includes(topicId)) return { ok: false };
      setChanged((c) => ({
        ...c,
        [noteId]: carried.filter((t) => t !== topicId),
      }));
      return { ok: true };
    },
    addTopic: async (noteId, topicId): Promise<TopicChange> => {
      record("addTopic", [noteId, topicId]);
      if (slow) await wait(SLOW_WAIT);
      if (fail) return { ok: false, reason: "failed" };
      // As the database: a note that is not the person's own is refused.
      const open = baseOpen && "note" in baseOpen ? baseOpen.note : null;
      const found =
        sample.notes.find((n) => n.id === noteId) ??
        (open?.id === noteId ? open : null);
      if (!found || found.member_id !== sample.me || found.access !== "own")
        return { ok: false, reason: "failed" };
      const carried = topicsNow(noteId);
      if (carried.includes(topicId)) return { ok: true };
      if (carried.length >= MAX_TOPICS_PER_NOTE)
        return { ok: false, reason: "full" };
      setChanged((c) => ({ ...c, [noteId]: [...carried, topicId] }));
      return { ok: true };
    },
    openNote: async (noteId): Promise<OpenAnswer> => {
      record("openNote", [noteId]);
      if (failOpen) return { ok: false };
      const raw =
        created.find((x) => x.note.id === noteId) ??
        fixtureVault(now, { note: noteId }).open;
      setAsked({ sample, open: raw });
      return { ok: true, open: view(raw).open };
    },
    preview: async (workspaceId, path) => {
      record("preview", [workspaceId, path]);
      return fail ? null : fixturePreview(data, path);
    },
  };
  const importer: ImportActions = {
    createWorkspace: async (name) => {
      record("createWorkspace", [name]);
      if (importFlags.taken) return { ok: false, reason: "taken" };
      if (importFlags.limit) return { ok: false, reason: "limit" };
      if (fail) return { ok: false, reason: "failed" };
      const id = `imported-${madeWorkspaces.length + 1}`;
      setMadeWorkspaces((list) => [...list, { id, name }]);
      return { ok: true, id };
    },
    reviewBatch: async (workspaceId, notes) => {
      record("reviewBatch", [workspaceId, notes.map((n) => n.path)]);
      return notes.map((n) => {
        const key = workspaceId + "\n" + n.path;
        const before = imported.current.get(key);
        const status =
          before === undefined
            ? "new"
            : before === JSON.stringify([n.title, n.body, n.frontmatter])
              ? "identical"
              : "conflict";
        const shared = n.path.startsWith("Team/");
        return {
          path: n.path,
          status,
          copy:
            status === "conflict"
              ? n.path.slice(0, -3) + " (private copy).md"
              : null,
          stamp: "a".repeat(32),
          access: {
            scope: shared ? "group" : "private",
            readers: [],
            stamp: "a".repeat(32),
            held: false,
            rule: shared ? "Team" : null,
          },
        };
      });
    },
    importBatch: async (workspaceId, notes): Promise<BatchResult> => {
      record("importBatch", [workspaceId, notes]);
      batchNo.current += 1;
      const no = batchNo.current;
      if (slow) await wait(SLOW_BATCH);
      if (
        importFlags.failbatch === "all" ||
        importFlags.failbatch === String(no)
      )
        return { ok: false };
      return {
        ok: true,
        outcomes: notes.map((n) => {
          let key = workspaceId + "\n" + n.path;
          if (n.choice === "copy")
            key = key.slice(0, -3) + " (private copy).md";
          const sent = JSON.stringify([n.title, n.body, n.frontmatter]);
          const before = imported.current.get(key);
          const outcome: Outcome =
            n.choice === "skip"
              ? "skipped"
              : before === undefined
                ? "created"
                : before === sent
                  ? "unchanged"
                  : "skipped";
          if (outcome === "created") imported.current.set(key, sent);
          return { path: n.path, outcome };
        }),
      };
    },
    connect: async (workspaceId, after): Promise<ConnectResult> => {
      record("connect", [workspaceId, after]);
      connectNo.current += 1;
      const no = connectNo.current;
      if (slow) await wait(SLOW_BATCH);
      if (
        importFlags.failconnect === "all" ||
        importFlags.failconnect === String(no)
      )
        return { ok: false };
      // The cursor is how many notes were read before this step.
      const from = after === null ? 0 : Number(after);
      if (!Number.isInteger(from) || from < 0) return { ok: false };
      const scanned = Math.max(0, Math.min(CONNECT_STEP, CONNECT_NOTES - from));
      const to = from + scanned;
      return {
        ok: true,
        next: scanned === CONNECT_STEP ? String(to) : null,
        total: CONNECT_NOTES,
        scanned,
        linked: scanned > 0 ? 7 : 0,
        already: scanned > 0 ? 2 : 0,
        missing: scanned > 0 ? 1 : 0,
        failed: 0,
      };
    },
    attach: async (workspaceId, after): Promise<AttachResult> => {
      record("attach", [workspaceId, after]);
      attachNo.current += 1;
      const no = attachNo.current;
      if (slow) await wait(SLOW_BATCH);
      if (
        importFlags.failattach === "all" ||
        importFlags.failattach === String(no)
      )
        return { ok: false };
      const empty = { attached: 0, already: 0, none: 0, failed: 0 };
      if (importFlags.notopics)
        return {
          ok: true,
          next: null,
          total: 0,
          scanned: 0,
          ...empty,
          topics: 0,
        };
      // The cursor is how many notes were read before this step.
      const from = after === null ? 0 : Number(after);
      if (!Number.isInteger(from) || from < 0) return { ok: false };
      const scanned = Math.max(0, Math.min(CONNECT_STEP, CONNECT_NOTES - from));
      return {
        ok: true,
        next: scanned === CONNECT_STEP ? String(from + scanned) : null,
        total: CONNECT_NOTES,
        scanned,
        attached: (scanned * 3) / 5,
        already: scanned / 5,
        none: scanned / 5,
        failed: 0,
        topics: 12,
      };
    },
  };
  return <Vault data={data} now={now} actions={actions} importer={importer} />;
}
