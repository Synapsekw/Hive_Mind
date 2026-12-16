"use server";
import { inCurrentHive } from "../current-target";

// The settings server actions. These are public HTTP endpoints: each one signs in as the person
// behind the session cookie (never a service key), checks its arguments before any query, and
// lets the database decide. No session, no Supabase configuration or an unexpected failure
// answers the action's "not ok". `createAgent` is the one place an agent's token passes through:
// it goes back to the caller and nowhere else, and the log line below carries only the name of
// what was thrown, never its message or the answer. `inviteMember` and `resendInvitation` have
// the invitation's email sent by the mail function, called from here with the person's own
// session; the browser never calls it.
import type { Approval, Inventory } from "../../settings/syncReview";
import { isUuid } from "../vault/validate";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerSupabase } from "../../lib/supabase/server";
import type {
  Created,
  Invited,
  NewAgent,
  Result,
  Sent,
  WorkspaceDeleted,
} from "../../settings/types";
import type { Proposal, ScanResult, TopicsSaved } from "../../topics/types";
import { deleteTopicIn, saveTopicsIn, scanTopicsIn } from "./topics";
import {
  createIn,
  createSyncKeyIn,
  deleteWorkspaceIn,
  inviteIn,
  resendIn,
  revokeIn,
  revokeInvitationIn,
  revokeSyncKeyIn,
} from "./write";

async function withSession<T>(
  run: (db: SupabaseClient) => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await run(await createServerSupabase());
  } catch (e) {
    console.error("settings action failed", e instanceof Error ? e.name : "");
    return fallback;
  }
}

export async function createAgent(input: NewAgent): Promise<Created> {
  return withSession<Created>(
    (db) =>
      inCurrentHive(db, "workspaces", input?.workspaceId, () =>
        createIn(db, input),
      ),
    { ok: false },
  );
}

export async function revokeAgent(id: string): Promise<Result> {
  return withSession<Result>(
    (db) => inCurrentHive(db, "agents", id, () => revokeIn(db, id)),
    { ok: false },
  );
}

/** A sync key passes through here once, like a token: answered to the caller, never logged. */
export async function syncInventory(
  workspaceId: string,
  after: string | null,
): Promise<Inventory | null> {
  if (
    !isUuid(workspaceId) ||
    !(after === null || (typeof after === "string" && after.length <= 8000))
  )
    return null;
  return withSession<Inventory | null>(async (db) => {
    const { data, error } = await db.rpc("sync_inventory", {
      p_workspace: workspaceId,
      p_after: after,
    });
    return !error &&
      data?.workspaceId === workspaceId &&
      Array.isArray(data.items)
      ? data
      : null;
  }, null);
}

export async function createSyncKey(
  workspaceId: string,
  expected: string | null = null,
  adopt: Approval[] = [],
): Promise<Created> {
  return withSession<Created>(
    (db) =>
      inCurrentHive(db, "workspaces", workspaceId, () =>
        createSyncKeyIn(db, workspaceId, expected, adopt),
      ),
    {
      ok: false,
    },
  );
}

export async function revokeSyncKey(keyId: string): Promise<Result> {
  return withSession<Result>(
    (db) =>
      inCurrentHive(db, "sync_keys", keyId, () => revokeSyncKeyIn(db, keyId)),
    {
      ok: false,
    },
  );
}

/**
 * `hiveId` is the hive the settings page was showing; the page binds it, so the browser sends it
 * back sealed. An invitation goes to that hive or nowhere.
 */
export async function inviteMember(
  hiveId: string,
  email: string,
  name: string,
): Promise<Invited> {
  return withSession<Invited>(
    (db) => inviteIn(db, email, name, fetch, hiveId),
    { ok: false, reason: "failed" },
  );
}

export async function resendInvitation(id: string): Promise<Sent> {
  return withSession<Sent>(
    (db) => inCurrentHive(db, "invitations", id, () => resendIn(db, id, fetch)),
    {
      ok: false,
      reason: "failed",
    },
  );
}

export async function revokeInvitation(id: string): Promise<Result> {
  return withSession<Result>(
    (db) =>
      inCurrentHive(db, "invitations", id, () => revokeInvitationIn(db, id)),
    { ok: false },
  );
}

export async function deleteWorkspace(id: string): Promise<WorkspaceDeleted> {
  return withSession<WorkspaceDeleted>(
    (db) =>
      inCurrentHive(db, "workspaces", id, () => deleteWorkspaceIn(db, id)),
    {
      ok: false,
      reason: "failed",
    },
  );
}

export async function scanTopics(
  workspaceId: string,
  after: string | null,
): Promise<ScanResult> {
  return withSession<ScanResult>((db) => scanTopicsIn(db, workspaceId, after), {
    ok: false,
  });
}

/** `hiveId` is the hive the settings page was showing; the page binds it. */
export async function saveTopics(
  hiveId: string,
  picks: Proposal[],
): Promise<TopicsSaved> {
  return withSession<TopicsSaved>((db) => saveTopicsIn(db, hiveId, picks), {
    ok: false,
  });
}

export async function deleteTopic(id: string): Promise<Result> {
  return withSession<Result>(
    (db) => inCurrentHive(db, "entities", id, () => deleteTopicIn(db, id)),
    { ok: false },
  );
}
