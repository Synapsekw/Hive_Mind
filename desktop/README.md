# @hive-mind/desktop

The Hive Mind Mac app. It shows the web app in a locked window (the site origin only; other links
open in the default browser) and keeps a vault folder in the hive from the menu bar, using the same
sync engine as `sync/`. The sync key lives in the Keychain. The app never writes into the folder.

- Sign-in inside the app is by password. An emailed sign-in link opens in the default browser, not
  in the app.
- On a Mac that used the sync CLI, run `node sync/src/cli.ts uninstall` before setting up the app,
  so the launchd agent and the app do not both sync the same folder.

## Private capture preview on Mac

The private preview adds a Session capture window to the same desktop app. Regular builds omit the capture bridge and controls. The private app has a separate identity and settings directory. It does not register for login, check for updates or publish a release.

1. Open **Hive Mind Preview** and choose the Hive Mind setup file (`.env`) or use a copied vendor agent token from **Settings → Agents**. Only the agent token is saved, encrypted using the Mac Keychain. The agent determines the destination independently of web sign-in. The setup file must use the same project URL as the signed app.
2. Choose **Run Codex test**. This uses the installed Codex command-line executable behind the scenes with its existing subscription sign-in. Wait for delivery, then **Run follow-up** and **Verify in Hive** with two expected turns. Expect six items, including both versions of mint.txt. The separate **Create folder** action creates a project with reviewable Codex hooks. Open that folder in Codex and review the project hooks before using it. This option requires Python 3.
3. **Pause** and choose **New session → Start Cowork → Copy starter**. Open Claude, start a new conversation and paste once. Allow only the indicated subfolder. Wait for a prompt, reply and file. Ask Claude to change the quantity in plum.csv to 82, then set expected turns to two and verify six items. Claude can miss or paraphrase messages. Compare to the chat.
4. **Open note** opens the corresponding private note inside Hive Mind. The web window can require its own sign-in. Reopen capture from the menu bar or with Shift-Command-C. Closing the window keeps capture running. Pause stops subsequent transfers. Resume rescans the folder, including changes made while paused. Quit stops capture. After relaunch, the last session starts paused. Starting a new session replaces the resume shortcut. Disconnect removes the local token and shortcut.

Keep this preview to synthetic work. Each scan covers one marked subfolder of `~/HivePilot` and sends eligible files added there. Local snapshots remain in plain text. Use **Retry** for a delivery problem. No files or notes are removed in Hive. The worker cannot see missed sessions, intermediate messages or rapid file overwrites. See the [pilot limits](../scripts/mac-capture/README.md).

For maintainers, `node preview.mjs` in `desktop/` builds a signed app for the current Mac architecture under `release/private`. It requires the installed Electron runtime, a Developer ID Application certificate and the repository’s local public project settings. Submit the resulting app archive to Apple separately with a Keychain profile, staple the accepted ticket and check the bundle with codesign, stapler and Gatekeeper. Keep the app inside the testing user’s Applications folder.

## Reviewed setup

The browser offers Vault import while the Mac app is in testing. This build requires the
`sync_review_and_activation` migration and the version 2 desktop bridge. On an older setup,
choose the folder again to record its identity. The app pauses if the directory or drive changes.
A detected CLI LaunchAgent prevents duplicate setup.

1. Open Settings → Sync, choose the workspace and folder, then preview the changes. Changing
   the folder also opens a preview. Cancel leaves the existing connection and notes in place.
2. Inspect the paths. Matching cloud notes outside sync are skipped unless you explicitly
   opt in to replacement. The database rechecks each approved revision on write. Review the
   sharing rules of the destination before proceeding. A staged key replaces the previous
   device only after local storage succeeds.
3. Missing paths remain in Vault or Gallery. **Keep cloud copies** acknowledges the held set.
   Restore the original path on disk to rejoin it to sync. **Retry sync** retries partial work.
   Stop on an old Mac cannot disconnect the replacement device.

## Development

```bash
HIVE_SITE_URL=http://localhost:3000 pnpm --filter @hive-mind/desktop start
```

`start` builds with the site, project address and publishable key from the environment (defaults
point at the hosted dev project) and opens Electron. If the Electron binary is missing, run
`node node_modules/electron/install.js` inside `desktop/` (installs skip the download on CI and
Netlify).

Tests: `node --test "desktop/test/*.test.ts"`. They never import `electron`.

## Release check

Keep download links off until a specific signed, notarized artifact and its matching update
metadata have been verified. On a clean Mac, verify installation, sign-in, a disposable folder
with one colliding path, cancellation, explicit adoption, Keychain persistence after relaunch,
an update and Stop. Repeat with the CLI helper installed and verify the app warns before setup.
Verify sleep, volume removal and recovery with a second disposable source. Record the version
and results before enabling a direct artifact link.

## Release (for Danijel)

A release is a signed, hardened, notarized universal `.dmg` and `.zip` plus `latest-mac.yml`,
published to this repo's GitHub releases. The app updates itself from the newest release. Set every
secret in your own shell; never put one in a file in the repo.

1. In Xcode, Settings, Accounts (or the Apple Developer site), create a **Developer ID
   Application** certificate. It lands in the login Keychain.
2. For notarizing, set `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` (appleid.apple.com, Sign-In and
   Security, App-Specific Passwords) and `APPLE_TEAM_ID`; or `APPLE_API_KEY` (the path to the `.p8`
   file), `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`.
3. Set `GH_TOKEN` to a token with `contents: write` on `Synapsekw/Hive_Mind`.
4. Run:

   ```bash
   HIVE_SITE_URL=https://hive-mind-synapse.netlify.app \
   HIVE_SUPABASE_URL=https://tokyttkztrkjvkaksdnh.supabase.co \
   HIVE_PUBLISHABLE_KEY=<the publishable key> \
   pnpm --filter @hive-mind/desktop release
   ```

   Build first with `pnpm --filter @hive-mind/desktop dist` (same variables; signed and notarized,
   not published; the result is `desktop/release/Hive Mind-<version>-universal.dmg`). Open the signed
   `Hive Mind.app` from `desktop/release` and check it launches and shows the site, before running
   `release`. The unsigned check below does not apply the hardened runtime or the entitlements, so
   only a signed build shows a launch failure from them.

   Both `dist` and `release` build with `--release`, which needs the three variables (no defaults)
   and refuses a non-https or localhost site and the build-only placeholder key.

5. Bump `version` in `desktop/package.json` before each release.

An unsigned package for a quick local check (no hardened runtime, no entitlements; add
`--universal` for the universal app):

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @hive-mind/desktop exec \
  electron-builder --mac --dir -c.mac.notarize=false
```

The entitlements file keeps `network.client` and `files.user-selected.read-only`, but they do
nothing without App Sandbox, which the app does not use. The key that matters is `allow-jit`.
