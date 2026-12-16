"use server";
import { createServerSupabase } from "../lib/supabase/server";
import { ownHive } from "./own-hive";
import { isUuid } from "./vault/validate";
export type Hit = {
  id: string;
  kind: "note" | "file";
  title: string;
  location: string | null;
};
export async function searchMemory(
  hive: string,
  query: string,
  after: string | null,
): Promise<{ hits: Hit[]; next: string | null } | null> {
  if (
    !isUuid(hive) ||
    typeof query !== "string" ||
    !query.trim() ||
    query.length > 200 ||
    (after !== null && !isUuid(after))
  )
    return null;
  const db = await createServerSupabase();
  const current = await ownHive(db);
  if (!current || current === "error" || current.id !== hive) return null;
  const { data, error } = await db.rpc("find_memory", {
    p_hive: hive,
    p_query: query.trim(),
    p_after: after,
  });
  if (error || !Array.isArray(data)) return null;
  const hits: Hit[] = data.slice(0, 30);
  return { hits, next: data.length > 30 ? hits[29].id : null };
}
