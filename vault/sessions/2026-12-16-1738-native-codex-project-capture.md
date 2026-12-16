---
type: session
date: 2026-12-16-1738
branch: develop
trigger: wrapup
status: complete
tags: [session, desktop]
related:
  [
    "[[2026-12-16-1711-private-mac-capture-preview]]",
    "[[2026-12-16-gotcha-13-codex-background-turns]]",
    "[[2026-12-16-2114-desktop-workspace-and-sync]]",
  ]
---

# Native Codex project capture

## What changed

- A background request claimed the original test folder. The first private note is incomplete. See [[2026-12-16-gotcha-13-codex-background-turns]].
- Updated the signed Mac preview with reviewed project hooks, a local Codex check, per-chat queues and file snapshots. Apple accepted the build and Gatekeeper verified the installed copy. The previous app is backed up privately.
- Verified 15 items from five native user turns in two new Codex chats. Two private notes and sessions matched exactly, including all five downloaded file versions. Connector setup messages were excluded. No public binary.
- Source `285a568` merged to `develop` at `6564f0d`. Typecheck, lint, 3,302 tests and build passed. The task worktree and branch are gone.

## Why

The user can start new chats directly in one approved Codex project. Each conversation keeps its own Hive note, including after switching between chats.

## How to test (for the user)

1. In Codex Desktop, select the enrolled local project under `~/HivePilot/codex-…`. Start a **new chat** there. Keep the private preview running. If the app has relaunched, select **Resume** once.
2. Send “Create kiwi.txt containing kiwi 41. Reply only KIWI ready.” Expect one new chat, one prompt, one final reply and one file version after sync.
3. Start a second chat in the same project and send “Reply only CHECK.” Expect a separate note. Return to the first chat and ask for kiwi 42 instead. Expect the original note to gain a second file version.
4. In the preview, enter the total completed turns for the project and select **Verify in Hive**. Expect zero pending. Use **Latest note** to inspect the resumed chat.

## Open threads

- The test delivered normal user messages via the Codex queue. A manually typed first prompt remains to be checked. The final Mac window was unavailable, so independent readback confirmed delivery. Local snapshots are plaintext. Use synthetic data only.

## Next session entry point

See `desktop/README.md` and check a fresh chat in the enrolled project before expanding coverage.
