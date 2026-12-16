// What the dev page's loadPage answers: every server filter over the fixture, newest first by
// the file's own date, 200 a page after the cursor, as the loader does against the database.
import {
  applyFilters,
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
      kinds: filter.kinds,
      session: filter.session,
      owner: filter.owner,
      agent: filter.agent,
    },
    byId,
    () => new Set(),
    now,
  )
    .filter((f) => {
      const t = Date.parse(dateOf(f));
      return (
        t >= from &&
        t < to &&
        (!filter.folder || f.folders.includes(filter.folder)) &&
        (!filter.vault || inVault(f, filter.vault))
      );
    })
    .sort(
      (a, b) => dateOf(b).localeCompare(dateOf(a)) || b.id.localeCompare(a.id),
    )
    .filter(
      (f) =>
        !cursor ||
        dateOf(f) < cursor.at ||
        (dateOf(f) === cursor.at && f.id < cursor.id),
    );
  const files = matching.slice(0, 200);
  const last = files[files.length - 1];
  return {
    files,
    sessions: [],
    next:
      matching.length > 200 && last ? { at: dateOf(last), id: last.id } : null,
  };
}
