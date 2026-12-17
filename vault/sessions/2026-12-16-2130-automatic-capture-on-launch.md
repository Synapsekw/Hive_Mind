---
type: session
date: 2026-12-16-2130
branch: develop
trigger: wrapup
status: complete
tags: [session, desktop]
related:
  [
    "[[2026-12-16-2114-desktop-workspace-and-sync]]",
    "[[2026-12-16-desktop-auto-capture-design]]",
    "[[2026-12-17-1020-mac-capture-restart-checks]]",
  ]
---

# Automatic capture on launch

## What changed

- The private desktop worker restores the selected pilot on launch. It checks the app’s saved approval, agent identity, folder and project hooks. Quit preserves this preference. Pause and Disconnect clear it.
- Source `f115a3f` merged to `develop` at `e5089f0`. Typecheck, formatting, all 3,310 tests, build and the offline Electron smoke test passed. The task worktree and branch are gone.
- Apple accepted the private build. The staged app passed signature, ticket and Gatekeeper checks. The private archive is `desktop/release/private/HiveMind-AutoCapture.zip`. See [[2026-12-17-1020-mac-capture-restart-checks|installation and live restart results]].

## Why

Opening Hive Mind should be enough to start capture in an approved project. The last-folder shortcut survives Pause, so the app needs a separate record of the owner’s choice.

## How to test (for the user)

1. After the approved installation, open **Hive Mind Preview**. Press **⌘,** to check **Settings → Sync**. The approved project should show **Capturing**.
2. Choose **Pause**, quit with **⌘Q** and reopen. Expect **Paused**.
3. Choose **Resume** once. Quit and reopen. Expect **Capturing** without another click.

## Open threads

- Codex hooks can stage local snapshots while uploads are paused. Resume processes that backlog. Keep the pilot private and use synthetic data.

## Next session entry point

See `desktop/README.md` and `tests/desktop-capture.test.mjs` before changing startup behavior.
