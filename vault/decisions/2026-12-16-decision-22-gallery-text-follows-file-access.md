---
type: adr
date: 2026-12-16
status: accepted
tags: [decision, gallery]
related:
  - "[[2026-12-16-1537-gallery-previews-and-search]]"
---

# Searchable text follows the file and its current revision

## Context

A file can move to a different home note or be replaced while a browser is extracting its contents. Persisting the old audience would let search reveal words after access changed. Keying text only by file ID could bring back an excerpt from a previous version.

## Decision

Store a bounded text index per file. Read access is checked against the current file row by database policy for every query. Only a signed-in human owner can publish a derived value for the expected revision. An update that changes the underlying source clears the previous text and advances the revision. A home-note change retains the text and immediately changes its visibility. Delete cascades.

## Rationale

A browser can process its own uploads and signed file reads without giving any converter access to the hive. The database can search files beyond the first page without transferring every document to the browser. A row lock and revision check reject obsolete writes.

## Consequences

- Existing files need an owner-initiated indexing pass. A resumed run pages by file ID so completed rows leaving the pending set cannot skip the following page.
- Readers see the distinction between partial text, metadata only and pending extraction. Scans without text and recordings have no OCR or transcription.
- Apply the schema change before updating the web app. Recheck access on the hosted service with disposable files and dedicated members.

## Related

- [[2026-12-16-gallery-previews-and-search-design]]
- [[2026-12-16-decision-20-memory-activity-follows-note-access]]
