---
type: session
date: 2026-12-16-1626
branch: develop
trigger: wrapup
status: complete
tags: [session, onboarding]
related:
  [
    "[[2026-12-16-1513-personal-plan-session-capture]]",
    "[[2026-12-16-gotcha-12-cowork-folder-access-and-hooks]]",
    "[[2026-12-16-1711-private-mac-capture-preview]]",
  ]
---

# Mac session capture in Codex and Claude

## What changed

- Merged `34237aa` into `develop` at `b7850fc`. Added `scripts/mac-capture/`, operating instructions, the plan and 16 pilot tests. Typecheck, lint, 3,286 tests and build passed. Restored missing commitlint in the main checkout from the frozen lockfile to finish the merge.
- Verified 25 items by reading six private Hive notes and downloading file versions. Codex CLI captured four turns across three sessions and four file versions. Local Claude Code captured a turn and a file with the approved plugin ZIP.
- Cowork sent two file versions but missed both turns with the plugin alone. A fresh session with one instruction saved all three prompt and reply pairs and both CSV versions. Stopped the workers. The plugin remains installed.

## Why

Colleagues want to keep their subscriptions. File delivery and conversation coverage need separate checks, especially for [[2026-12-16-gotcha-12-cowork-folder-access-and-hooks|Cowork]].

## How to test (for the user)

1. In the repo on `develop` with the local Hive agent configured, run `node scripts/mac-capture/pilot.mjs cowork`. Paste the printed starter into a fresh Cowork chat. Expect `PLUM-81 ready.` and one CSV.
2. Ask “Change the quantity to 82 in plum.csv. Reply only PLUM-82 ready.” Wait for the second file version, then ask “What was the original quantity? Reply with just the number.” Expect `81`.
3. At zero pending, press Ctrl-C and run `node scripts/mac-capture/pilot.mjs verify ID 3` with the printed ID. Expect eight verified items.
4. Run `printf '%s' 'Create mint.txt containing 83. Reply only ready.' | node scripts/mac-capture/pilot.mjs exec`. Use the new ID with `node scripts/mac-capture/pilot.mjs verify ID 1`. Expect three verified items.

## Open threads

- Test native Codex desktop trust and actual events. A missed pair can look complete without an independent count. Keep data synthetic while local snapshots remain plaintext and rapid overwrites can escape polling.

## Next session entry point

Read `scripts/mac-capture/README.md` and compare a fresh synthetic source session with Hive after a cancellation or restart.
