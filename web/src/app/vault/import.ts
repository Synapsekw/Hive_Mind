// Validate bounded browser imports and resolve workspace membership. The database compares
// the reviewed path, content and audience and never overwrites existing notes.
import { checkedAudience, validStamp } from "../gallery/load-gallery";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BATCH_BYTES,
  BATCH_NOTES,
  MAX_NOTE_BYTES,
  dirOf,
  isNotePath,
  noteBytes,
  textBytes,
  type ImportNote,
} from "../../import/plan";
import { cleanDate } from "../../import/dates";
import type {
  BatchResult,
  Review,
  Outcome,
  WorkspaceMade,
} from "../../import/types";
import { isUuid } from "./validate";

export type Db = Pick<SupabaseClient, "from" | "auth">;
export type Res = {
  data: unknown;
  error: { code?: string; message: string } | null;
};

/** The longest title a note is stored with, in characters. */
export const MAX_TITLE_CHARS = 1000;
/** The most a note's fields may weigh as JSON text, in bytes. */
export const MAX_FRONTMATTER_BYTES = 100_000;
/** How deep a note's fields may nest. */
const MAX_DEPTH = 32;
/** A workspace's name, as the database trims and measures it. */
const SPACE = " \t\n\r\f\u000B";
const MAX_NAME_CHARS = 60;

const REFUSED: BatchResult = { ok: false };
const FAILED: WorkspaceMade = { ok: false, reason: "failed" };

/**
 * Logs a failure and says whether there was one. `quiet` is for the two reads whose request
 * names paths: what the API says about such a request may quote it, so only the code is kept.
 */
export function failed(what: string, res: Res, quiet = false): boolean {
  if (!res.error) return false;
  if (quiet) console.error(`${what} failed`, res.error.code);
  else console.error(`${what} failed`, res.error.code, res.error.message);
  return true;
}

export async function userId(db: Db): Promise<string | null> {
  const { data } = await db.auth.getUser();
  const id = data.user?.id;
  return isUuid(id) ? id : null;
}

export const rows = (res: Res): Record<string, unknown>[] =>
  Array.isArray(res.data)
    ? res.data.filter(
        (r): r is Record<string, unknown> =>
          typeof r === "object" && r !== null && !Array.isArray(r),
      )
    : [];

// ------------------------------------------------------------- the workspace

function trimName(name: string): string {
  let start = 0;
  let end = name.length;
  while (start < end && SPACE.includes(name[start]!)) start++;
  while (end > start && SPACE.includes(name[end - 1]!)) end--;
  return name.slice(start, end);
}

/** The name as the database will store it, or null when it is not 1 to 60 characters. */
export function cleanWorkspaceName(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 1000 || v.includes("\u0000"))
    return null;
  const name = trimName(v);
  // Counted as the database counts: in characters, not in UTF-16 units.
  const length = [...name].length;
  return length >= 1 && length <= MAX_NAME_CHARS ? name : null;
}

/** The database's refusals (20261124110155_workspace_cap.sql), told apart by their words. */
const SAYS_LIMIT = "you already have 20 workspaces";
const SAYS_NAME = [
  "a workspace needs a name",
  "that workspace name is too long",
];
const UNIQUE_VIOLATION = "23505";

/**
 * A new workspace of the person's in the hive the page was showing. The member it belongs to is
 * the person's own in that hive, read now; a person who is not in the hive has none.
 */
