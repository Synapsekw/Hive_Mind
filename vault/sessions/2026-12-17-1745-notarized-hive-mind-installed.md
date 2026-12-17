---
type: session
date: 2026-12-17-1745
branch: develop
trigger: wrapup
status: complete
tags: [session, desktop, release]
related:
  [
    "[[2026-12-17-1537-living-core-app-icon]]",
    "[[2026-12-17-1020-mac-capture-restart-checks]]",
  ]
---

# Notarized Hive Mind installed

## What changed

- With the owner's approval, submitted the private Apple silicon build to Apple. Submission `2bddae2a-54f5-43d3-aa40-6b5e4373f9e8` was accepted.
- Stapled the ticket and updated `desktop/release/private/HiveMind-LivingCore.zip`. Verified the app, a new extraction and the installed copy with codesign, stapler and Gatekeeper.
- Backed up the previous build as `desktop/release/private/HiveMind-Preview-before-LivingCore-20261217.zip`. Checked its files, symbolic links, signature and ticket.
- Installed `~/Applications/Hive Mind.app` version 0.1.0. Confirmed the running executable, renderer, Living Core icon resource and original profile. No public release.

## Why

The owner wanted the renamed app on this Mac without losing the private preview's sign-in and capture settings.

## How to test (for the user)

1. Open Hive Mind from Applications and check the name and Living Core icon in the Dock.
2. Press ⌘, and open Settings → Sync to check the existing session capture selection.

## Open threads

- The installer check covered startup and profile reuse. It did not change capture settings or run a new capture session.

## Next session entry point

The private archives are stored outside Git under `desktop/release/private/`. See `desktop/README.md` before building another Mac release.
