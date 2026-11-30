// The one place that decides whether a URL, or a frame calling the bridge, is the Hive Mind site.
export function sameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

export function allowedSender(
  frame: { url: string; isMain: boolean } | null,
  origin: string,
): boolean {
  return frame !== null && frame.isMain && sameOrigin(frame.url, origin);
}

/** The one browser permission the window grants: the site's Copy buttons, from its main frame. */
export function permissionAllowed(
  permission: string,
  frame: { url: string; isMain: boolean } | null,
  origin: string,
): boolean {
  return (
    permission === "clipboard-sanitized-write" && allowedSender(frame, origin)
  );
}

export function checkSiteOrigin(raw: string): string {
  const u = new URL(raw); // throws on ""
  const local = u.protocol === "http:" && u.hostname === "localhost";
  if (u.protocol !== "https:" && !local) throw new Error("site must be https");
  return u.origin;
}

export const PLACEHOLDER_KEY = "sb_publishable_build_only";

/** A release must carry the real hosted site and key; throws a plain sentence otherwise. */
export function checkRelease(v: {
  site: string;
  supabaseUrl: string;
  key: string;
}): void {
  let site: URL;
  try {
    site = new URL(v.site);
  } catch {
    throw new Error("a release needs HIVE_SITE_URL to be a full https address");
  }
  const local = ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(
    site.hostname,
  );
  if (site.protocol !== "https:" || local)
    throw new Error(
      "a release needs HIVE_SITE_URL to be the hosted https site",
    );
  if (v.key === PLACEHOLDER_KEY)
    throw new Error("a release needs the real HIVE_PUBLISHABLE_KEY");
  let db: URL;
  try {
    db = new URL(v.supabaseUrl);
  } catch {
    throw new Error("a release needs HIVE_SUPABASE_URL to be a full address");
  }
  if (db.protocol !== "https:")
    throw new Error("a release needs HIVE_SUPABASE_URL to be https");
}
