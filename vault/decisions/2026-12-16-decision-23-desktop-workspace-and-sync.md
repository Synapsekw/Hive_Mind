---
type: adr
date: 2026-12-16
status: accepted
tags: [decision, desktop]
related: ["[[2026-12-16-2114-desktop-workspace-and-sync]]"]
---

# One desktop workspace with capture in Settings → Sync

## Context

The private preview opened a small session window first. The hosted workspace was easy to miss. The owner wants the same workspace on the Mac and the web, with one place to manage local sync and capture. Distribution remains private.

## Decision

Launch, Dock activation and a second launch use one hosted window. The private preload places the capture controls inside the existing Sync section. The main process keeps the capture agent, folder path and worker. The web page has no capture API.

## Rationale

This preserves cloud navigation and existing folder review without a production deployment. React renders the key list before the Mac block appears. Wait for the Mac block before adding the controls. The hosted tab switch uses history replacement, so watching page loads alone misses it.

## Consequences

- The [[2026-12-16-2130-automatic-capture-on-launch|automatic capture update]] restores the selected pilot unless the user paused it. A local folder pointer alone does not authorize startup. The web account and the local capture agent can have different destinations.
- If the expected Settings structure changes, the controls stay hidden. Recheck the desktop test fixture and the signed app after changes to Settings. Quit stops uploads even if the site is unavailable.
- A dedicated mount point owned by the web app could replace the markup checks when public distribution is approved.

## Related

- [[2026-12-16-desktop-cloud-home-design]]
- [[2026-12-16-1738-native-codex-project-capture]]
