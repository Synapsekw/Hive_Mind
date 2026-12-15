// The `map_graph` payload (see docs/superpowers/plans/2026-11-22-web-map.md, "The payload
// contract") and the drawing model the map is built from.

import type { Kind } from "../topics/types";

export type MapPayload = {
  members: { id: string; display_name: string; is_me: boolean }[];
  agents: {
    id: string;
    member_id: string;
    provider: string;
    trust_tier: "vendor" | "self_hosted";
    last_used_at: string | null;
    name: string | null; // only the caller's own agents
  }[];
  nodes: MapNode[];
  links: { from: string; to: string; tier: number; score: number }[];
  /** The hive's topics. Absent from an older database: the map then has no topic groupings. */
  topics?: { id: string; name: string; kind: Kind }[];
  truncated: boolean;
};

export type MapNode = {
  id: string;
  kind: "note" | "file";
  topic: string;
  member_id: string;
  updated_at: string;
  /** When it was written. Absent from an older database: the map then uses `updated_at`. */
  created_at?: string | null;
  locked: boolean;
  // null on a locked node:
  title: string | null;
  path: string | null;
  workspace_id: string | null;
  by_agent: boolean | null;
  // only on the caller's own notes:
  agent_id: string | null;
  // only on a readable file:
  note_id: string | null;
  /** Topic ids, strongest first, at most five; [] for a file or a locked note. Absent from an older database. */
  topics?: string[];
};

export type View = "rings" | "timeline" | "orbit";
export type NodeKind = "root" | "hub" | "note" | "file" | "agent";

export type ModelNode = {
  i: number; // index in MapModel.nodes; root is 0
  id: string | null; // database id; null for root and hubs
  kind: NodeKind;
  topic: number; // index into MapModel.topics; -1 for root and agents
  member: string | null;
  mine: boolean;
  locked: boolean;
  title: string; // "Private note" / "Private file" when locked
  path: string | null;
  updatedAt: number; // epoch ms; 0 for root and hubs
  createdAt: number; // epoch ms; `updatedAt` when the payload has no usable created date
  byAgent: boolean;
  /** The note's or file's own folder, as the payload names it, whatever the grouping. Absent on root, hubs and agents. */
  folder?: string;
  /** A readable note's topics, strongest first. Absent when it has none. */
  held?: { name: string; kind: Kind }[];
  nb: number[]; // neighbours
};

export type MapModel = {
  topics: { name: string; hue: number; count: number }[]; // hue 0..7
  members: { id: string; name: string; isMe: boolean }[];
  nodes: ModelNode[];
  edges: [number, number][]; // structural edges and real links
  truncated: boolean;
};

export type Filter = {
  /** Group indices; empty means all. Any within a list, all across lists and the search. */
  topics: number[];
  /** Node kinds; empty means all. */
  kinds: NodeKind[];
  /** Member ids; empty means all. */
  members: string[];
  q: string;
  sel: number | null;
  /**
   * Does the search also match an item's group name? Default true. False where a group name is
   * not a word the user filed by (in Rings, a cluster named after a note, or a month).
   */
  groupNames?: boolean;
};

export type Activity = {
  today: number;
  perMember: { id: string; name: string; count: number }[]; // most first
  days: { day: number; member: string; count: number }[]; // agent writes, last 14 days
};

/** Agent-written notes and files per Timeline column and member, by created date. */
export type AgentColumn = { column: number; member: string; count: number };

/**
 * The `map_writes` answer: write history of the notes the caller can read, from `note_versions`.
 * A note the caller cannot read is in none of the three parts.
 */
export type MapWrites = {
  /** Writes per note id in the last 24 hours. A note with none is absent. */
  counts: Record<string, number>;
  /** The newest writes, newest first, at most 50. `agent_id` only on the caller's own notes. */
  recent: {
    note_id: string;
    at: string;
    member_id: string;
    by_agent: boolean;
    agent_id: string | null;
  }[];
  /** Writes per note per UTC day (`YYYY-MM-DD`) over the last 28 days. */
  days: { note_id: string; day: string; count: number }[];
};

export const EMPTY_WRITES: MapWrites = { counts: {}, recent: [], days: [] };
