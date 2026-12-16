# Gallery previews and search

Approved design direction, 16 December 2026. The interactive concept uses synthetic files. Its photographs, example covers and sample answers stay in the prototype. Production cards come from the actual file.

## Find and recognize a file

Start with a continuous Grid. Use a single toolbar, the existing narrow floating rail, Geist, glass and the current theme accent. Place the filename next to its extension, allow two lines, and show a legible access indicator, size and file date. Keep folders and sessions available on demand. A one-file folder should not consume a whole row unless the person chose grouping.

Focus makes one large preview the center of a shallow fan of neighboring files. A thumbnail strip, previous and next buttons, arrow keys, horizontal swipe and deliberate wheel steps all move the same selection. Respect reduced motion. List offers compact previews with the folder, file date, size and access. Remember the last layout on this device. Preserve the selection, filters and scroll position through preview and layout changes. Pressing Escape restores focus to the originating file. On a phone keep search visible and collect the extra filters in an accessible sheet.

One click or Enter opens the existing full viewer where available. An explicit file details control opens metadata, parent note, references, access and actions. Keep download, uploads, drag to folder, re-homing, deletion confirmations and existing deep links. Unsupported files still open useful details and Download.

## Search together

- Search All fields, File name or File contents. All fields includes name, indexed file words and readable file metadata such as folder and author. Show short, escaped excerpts for content matches, highlighting the words found.
- Select one or several extensions such as PDF and DOCX. Combine with date, folder, scope, category, owner, session or agent. Extensions are alternatives. Different filters intersect. Keep active choices visible and removable individually, with a clear-all action.
- Use the original file date when available, otherwise the upload date. Offer today, last seven days, last thirty days and an inclusive custom date range in local time. Sort by newest, oldest, filename or folder. Resolve ties with file ID.
- Search all matching files the member can read, including those beyond the first page. Show partial coverage honestly when a file has no searchable text. Support text-bearing documents. Untranscribed recordings, scans without a text layer and encrypted files remain findable by metadata.

## Real preview sources

Use image content, a PDF first page, an existing Office PDF copy, safe document text, tabular rows, a video poster or an audio waveform. Extract static titles or text from HTML without executing it on the browsing surface. Where supported, show Office document text or an archive listing without executing or unpacking its contents to disk. Use a distinctive format-specific fallback when the content is unavailable. Keep large originals out of initial page load. Opening a file uses the existing checked viewer, storage link expiry behavior and size limits. Never claim a generic illustration is a file preview.

## Access and indexing

Use versioned database migrations and existing file access rules. A file's extracted text, preview, search hits and excerpts must follow the same database visibility as its original, including after a sharing change, removal or deletion. Keep authoring of derived data restricted to permitted owners. Do not grant agents sharing, deletion or approval powers. Enforce limits on input size and extracted text. Clear stale derived data on replacement. Use no external search or document conversion service.

Provide bounded extraction for existing and new files, including text, Markdown, CSV, selectable PDF text, HTML and supported Office formats. Record missing, partial or unreadable content distinctly. Give the owner a way to populate missing text. Existing library indexing is a separate rollout step requiring authenticated owner access. The mockup reads only local examples. No production data migration or file processing is part of design review.

## Performance and verification

- First paint loads one bounded page of metadata through the existing loader, at most 200 files. Use batch signing and lazy, concurrency-limited cover work near the viewport. Only the active full viewer loads its original on demand.
- Changing the layout, opening filter controls, or moving among loaded files requires zero new metadata requests. Debounce search and combine the filters in one bounded query with stable pagination and indexed hive, date, extension, name and text lookups. Ignore superseded responses. Fetch additional pages on demand. Writes refresh affected state.
- Test the migration on disposable data across people and hives. Include withheld files, stale permissions, agent and sync claims, excerpt escaping, dates at local midnight, multiple extensions, matches after file 200, missing text and cursor ties. Test real browser interactions at desktop and phone widths, keyboard, reduced motion, unsupported files, preview errors and expired links. Run the project gates and Gallery browser suite.

## Execution DAG

The data and search contract, the preview components and the layout controls can be built independently against shared file shapes in isolated worktrees. Integrate the query results and derived content into Grid, Focus and List after these pieces agree. Run end-to-end and performance checks on the integrated app. Production release and owner-authorized indexing follow separate verification.
