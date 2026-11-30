# @hive-mind/desktop

The Hive Mind Mac app. It shows the web app in a locked window (the site origin only; other links
open in the default browser) and keeps a vault folder in the hive from the menu bar, using the same
sync engine as `sync/`. The sync key lives in the Keychain. The app never writes into the folder.

- Sign-in inside the app is by password. An emailed sign-in link opens in the default browser, not
  in the app.
- On a Mac that used the sync CLI, run `node sync/src/cli.ts uninstall` before setting up the app,
  so the launchd agent and the app do not both sync the same folder.

## Development

```bash
HIVE_SITE_URL=http://localhost:3000 pnpm --filter @hive-mind/desktop start
```

`start` builds with the site, project address and publishable key from the environment (defaults
point at the hosted dev project) and opens Electron. If the Electron binary is missing, run
`node node_modules/electron/install.js` inside `desktop/` (installs skip the download on CI and
Netlify).

Tests: `node --test "desktop/test/*.test.ts"`. They never import `electron`.

## Release (for Danijel)

A release is a signed, hardened, notarized universal `.dmg` and `.zip` plus `latest-mac.yml`,
published to this repo's GitHub releases. The app updates itself from the newest release. Set every
secret in your own shell; never put one in a file in the repo.

1. In Xcode, Settings, Accounts (or the Apple Developer site), create a **Developer ID
   Application** certificate. It lands in the login Keychain.
2. For notarizing, set `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` (appleid.apple.com, Sign-In and
   Security, App-Specific Passwords) and `APPLE_TEAM_ID`; or `APPLE_API_KEY`, `APPLE_API_KEY_ID` and
   `APPLE_API_ISSUER`.
3. Set `GH_TOKEN` to a token with `contents: write` on `Synapsekw/Hive_Mind`.
4. Run:

   ```bash
   HIVE_SITE_URL=https://hive-mind-synapse.netlify.app \
   HIVE_SUPABASE_URL=https://tokyttkztrkjvkaksdnh.supabase.co \
   HIVE_PUBLISHABLE_KEY=<the publishable key> \
   pnpm --filter @hive-mind/desktop release
   ```

   `pnpm --filter @hive-mind/desktop dist` does the same without publishing; the result is
   `desktop/release/Hive Mind-<version>-universal.dmg`. Both builds require the three variables (no
   defaults), so a release can never ship the build-only key.

5. Bump `version` in `desktop/package.json` before each release.

An unsigned package for a local check:

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @hive-mind/desktop exec \
  electron-builder --mac --dir -c.mac.notarize=false
```
