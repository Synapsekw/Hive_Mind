// What the dev page's loadPage answers: every server filter over the fixture, newest first by
// the file's own date, 200 a page after the cursor, as the loader does against the database.
import {
  applyFilters,
  sortFiles,
  dateOf,
  DEFAULT_FILTERS,
  inVault,
} from "../../../gallery/filters";
import type {
  Cursor,
  GalleryFile,
  GalleryPage,
  GallerySession,
  ServerFilter,
} from "../../../gallery/types";

export function answerPage(
  all: GalleryFile[],
  sessions: GallerySession[],
  filter: ServerFilter,
  cursor: Cursor | null,
  now: number,
): GalleryPage {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const from = filter.from ? Date.parse(filter.from) : -Infinity;
  const to = filter.to ? Date.parse(filter.to) : Infinity;
  const matching = applyFilters(
    all,
    {
      ...DEFAULT_FILTERS,
      q: filter.q ?? "",
      extensions: filter.extensions,
      scope: filter.scope ?? "all",
      searchIn: filter.searchIn,
      kinds: filter.kinds,
      session: filter.session,
      owner: filter.owner,
      agent: filter.agent,
    },
    byId,
    () => new Set(),
    now,
  ).filter((f) => {
    const t = Date.parse(dateOf(f));
    return (
      t >= from &&
      t < to &&
      (!filter.folder || f.folders.includes(filter.folder)) &&
      (!filter.vault || inVault(f, filter.vault))
    );
  });
  const sorted = sortFiles(matching, filter.sort);
  const start = cursor ? sorted.findIndex((f) => f.id === cursor.id) + 1 : 0;
  const files = sorted.slice(start, start + 200).map((f) => ({
    ...f,
    excerpt:
      filter.q &&
      filter.searchIn !== "name" &&
      f.excerpt?.toLowerCase().includes(filter.q.toLowerCase())
        ? f.excerpt
        : null,
  }));
  const last = files.at(-1);
  return {
    files,
    sessions: [],
    next:
      start + 200 < sorted.length && last
        ? { at: dateOf(last), id: last.id }
        : null,
  };
}
