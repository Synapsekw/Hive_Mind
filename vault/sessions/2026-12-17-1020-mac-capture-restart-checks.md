---
type: session
date: 2026-12-17-1020
branch: develop
trigger: wrapup
status: complete
tags: [session, desktop]
related: ["[[2026-12-16-2130-automatic-capture-on-launch]]"]
---

# Mac capture restart checks

## What changed

- Backed up the installed preview and installed the private automatic capture build. Its Developer ID signature, stapled Apple ticket and Gatekeeper assessment passed.
- Enabled the existing approved Codex project. The first launch showed Capturing. Pause survived two launches. After one Resume and another full restart, the same project showed Capturing again.
- Left capture on with two chats, five prompts, five replies, five file versions and zero pending. No new AI prompts were sent.

## Why

The owner wants normal launches to resume capture while an explicit Pause stays in effect until Resume.

## How to test (for the user)

1. Open **Hive Mind Preview** and press **⌘,**. Under **Settings → Sync**, expect **Capturing** for the selected project.
2. Select **Pause**, quit with **⌘Q**, and reopen. Expect **Paused**.
3. Select **Resume**, quit and reopen. Expect **Capturing** with no second click.

## Open threads

- The pilot is private and limited to approved folders. Codex hooks can stage local work during Pause for delivery on Resume.

## Next session entry point

See `desktop/README.md` for the pilot limits. The live restart checks are complete.
