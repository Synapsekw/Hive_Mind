import type { Kind } from "../topics/types";
// Shapes shared by the vault screen. The database decides who can read what; these only carry
// what it returned (`effective`, `effective_with`, `rule_folder`, `access`) and the person's choice.
export type Visibility = "private" | "group" | "members";
export type Choice = { visibility: Visibility | null; shared_with: string[] }; // null = no own setting
export type VaultNote = {
  id: string;
  workspace_id: string;
  member_id: string;
  path: string;
  title: string;
  updated_at: string;
  by_agent: boolean;
  fromVault: boolean; // kept by a vault sync: its words and path are the vault's
  visibility: Visibility | null;
  shared_with: string[];
  quarantined: boolean;
  effective: Visibility;
  effective_with: string[];
  rule_folder: string | null;
  access: "own" | "shared" | "link";
  topics: string[]; // ids of the attached topics, strongest first
};
/** A topic of the hive, as the vault lists it. */
export type VaultTopic = { id: string; kind: Kind; name: string };
export type FolderRule = {
  path: string;
  visibility: Visibility | null;
  shared_with: string[];
};
/** An accepted link of the open note: the note on its other side, as the database described it. */
export type NoteLink = {
  id: string;
  note_id: string;
  title: string;
  owner: string;
  mine: boolean; // the caller owns that other note
};
export type Tab = { kind: "workspace"; id: string } | { kind: "shared" };
export type VaultData = {
  hive: { id: string; name: string };
  me: string; // the caller's member id
  members: { id: string; display_name: string }[]; // everyone in the hive, including me
  workspaces: { id: string; name: string }[];
  tab: Tab;
  folders: FolderRule[]; // folder records of the open workspace; empty on the shared tab
  notes: VaultNote[];
  truncated: boolean;
  topics: VaultTopic[]; // the hive's topics, by kind order then name
  open:
    | null
    | { note: VaultNote; body: string; cut: boolean; links: NoteLink[] }
    | { missing: true };
};
/** What opening one note answers: the note, or that it could not be read. */
export type OpenAnswer = { ok: true; open: VaultData["open"] } | { ok: false };
export type SharePreview = {
  follows: number;
  own_setting: number;
  under_nested_rule: number;
  held: number;
};
export type Result = { ok: true } | { ok: false };
export type TopicChange =
  { ok: true } | { ok: false; reason: "full" | "failed" };
export type DeletePlan = {
  id: string;
  path: string;
  title: string;
  token: string;
  versions: number;
  references: number;
  files: import("../inbox/review").ReviewFile[];
  links: { name: string; status: "accepted" | "proposed" }[];
};
export type ArchivedNote = {
  id: string;
  latest: number;
  title: string;
  expires: string;
};
export type HistoryEntry = {
  proposed: import("../inbox/review").Revision & { held: boolean };
  previous: import("../inbox/review").Revision | null;
  newer: number | null;
};
export type RecoveryActions = {
  deletePreview(id: string): Promise<DeletePlan | null>;
  recentlyDeleted(
    workspace: string,
    after: ArchivedNote | null,
  ): Promise<ArchivedNote[] | null>;
  history(
    id: string,
    archived: boolean,
    version: number | null,
  ): Promise<HistoryEntry | null>;
  restore(
    id: string,
    archived: boolean,
    version: number,
  ): Promise<string | null>;
};
export const NOTE_TITLE_LIMIT = 120;
export const NOTE_TEXT_LIMIT = 200_000;

export type VaultActions = RecoveryActions & {
  createNote(
    workspaceId: string,
    id: string,
    title: string,
    body: string,
  ): Promise<Result>;
  saveNote(noteId: string, choice: Choice): Promise<Result>;
  saveFolder(
    workspaceId: string,
    path: string,
    choice: Choice,
  ): Promise<Result>;
  reviewNote: import("../inbox/review").GetReview;
  release(noteId: string, token: string): Promise<Result>;
  /** A manual, owner-confirmed delete can retain text for 30 days. */
  deleteNote(noteId: string, token: string, keep: boolean): Promise<Result>;
  /** Ends an accepted link. The database decides whether the caller may. */
  unlink(linkId: string): Promise<Result>;
  /** Takes a topic off a note. The database decides whether the caller may. */
  detachTopic(noteId: string, topicId: string): Promise<Result>;
  /** Puts a topic on a note: at most five. The database decides whether the caller may. */
  addTopic(noteId: string, topicId: string): Promise<TopicChange>;
  preview(workspaceId: string, path: string): Promise<SharePreview | null>;
  /** One note for the preview, read under the session; the list is not read again. */
  openNote(noteId: string): Promise<OpenAnswer>;
};