export async function createImportWorkspaceIn(
  db: Db,
  hiveId: unknown,
  rawName: unknown,
): Promise<WorkspaceMade> {
  if (!isUuid(hiveId)) return FAILED;
  const name = cleanWorkspaceName(rawName);
  if (name === null) return { ok: false, reason: "name" };
  const uid = await userId(db);
  if (!uid) return FAILED;

  const mine = (await db
    .from("members")
    .select("id")
    .eq("hive_id", hiveId.toLowerCase())
    .eq("user_id", uid)
    .limit(1)) as Res;
  if (failed("import member query", mine)) return FAILED;
  const memberId = rows(mine)[0]?.id;
  if (!isUuid(memberId)) return FAILED;

  const made = (await db
    .from("workspaces")
    .insert({ hive_id: hiveId.toLowerCase(), member_id: memberId, name })
    .select("id")) as Res;
  if (made.error) {
    failed("import workspace insert", made);
    const said = String(made.error.message ?? "");
    if (made.error.code === UNIQUE_VIOLATION)
      return { ok: false, reason: "taken" };
    if (said.includes(SAYS_LIMIT)) return { ok: false, reason: "limit" };
    if (SAYS_NAME.some((s) => said.includes(s)))
      return { ok: false, reason: "name" };
    return FAILED;
  }
  const id = rows(made)[0]?.id;
  if (!isUuid(id)) {
    console.error("import workspace answer has an unexpected shape");
    return FAILED;
  }
  return { ok: true, id };
}

// ----------------------------------------------------------------- the notes

/** A value JSON can hold and the database can store, no deeper than `MAX_DEPTH`. */
function isJson(v: unknown, depth: number): boolean {
  if (v === null || typeof v === "string" || typeof v === "boolean")
    return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (typeof v !== "object" || depth >= MAX_DEPTH) return false;
  if (Array.isArray(v)) return v.every((x) => isJson(x, depth + 1));
  return (
    isPlainObject(v) && Object.values(v).every((x) => isJson(x, depth + 1))
  );
}

/** An object written as `{…}`: not an array, a Date, a Map or anything with a class. */
function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

type Checked = {
  note: ImportNote;
  dir: string | null;
  /** False for a note that is well formed but too big to store: it fails by itself. */
  storable: boolean;
};

/**
 * The batch rebuilt from known keys only, or null when anything about it is malformed: then
 * nothing is read or written. A note's dates are data from a file: only a text of at most 40
 * characters that parses to a time from 1990 up to `now` is kept, as an ISO text made here.
 */
export function cleanBatch(
  raw: unknown,
  now: number = Date.now(),
): Checked[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > BATCH_NOTES)
    return null;
  const out: Checked[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const item of raw as unknown[]) {
    if (!isPlainObject(item)) return null;
    const { path, title, body, frontmatter, written_at, modified_at } = item;
    if (!isNotePath(path) || seen.has(path)) return null;
    seen.add(path);
    if (typeof title !== "string" || title.length < 1) return null;
    if (typeof body !== "string") return null;
    // Cheap before exact: a text is never more bytes than three times its length.
    if (body.length > MAX_NOTE_BYTES || textBytes(body) > MAX_NOTE_BYTES)
      return null;
    if (!isPlainObject(frontmatter) || !isJson(frontmatter, 0)) return null;
    // The two dates may be left out. One that is there and is not a text is malformed; a text
    // that is no usable date is dropped and the note is still imported.
    if (written_at !== undefined && typeof written_at !== "string") return null;
    if (modified_at !== undefined && typeof modified_at !== "string")
      return null;
    const written = cleanDate(written_at, now);
    let modified = cleanDate(modified_at, now);
    // Never a last change before the written date: both are ISO texts made here, in UTC, so
    // they compare as texts.
    if (written !== null && modified !== null && modified < written)
      modified = written;
    const note: ImportNote = { path, title, body, frontmatter };
    if (written !== null) note.written_at = written;
    if (modified !== null) note.modified_at = modified;
    total += noteBytes(note);
    if (total > BATCH_BYTES) return null;
    out.push({
      note,
      dir: dirOf(path),
      storable:
        title.length <= MAX_TITLE_CHARS &&
        textBytes(JSON.stringify(frontmatter)) <= MAX_FRONTMATTER_BYTES,
    });
  }
  return out;
}

/**
 * The workspace's hive and member when the workspace is the signed-in person's own, else null.
 * `wsId` is a uuid in lower case. The hive and the member come from the workspace's own row,
 * which row-level security answers only to its owner, and that member is then read as one of
 * the person's own. The import and the connecting of wiki links both start here.
 */
