// Shared by the isolated preview preload and the main process.
export function isSyncPage(origin, href) {
  if (!URL.canParse(href)) return false;
  const url = new URL(href);
  return (
    url.origin === origin &&
    url.protocol === "https:" &&
    url.pathname === "/settings" &&
    url.searchParams.getAll("tab").length === 1 &&
    url.searchParams.get("tab") === "sync"
  );
}
