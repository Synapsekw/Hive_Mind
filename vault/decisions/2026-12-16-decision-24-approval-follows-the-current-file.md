---
type: adr
date: 2026-12-16
status: accepted
tags: [decision, documents, sharing]
related:
  - "[[2026-12-16-decision-22-gallery-text-follows-file-access]]"
  - "[[2026-12-16-2148-department-guide-approved-documents]]"
---

# The file owner approves one current extract at a time

## Context

A newly uploaded proposal may still be a draft. Two unrelated files can have the same name. A colleague or a connected assistant needs to tell which terms can be quoted today.

## Decision

The human file owner reviews the text and audience. Approval leaves sharing intact. The database stores a single approved snapshot per document. Only an explicit replacement by the same owner carries the document ID forward, increments its revision and issues a new approval ID. Reads recheck file access, holds, hive state and the connected agent. Changing the source, home note or reviewed text invalidates approval.

## Rationale

A separate approval ID pins a citation to the exact revision the reader saw. A stale citation cannot silently substitute new terms or combine passages from different revisions. The human can deliberately request the latest version.

## Consequences

- Existing files start unapproved. A file shared through its home note remains visible to those readers in the ordinary Library independently of approval.
- Approval applies to extracted text. Partial coverage is marked. Older indexes may only support part numbers. No OCR runs automatically.
- Withdrawal blocks future reads through the approved tools. It cannot recall text a reader has copied or invalidate already issued storage links before they expire.

## Related

- [[2026-12-16-department-documents]]
- [[2026-12-16-2111-department-memory-product-review]]
