---
type: session
date: 2026-11-30-2105
branch: develop
trigger: wrapup
status: complete
tags: [session, sync, desktop]
related:
  [
    "[[2026-11-25-2318-inbox-settings-tidied]]",
    "[[2026-11-26-vault-sync-design]]",
    "[[2026-11-30-desktop-app-design]]",
  ]
---

# Vault sync live; Hive Mind for Mac built

## What changed

- Vault sync went live: migration `20261126092902_vault_sync` was applied to the hosted project with `supabase db query --linked -f` in one transaction and recorded by hand. `db push` would have refused, because the hosted project already has `20261126090032_files_bucket_2gb` from the unmerged `vault-files-import` worktree. `sync-session` and `purge-hives` are deployed, and `develop` (`fceab2d`) is live on Netlify.
- Danijel found the terminal setup too hard for non-technical people. A brainstorm settled on a desktop app (option A: the full hosted Hive Mind in an Electron window with folder sync built in, data still in the cloud; local-first was rejected). It is Mac first, and Danijel's Apple Developer account is approved. Spec: `docs/superpowers/specs/2026-11-30-desktop-app-design.md`. Plan: `docs/superpowers/plans/2026-11-30-desktop-app.md`.
- The plan was built with subagent-driven development in 6 tasks, each reviewed, followed by a final whole-branch review and one fix wave. It merged as `d7e2c34`.
  - **New `desktop/` package:** a locked window, the `window.hiveDesktop` bridge (only the site's main frame can use it), the key encrypted with `safeStorage`, a 15-minute scheduler, a menu-bar icon, and an electron-builder config for a signed, notarized universal app that updates itself.
  - **`sync/` split:** `now.ts`, `lock.ts` and `configAt` are new files, and the engine reports upload progress.
  - **Sync tab:** a desktop block (choose folder, start, status, held deletes, stop) and a Download for Mac link.
- Reviews caught these before the merge:
  - Stop during a run left a false "Synced".
  - A dock click reloaded the site.
  - Copy buttons were blocked.
  - `saveKey` reused the stored folder, which bypassed the picker.
  - A failed Change folder silently disconnected the Mac.
  - Stop could revoke another Mac's key.
  - DevTools shipped in packaged builds.

## Why

A shared hive only fills up if people's own folders flow in without effort. A terminal command and a Keychain paste stop every non-technical member, so the sync needs an app that people install and sign in to.

## How to test (for the user)

Vault sync is on the live site. The Mac app is on `develop` only and not released yet.

1. Pull `develop`, run `pnpm install`, then `pnpm test`. All suites pass (node 439 + 61 + 31, web 2421).
2. Open https://hive-mind-synapse.netlify.app/settings and go to the Sync tab. The live site still shows the terminal setup until `develop` is deployed again. After the next deploy, a browser shows a **Download Hive Mind for Mac** link above the rows.
3. To try the app before a release, run `node node_modules/electron/install.js` once inside `desktop/` (it fetches the Electron binary). Then from the repo run `HIVE_PUBLISHABLE_KEY=<publishable key> pnpm --filter @hive-mind/desktop start`. A window opens on the live site's login page, and a hexagon appears in the menu bar.
4. Sign in with your password. An emailed link opens your normal browser, not the app. The Sync tab shows the desktop block only after `develop` is deployed, because the window loads the live site.
5. Release path: follow `desktop/README.md`. Make a Developer ID Application certificate, set the notarizing variables in your own shell, build signed with `pnpm --filter @hive-mind/desktop dist`, open `desktop/release/.../Hive Mind.app` to check that it starts, then run `release`.
6. Before setting up the app on this Mac, run `node sync/src/cli.ts uninstall`. The app's key replaces the terminal tool's key anyway.

## Open threads

- **Deploy and release:** deploy `develop` (ask first), then make the first signed release.
- **Hand checks in the real app** (no automated test covers these): the window and the menu bar, Copy buttons, a dock click, Stop during a sync, the Help → Show log menu, focus after Start and Stop, the 6-hour update check, and the hidden start at login (`wasOpenedAtLogin` is unreliable on macOS 13+).
- **First live run** of about 14k items: watch the hosted statement timeout (about 8 s).
- **Deferred minors** (all triaged as safe to leave in the final review):
  - The scheduler has a narrow window where two runs can start (the file lock skips the second).
  - The DesktopSync tests are static only.
  - The tray menu is rebuilt on every progress tick.
  - `releaseType: release` has no draft step.
  - The placeholder-key check is an exact match.
- **Not built from the spec** (record as later work): the one-time "Sync a folder from this Mac" banner, and an emailed-link sign-in hand-off into the app.
- **Merge order:** when `vault-files-import` merges, its migration `20261126090032` is already on the hosted project; the next `db push` needs `--include-all`.
- **Windows:** the Windows build and its signing account (for example Azure Trusted Signing) come later.

## Next session entry point

Deploy `develop` to Netlify (draft, check, publish), then have Danijel make the first signed release from `desktop/README.md` and set up the DRA vault in the app.
