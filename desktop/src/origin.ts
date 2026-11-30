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
