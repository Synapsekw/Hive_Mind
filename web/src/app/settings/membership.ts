"use server";
import { createServerSupabase } from "../../lib/supabase/server";
import { ownHive } from "../own-hive";
import { isUuid } from "../vault/validate";
export async function changeMember(
  hive: string,
  member: string,
  operation: string,
  withdraw: boolean,
) {
  if (
    !isUuid(hive) ||
    !isUuid(member) ||
    !["remove", "leave", "transfer"].includes(operation) ||
    typeof withdraw !== "boolean"
  )
    return false;
  try {
    const db = await createServerSupabase();
    const here = await ownHive(db);
    if (!here || here === "error" || here.id !== hive || here.deleteAfter)
      return false;
    const { error } = await db.rpc("manage_membership", {
      p_hive: hive,
      p_member: member,
      p_operation: operation,
      p_withdraw: withdraw,
    });
    return !error;
  } catch {
    return false;
  }
}
export async function firstNote(
  hive: string,
  workspace: string,
  id: string,
  body: string,
) {
  if (
    !isUuid(hive) ||
    !isUuid(workspace) ||
    !isUuid(id) ||
    typeof body !== "string" ||
    body.length > 4000 ||
    !body.trim()
  )
    return false;
  try {
    const db = await createServerSupabase();
    const here = await ownHive(db);
    if (!here || here === "error" || here.id !== hive || here.deleteAfter)
      return false;
    const path = "First notes/" + id + ".md";
    const { error } = await db.from("notes").insert({
      id,
      member_id: here.memberId,
      hive_id: hive,
      workspace_id: workspace,
      path,
      body,
      title: body.trim().split("\n")[0]!.slice(0, 90),
      visibility: "private",
    });
    if (!error) return true;
    if (error.code !== "23505") return false;
    // A dropped reply can be retried with the same id. Never replace the existing note.
    const { data } = await db
      .from("notes")
      .select("id,body,visibility")
      .eq("id", id)
      .eq("member_id", here.memberId)
      .eq("workspace_id", workspace)
      .maybeSingle();
    return data?.body === body && data?.visibility === "private";
  } catch {
    return false;
  }
}
