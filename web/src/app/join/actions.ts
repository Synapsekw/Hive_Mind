"use server";

// The Join page’s writes, as server actions. All are public HTTP endpoints: they act as
// whoever the cookies (or, for Continue, the emailed link) say, never with a service key, and
// `join.ts` checks their arguments and lets the auth server and the database
// decide.
//
// Continue is the only place an emailed link is spent. It always ends on `/join` with no token
// in the address: the list on success (with a notice when the link replaced another person's
// session), the expired line otherwise. `redirect` works by throwing, so it stays outside the
// try.
//
// Joining makes the joined hive the one the screens show, by the same cookie the rail's
// switcher sets (`chosen-hive.ts`). That cookie grants nothing: it picks among the person's own
// memberships, and the id put in it is the one the database answered, never one from the browser.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerSupabase } from "../../lib/supabase/server";
import { hiveCookie } from "../chosen-hive";
import type { Joined } from "../../join/types";
import { acceptIn, continueIn } from "./join";

const production = () => process.env.NODE_ENV === "production";

export async function continueWithLink(formData: FormData): Promise<void> {
  let to = "/join?error=expired";
  try {
    const type = formData.get("type");
    const outcome = await continueIn(
      await createServerSupabase(),
      formData.get("token_hash"),
      type,
    );
    // "switched": the link signed in someone other than the person the browser held.
    if (outcome === "ok") to = "/join";
    if (outcome === "switched") to = "/join?switched=1";
  } catch (e) {
    console.error("join continue failed", e instanceof Error ? e.name : "");
  }
  redirect(to);
}

/** Joins one hive and takes everyone to the welcome panel on that hive’s map. */
export async function join(id: string): Promise<Joined> {
  try {
    const joined = await acceptIn(await createServerSupabase(), id);
    if (!joined.ok) return { ok: false };
    if (joined.hiveId) {
      try {
        const jar = await cookies();
        jar.set(hiveCookie(joined.hiveId, production()));
      } catch (e) {
        // The person has joined; only the choice of hive could not be remembered.
        console.error("join cookie failed", e instanceof Error ? e.name : "");
      }
    }
    return { ok: true, next: "/?welcome=1" };
  } catch (e) {
    console.error("join action failed", e instanceof Error ? e.name : "");
    return { ok: false };
  }
}
