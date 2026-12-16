# Gallery previews and search implementation plan

> For agentic workers, use Superpowers executing-plans with dispatching-parallel-agents in isolated worktrees per AGENTS.md.

**Goal** – Find a file anywhere in the authorized library, recognize it by its contents and open it in one step.

**Architecture** – Postgres handles all permissions, indexed filtering and keyset pagination. Browser components share the same bounded results across three views. An owner can populate file text through checked, bounded extraction and a database write.

**Tech stack** – Supabase SQL and Storage, Next.js, TypeScript, Geist and shared theme tokens, PGlite, Vitest, Playwright.

## Global constraints

Follow the [approved design](../specs/2026-12-16-gallery-previews-and-search-design.md). Use at most 200 files initially, one batch of signed preview links, and limited lazy reads. Changing views is client state with zero metadata requests. Debounce the combined server filter by 250 ms. Never fetch the entire library to search it. Update only affected state on writes. No hosted mutations during development.

## Task 1. Query and access

Interfaces — consumes the existing page filters, produces `GalleryPage` with optional `file.excerpt`, `file.textStatus` and `file.sampleUrl`. Owns server loader, actions, validation, the types file and an additive migration.

- [x] Write a red PGlite sharing test and run `node --test tests/sharing-rules.test.mjs`. A held file and one from another hive must be absent from results. A shared file must disappear after access is withdrawn.
- [x] Mint a migration with `scripts/new-migration.sh gallery_search`. Add an owner-written index, changed-file invalidation, full-text and metadata indexes, a caller-scoped search function with a stable tie-break and a status for unavailable text. Validate filters and cursors. Preserve ordinary unfiltered reads.
- [x] Add tests in `web/src/app/gallery` for page two, sort ties, date boundaries and stale or invalid inputs. Run `pnpm --dir web exec vitest run src/app/gallery` and commit the query slice.

```ts
type SearchFields = {
  q?: string;
  searchIn?: "all" | "name" | "content";
  extensions?: string[];
  sort?: "latest" | "oldest" | "name" | "folder";
};
type IndexedText = {
  text: string;
  status: "ready" | "partial" | "unavailable";
};
```

## Task 2. Covers and extraction

Interfaces — consumes `GalleryFile` with optional sample URL and existing thumbnail, produces `FileCover` and a shared text extractor.

- [x] Write and run failing tests in `web/src/gallery/preview` for bounded extraction, unavailable bytes, escaping HTML, archive limits and graceful fallbacks.
- [x] Build `FileCover.tsx` for genuine document, media, table and source previews. Reuse PDF and image code. Limit concurrent reads, cancel when invisible and avoid executing page markup. Extract text from local or checked remote bytes.
- [x] Verify `pnpm --dir web exec vitest run src/gallery/preview` and commit.

```ts
type FileCoverProps = { file: GalleryFile; large?: boolean };
type Extract = (
  file: GalleryFile,
  source: Blob,
  signal?: AbortSignal,
) => Promise<IndexedText>;
```

## Task 3. Layout and motion

Interfaces — consumes `GalleryFile[]` and `Preview` from FileCard. Produces `GalleryBrowser.tsx` with view, files, selection and actions.

- [x] Write red browser or component tests for navigation, selection, keyboard and reduced motion. Verify the failing assertions.
- [x] Implement the responsive Grid, List and Focus, including a small moving window of covers around the current index, thumbnail strip and swipe and wheel navigation. Reuse the shared drag type. Keep the details action separate from opening.
- [x] Run targeted tests at desktop and phone widths and commit.

```ts
type BrowserProps = {
  view: "grid" | "list" | "focus";
  files: GalleryFile[];
  selected: string | null;
  now: number;
  query: string;
  onSelect(id: string): void;
  onOpen(id: string): void;
  onDetails(id: string): void;
};
```

## Task 4. Search controls and state

Interfaces — consumes `SearchFields` and the existing Gallery actions, produces shared query controls, URL state and local preferences.

- [x] Add red filter, URL and browser tests. For example `expect(fromQuery(new URLSearchParams("view=focus")).view).toBe("focus")` using the repository parser.
- [x] Update `Gallery.tsx`, `filters.ts`, `useGalleryUrl.ts`, toolbar and development fixtures. Make view changes preserve the current file and search. Combine all criteria and ignore superseded results.
- [x] Verify filters and commit. Confirm zero layout queries.

## Task 5. Integration and verification

Interfaces — consumes tasks 1–4, produces the integrated experience.

- [x] Wire `FileCover` and `GalleryBrowser` to the existing preview, upload, session and details flows. Add owner-driven indexing with progress and stop, and adapt the fixture for the same filter contract. Test the approved flows with actual sample files.
- [x] Run `pnpm --dir web exec playwright test --project=chromium '/e2e/(gallery[^/]*|library-layout)\.spec\.ts$'`, test timing and phone layouts, review inherited access and cover bounds. Resolve regressions and rerun. Check the production build.
- [x] Record a manual walkthrough and the remaining hosted rollout steps. Stage only relevant paths, run the four project gates through `scripts/finish-task.sh` and clean up the task worktrees.

## Execution DAG

Batch one consists of tasks 1, 2, 3 and 4 in distinct worktrees. They share the contracts above, with no shared writes. Batch two integrates these once all four have passed their local checks. The critical path is the longest of query and privacy, extraction, layout, or controls followed by integration, full tests and the release helper.
