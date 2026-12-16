import { ownHive } from "./own-hive";
import { isUuid } from "./vault/validate";
import type { SupabaseClient } from "@supabase/supabase-js";
type Table =
  | "notes"
  | "workspaces"
  | "invitations"
  | "agents"
  | "sync_keys"
  | "entities"
  | "links"
  | "hives";
// Only a context check. Each read and the operation itself run under the user's RLS.
export async function targetHere(
  db: SupabaseClient,
  table: Table,
  id: unknown,
) {
  if (!isUuid(id)) return false;
  const hive = await ownHive(db);
  if (!hive || hive === "error" || hive.deleteAfter) return false;
  if (table === "hives") return hive.id === id;
  const own = table === "agents" || table === "sync_keys";
  const { data, error } = await db
    .from(table)
    .select("id")
    .eq("id", id)
    .eq(own ? "member_id" : "hive_id", own ? hive.memberId : hive.id)
    .maybeSingle();
  return !error && data?.id === id;
}
export async function inCurrentHive<T>(
  db: SupabaseClient,
  table: Table,
  id: unknown,
  run: () => Promise<T>,
): Promise<T> {
  if (!(await targetHere(db, table, id))) throw new Error("Change of hive");
  return run();
}
