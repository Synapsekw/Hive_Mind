---
type: adr
date: 2026-12-16
status: accepted
tags: [decision, ui, design]
related:
  - "[[2026-12-15-decision-18-a-single-map-and-reading-wheel]]"
  - "[[2026-12-16-0757-unified-floating-workspace]]"
  - "[[2026-12-16-0859-slim-navigation-and-file-browsing]]"
---

# Shared floating navigation

## Context

The pages already rendered the same Shell. Map alone overrode its size, position and stored fold preference. Selecting another destination moved every link away from the pointer. The other pages also put their glass on a single full-window wrapper.

## Decision

Shell owns its size, labels, hover states and marker. The layout remembers just the marker offset between page mounts. Only the map inspector preference persists. Ignore the legacy sidebar field in `hive-fold` and preserve the second field. Opening a menu previously expanded the rail and saved that expansion on every page. Labels and menus now float over the content, with a 44 px dock as the only left inset the camera measures. Folder and topic pickers belong to their respective list headings or toolbars. A sticky transparent container centers the controls on scrolling pages. Only the controls capture input, so wheel gestures over empty space still reach the map.

Keep glass on the individual work surfaces. A transform or backdrop filter on an ancestor can turn it into the containing block of a fixed dialog. In particular, applying the entry animation to the entire Settings panel can put a long Topics dialog below the phone viewport. Animate the local controls instead.

## Consequences

A new document route uses the shared workspace spacing on the direct parent of Shell and its main content. It can still own its own scrolling, selection and loading state. Reserve the same positions for links whether the map has live agents or the page has no agent data. The browser checks in `web/e2e/workspace.spec.ts` and `web/e2e/decision-layout.spec.ts` cover these constraints.
