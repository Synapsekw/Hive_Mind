# @hive-mind/desktop

The Hive Mind Mac app. It shows the web app in a locked window (the site origin only; other links
open in the default browser) and keeps a vault folder in the hive from the menu bar, using the same
sync engine as `sync/`. The sync key lives in the Keychain. The app never writes into the folder.

- Sign-in inside the app is by password. An emailed sign-in link opens in the default browser, not
  in the app.
- On a Mac that used the sync CLI, run `node sync/src/cli.ts uninstall` before setting up the app,
  so the launchd agent and the app do not both sync the same folder.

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
