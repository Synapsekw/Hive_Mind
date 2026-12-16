---
type: adr
date: 2026-12-16
status: accepted
tags: [decision, access, map]
related:
  - "[[2026-12-16-1359-memory-activity-and-readiness]]"
  - "[[2026-12-15-decision-18-a-single-map-and-reading-wheel]]"
---

# Memory activity follows current note access

## Context

A recent request cannot establish whether an agent is writing. A note that both people could read when an event happened may be private by the time the wheel is drawn.

## Decision

Record an explicit note open or a committed version in a server-only table keyed by actor. A newer signal replaces the previous one. Report a target only while both the actor and viewer can read it. The rendering code must also find that exact visible id on the current wheel. Show presence alone when a target is unavailable. Keep simulated signals on the development route.

## Consequences

The wheel gives a short view of current work. It is unsuitable for counting operations. A visible client polls on a four-second interval. The database limits replies to 24 actors and suppresses actions older than 12 seconds and presence older than 45 seconds. The wheel shows up to four at once. A refresh after a write is coalesced, and users who reduce motion keep the labels and symbols. A quiet database can retain the latest row per actor until the next poll clears it. The table contains no note text or search terms.
