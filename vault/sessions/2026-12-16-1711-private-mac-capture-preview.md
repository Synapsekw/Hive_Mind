---
type: session
date: 2026-12-16-1711
branch: develop
trigger: wrapup
status: complete
tags: [session, desktop]
related:
  [
    "[[2026-12-16-1626-mac-session-capture-pilot]]",
    "[[2026-12-16-gotcha-12-cowork-folder-access-and-hooks]]",
    "[[2026-12-16-1738-native-codex-project-capture]]",
    "[[2026-12-16-2114-desktop-workspace-and-sync]]",
  ]
---

# Private Mac capture preview

## What changed

- Integrated the pilot into the existing Electron app with an isolated capture window, tray controls, agent encryption and a honey-gold Mac icon. Source `16d92dc` merged to `develop` at `062421e`. Typecheck, lint, 3,294 tests and build passed.
- Installed an Apple silicon preview in the user's Applications folder. Apple accepted the Developer ID build, the stapled ticket validated and Gatekeeper accepted it. No public binary, login item, update feed or website change. Standard builds exclude capture.
- Verified six Codex items and eight assisted Cowork items in two private Hive notes. Both clients retained two versions of a file. Cowork also captured a text-only turn. Quit, relaunched paused, then resumed without duplicating items.

## Why

One app lets a member check delivery and manage capture with their existing subscriptions and no Terminal commands. The public source workflow can continue while the preview stays private.

## How to test (for the user)

1. Open **Hive Mind Preview** in your personal Applications folder. If the last test is paused, choose **New session**.
2. Select **Run Codex test**, wait for delivery and choose **Run follow-up**. **Verify in Hive** with two expected turns should confirm six items.
3. Choose **Pause → New session → Start Cowork → Copy starter**. Open Claude and paste it into a fresh conversation. Wait for the first file, then ask “Change the quantity to 82 in plum.csv.” and “What was the original quantity?” in separate turns.
4. Set **Expected turns** to three, then select **Verify in Hive**. Expect eight verified items and zero pending. Use **Pause** when finished.

## Open threads

- The Codex sample runs the signed-in local executable. Native project hooks still need a live test. Cowork relies on the model to save prompts and final replies. Intermediate progress is excluded. Keep plaintext snapshots synthetic.
- Leave distribution disabled until separately requested. The preview’s ticket applies to this exact build.

## Next session entry point

Read `desktop/README.md` and test the independent Codex project option against a known turn count.