export async function ownWorkspace(
  db: Db,
  wsId: string,
  uid: string,
): Promise<{ hiveId: string; memberId: string } | null> {
  const ws = (await db
    .from("workspaces")
    .select("id, hive_id, member_id")
    .eq("id", wsId)
    .limit(1)) as Res;
  if (failed("import workspace query", ws)) return null;
  const space = rows(ws)[0];
  if (!space || !isUuid(space.hive_id) || !isUuid(space.member_id)) return null;
  if (typeof space.id !== "string" || space.id.toLowerCase() !== wsId)
    return null;
  const hiveId = space.hive_id;
  const memberId = space.member_id;
  const member = (await db
    .from("members")
    .select("id, hive_id")
    .eq("id", memberId)
    .eq("user_id", uid)
    .limit(1)) as Res;
  if (failed("import member query", member)) return null;
  const own = rows(member)[0];
  if (
    !own ||
    own.id !== memberId ||
    typeof own.hive_id !== "string" ||
    own.hive_id.toLowerCase() !== hiveId.toLowerCase()
  ) {
    console.error("import refused: the workspace is not the person's own");
    return null;
  }
  return { hiveId, memberId };
}

type ImportDb = Db & Pick<SupabaseClient, "rpc">;
async function checked(
  db: Db,
  workspace: unknown,
  raw: unknown,
  displayed?: string,
) {
  if (!isUuid(workspace)) return null;
  let batch: Checked[] | null;
  try {
    batch = cleanBatch(raw);
  } catch {
    return null;
  }
  if (!batch) return null;
  const uid = await userId(db);
  if (!uid) return null;
  const id = workspace.toLowerCase();
  const owner = await ownWorkspace(db, id, uid);
  return owner && (!displayed || owner.hiveId === displayed)
    ? { batch, id }
    : null;
}

/** Reviews use the very same database operation and parsing as the final write. */
export async function reviewBatchIn(
  db: ImportDb,
  workspace: unknown,
  raw: unknown,
  displayed?: string,
): Promise<Review[] | null> {
  const input = await checked(db, workspace, raw, displayed);
  if (!input) return null;
  const { data, error } = await db.rpc("vault_import", {
    p_workspace: input.id,
    p_rows: input.batch.map((c) => c.note),
    p_commit: false,
  });
  if (error || !Array.isArray(data) || data.length !== input.batch.length)
    return null;
  const out: Review[] = [];
  for (const [i, r] of data.entries()) {
    const access = checkedAudience(r?.access);
    if (
      !access ||
      !validStamp(r.stamp) ||
      r.path !== input.batch[i]!.note.path ||
      !["new", "conflict", "identical"].includes(r.status) ||
      (r.copy !== null && !isNotePath(r.copy))
    )
      return null;
    out.push({
      path: r.path,
      status: r.status,
      access,
      copy: r.copy,
      stamp: r.stamp,
    });
  }
  return out;
}

export async function importBatchIn(
  db: ImportDb,
  workspace: unknown,
  raw: unknown,
  displayed?: string,
): Promise<BatchResult> {
  const input = await checked(db, workspace, raw, displayed);
  if (!input || !Array.isArray(raw)) return REFUSED;
  const pending = [];
  for (const [i, c] of input.batch.entries()) {
    if (!c.storable) continue;
    const { choice = "private", stamp } = raw[i];
    if (
      !["private", "inherit", "copy", "skip"].includes(choice) ||
      ((stamp !== undefined || choice !== "private") && !validStamp(stamp))
    )
      return REFUSED;
    pending.push({ ...c.note, choice, ...(stamp ? { stamp } : {}) });
  }
  const answers = new Map<string, Outcome>();
  if (pending.length) {
    const result = await db.rpc("vault_import", {
      p_workspace: input.id,
      p_rows: pending,
      p_commit: true,
    });
    if (failed("import", result, true) || !Array.isArray(result.data))
      return REFUSED;
    for (const row of result.data)
      if (
        ["created", "unchanged", "changed", "skipped", "failed"].includes(
          row?.outcome,
        )
      )
        answers.set(row.path, row.outcome);
  }
  return {
    ok: true,
    outcomes: input.batch.map(({ note }) => ({
      path: note.path,
      outcome: answers.get(note.path) ?? "failed",
    })),
  };
}
