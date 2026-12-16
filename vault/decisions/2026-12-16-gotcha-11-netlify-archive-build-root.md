---
type: adr
date: 2026-12-16
status: accepted
tags: [decision, gotcha]
related:
  - "[[2026-12-16-1440-live-memory-and-gallery-release]]"
---

# Build a Netlify release archive from the repository root

## Context

Running Netlify CLI 27.21.0 inside the web directory of a Git archive resolved the configured publish directory to `web/web/.next`. Next built the app successfully, then the Netlify plugin failed to find the output.

## Decision

Run the Netlify deploy command at the archive root and select the web package with `--filter @hive-mind/web`. Keep the first deploy unpublished and confirm its site ID, asset loading and connector discovery before promotion.

## Rationale

The path in the repository's `netlify.toml` is relative to the repository root. The same configuration works from a clean archive with the correct working directory.

## Consequences

A preview can be checked without stopping the local dev server or changing the web project configuration. With a shared database, schema changes still affect all users.

## Related

- [[2026-12-16-1440-live-memory-and-gallery-release]]
