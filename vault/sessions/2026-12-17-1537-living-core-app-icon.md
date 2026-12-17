---
type: session
date: 2026-12-17-1537
branch: develop
trigger: wrapup
status: complete
tags: [session, desktop, release]
related:
  [
    "[[2026-12-17-1020-mac-capture-restart-checks]]",
    "[[2026-11-24-2023-linked-hive-logo]]",
  ]
---

# Hive Mind and the Living Core icon

## What changed

- Named the private Mac app Hive Mind and kept its bundle ID and original profile directory. Changed the Dock artwork and menu bar icon. Built and signed the Apple silicon app locally.
- Adapted the selected network and ring for the web favicon and theme-aware mark. Published [PR 16](https://github.com/Synapsekw/Hive_Mind/pull/16) at `6964fb8` on Netlify. Both task branches and worktrees were cleaned up.
- Typecheck, lint, 3,312 tests, build and the offline Electron workspace test passed. The production icon matched the checked source and the live sign-in screenshot matched the preview.

## Why

Danijel chose Living Core for its resemblance to the memory wheel. The name can change without moving the private profile or changing capture preferences.

## How to test (for the user)

1. Open [Hive Mind](https://hive-mind-synapse.netlify.app) in a fresh tab. Look for the small silver and amber ring in the tab and beside the name.
2. After the new Mac build is installed, open Hive Mind from Applications. Check the Dock name and icon, then press ⌘, and confirm the existing capture state in Settings → Sync.

## Open threads

- Automatic approval review blocked sending the signed private archive to Apple without explicit approval. Gatekeeper requires notarization. The previous Hive Mind Preview remains installed. No public desktop download was created.

## Next session entry point

The local archive is `desktop/release/private/HiveMind-LivingCore.zip`. After authorization, follow `desktop/README.md` for notarization, stapling, verification and private installation. Retain a backup of the old app.
