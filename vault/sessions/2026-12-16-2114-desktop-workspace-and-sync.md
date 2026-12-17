---
type: session
date: 2026-12-16-2114
branch: develop
trigger: wrapup
status: complete
tags: [session, desktop]
related:
  [
    "[[2026-12-16-decision-23-desktop-workspace-and-sync]]",
    "[[2026-12-16-1738-native-codex-project-capture]]",
    "[[2026-12-16-2130-automatic-capture-on-launch]]",
  ]
---

# Desktop workspace and Sync

## What changed

- Launch, Dock activation and second launch use the same hosted window. Folder setup and capture share Settings → Sync. See [[2026-12-16-decision-23-desktop-workspace-and-sync]].
- Source `4b8a9b4` merged at `9dc85d2` on `develop`. Typecheck, formatting, 3,302 tests, build and a separate offline Electron test passed. The task branch and worktree are gone.
- Backed up the previous app, installed the signed Apple silicon preview, and verified its stapled ticket and Gatekeeper approval. Verified the signed-in Map, Sync tab, ⌘, shortcut and session choices live. The previous project showed two chats, five prompts, five replies, five file versions and zero pending. Left Map open with capture paused.

## Why

The small capture window made the workspace hard to find. Mac users need the same home and navigation as browser users.

## How to test (for the user)

1. Open **Hive Mind Preview** from your Applications folder. Sign in if asked. Expect the cloud workspace in one large window.
2. Open **Settings → Sync** or press **⌘,**. Expect folder setup, then Session capture and the existing key list. Capture starts paused.
3. Visit **Vault**, close the window and click the Dock icon. Expect Vault to return in the same window.

## Open threads

- The offline test covers Dock activation and a second launch. No new capture run was started during the live UI check. Keep capture limited to synthetic work in approved folders and distribution private.

## Next session entry point

Use the offline Electron test in `desktop/README.md` and recheck the live Sync tab whenever its markup changes.
