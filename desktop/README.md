# @hive-mind/desktop

The Hive Mind Mac app. It shows the web app in a locked window (the site origin only; other links
open in the default browser) and keeps a vault folder in the hive from the menu bar, using the same
sync engine as `sync/`. The sync key lives in the Keychain. The app never writes into the folder.

- Sign-in inside the app is by password. An emailed sign-in link opens in the default browser, not
  in the app.
- On a Mac that used the sync CLI, run `node sync/src/cli.ts uninstall` before setting up the app,
  so the launchd agent and the app do not both sync the same folder.

## Private capture preview on Mac

The private preview opens the full hosted Hive Mind workspace. A Dock click or second launch brings back the same page. Folder setup and **Session capture** share **Settings → Sync**. The private controls live in the isolated desktop preload and appear only when the Mac folder block and Sync keys list are present. Regular builds omit the capture bridge and controls. The private app has a separate identity and settings directory. It does not register for login, check for updates or publish a release.

### Set up both apps without Terminal

1. Open **Hive Mind → Settings → Sync → Session capture**. If prompted, go to **Settings → Agents → Connect an agent → Advanced · Local token**. Name the agent, pick the intended workspace and provider, select **Vendor-hosted**, then **Create → Copy → Done**. Return to Sync and choose **Use copied token**. Never paste a token into either AI chat. This agent determines where private notes go, independently of web sign-in.
2. Choose **Create shared folder**. If a previous session is running, choose **Pause → Set up both apps** first. The old folder stays on disk. Use **Copy folder path** in the wizard. In a Mac folder picker press Shift-Command-G, paste the path and open that exact folder. Leave the separate folder sync controls alone.
3. In Codex add this folder as a project. Review the three hooks for prompt submission, stop and interruption. Only approve them if you trust the bundled Python script. This requires Python 3 on the Mac. Open a fresh chat after approval, paste **Copy Codex sample** and send. Expect MINT-83 ready and mint.txt at the root. Avoid working inside Cowork/.
4. In Claude Cowork open the same folder in a new task. Choose **Copy new starter** and paste it as the first message. Expect PLUM-81 ready and a different mint.txt under Cowork/. Use a fresh starter for each new conversation. Keep all Cowork outputs inside the subfolder named in its starter. Both samples can run together.
5. Choose **Check counts**. For those two samples, enter one turn per client and choose **Verify in Hive**. Expect three verified items per app, zero pending and two different private notes. Open each latest note and compare with the original chat. For a second turn, ask each client to change its own mint.txt and keep the original text files. Expect six items per client after verification with two turns each.

Capture automatically resumes for this one folder. **Pause** persists across relaunches. The apps may still stage work locally while paused or closed. **Resume** uploads staged work. Switching to another project leaves the prior queue on disk. Finish any pending uploads first.

Cowork capture is assisted. Claude writes its own transcript and can miss or paraphrase turns. Verification checks the recorded content against Hive and the expected turn counts. It cannot compare with Claude's original chat. The preview supports 20 starters per folder, up to 250 visible entries and 100 MiB combined per Cowork scan. Local snapshots are plain text. The reserved paths keep well-behaved clients separate, but a file written by another process in the Codex area during a Codex turn can be attributed to Codex. Use only sample data.

### Earlier single-client options

1. Open **Hive Mind**, sign in to Hive Mind if asked and go to **Settings → Sync** (⌘,). Under **Session capture**, choose the Hive Mind setup file (`.env`) or use a copied vendor agent token from **Settings → Agents**. Only the agent token is saved, encrypted using the Mac Keychain. The agent determines the destination independently of web sign-in. The setup file must use the same project URL as the signed app.
2. Choose **Run Codex test**. This uses the installed Codex command-line executable behind the scenes with its existing subscription sign-in. Wait for delivery, then **Run follow-up** and **Verify in Hive** with two expected turns. Expect six items, including both versions of mint.txt. The separate **Create folder** action creates a project with reviewable Codex hooks. Open that folder in Codex and review the project hooks before using it. This option requires Python 3.
3. **Pause** and choose **New session → Start Cowork → Copy starter**. Open Claude, start a new conversation and paste once. Allow only the indicated subfolder. Wait for a prompt, reply and file. Ask Claude to change the quantity in plum.csv to 82, then set expected turns to two and verify six items. Claude can miss or paraphrase messages. Compare to the chat.
4. **Open note** opens the corresponding private note inside Hive Mind. Return to **Settings → Sync** from the menu bar or with Shift-Command-C. Closing the window keeps capture running. Starting or resuming a session enables automatic capture for that one pilot. Quit stops the worker. Opening the app starts it again after checking the saved agent, project and folder. This works independently of the web sign-in. It never runs a new AI task. **Pause** stops uploads across restarts until you choose **Resume**. Disconnect removes the saved agent and selection.

The preview stores the enabled pilot ID in its private app data, separate from the last-folder shortcut. An older project without a matching approval needs one **Resume** unless explicitly enabled during an upgrade. Temporary connection errors during automatic sign-in retry with backoff. For a changed account, folder or hook, check **Settings → Sync**.

### Start chats directly in Codex

1. In the private preview choose **Codex project → Create folder** once. Use **Show folder** to identify the new local project. Open that exact folder in the Codex desktop app. Review the project's `.codex/hooks.json` and `project-hook.py` and trust only those three commands using [Codex hook review](https://learn.chatgpt.com/docs/hooks). A trusted folder alone is insufficient. The preview never approves its own hooks. The pilot uses the Mac's `/usr/bin/python3` and the local Codex app server.
2. Start a **new** Codex chat after review. Keep the preview running in the menu bar. Ask for a sample CSV, update it in another turn, then start another chat in the same project. Each chat gets its own private note. A resumed chat adds to its original note. No Hive action is needed between chats. A chat already running before installing or updating hooks can keep its previous configuration.
3. In the preview, enter the total number of completed user turns across chats. **Verify in Hive** checks each saved item and re-downloads each file version. **Latest note** opens the most recently captured chat. Compare against Codex independently. A hook that never runs cannot report its own absence.

This mode checks the exact project and pending thread ID with the local Codex app server. Only a persistent, top-level Codex Desktop chat with one plain text user message and a matching final answer is eligible. The pilot compares hashes from native prompt and completion hooks to the completed turn. Delegated connector calls, generated suggestions, subagents, tools and commentary are outside this mode. No automatic history import. Automatic startup checks work staged while the app was closed. **Resume** also checks work staged during a deliberate pause. Pausing or quitting the preview stops uploads. To stop new local staging, disable the project hooks in Codex and start a fresh chat.

Each turn compares file bytes at submission and completion. Use one chat at a time. Overlapping turns, unsupported entries or unsafe paths can withhold the turn's files and register a gap. External edits during a turn can be included. Hidden, temporary or rapidly overwritten versions can be missed. Bounds are 250 visible entries, six nested directories, 50 MiB per file, 100 MiB per scan, 256 KiB per message, 125 completed turn manifests per project and the newest 20 turns per pending chat lookup. Resume promptly. Use a new test folder when the pilot fills up. Older single-chat projects need fresh setup.

Keep this preview to synthetic work. Each scan covers one marked subfolder of `~/HivePilot`. Local snapshots remain in plain text. Use **Retry** for a delivery problem. No files or notes are removed in Hive. The worker cannot see missed sessions, intermediate messages or rapid file overwrites. See the [pilot limits](../scripts/mac-capture/README.md).

### Check the one-window preview

For the offline Electron smoke test, run the following from the repository root on a Mac with the desktop dependencies installed. It uses a disposable profile and a local test page. Run this separately from bundle tests because both rebuild `desktop/dist`.

```sh
cd desktop
HIVE_SITE_URL=https://workspace.example HIVE_SUPABASE_URL=https://db.example HIVE_PUBLISHABLE_KEY=sb_publishable_test node build.mjs --preview
sandboxHome=$(mktemp -d /private/tmp/hive-workspace.XXXXXX)
echo "$sandboxHome"
HOME="$sandboxHome" HIVE_TEST_HOME="$sandboxHome" node_modules/.bin/electron test/workspace-smoke.cjs
```

The test checks launch, Dock activation, a second launch, direct Sync navigation, tab switches, page isolation and the capture status panel. A screenshot of the synthetic state is stored in the printed temporary directory. After a hosted Settings markup change, also check the signed app against the live site. Confirm the folder block, session controls and key list appear in that order.

For maintainers, `node preview.mjs` in `desktop/` builds a signed app for the current Mac architecture under `release/private`. It requires the installed Electron runtime, a Developer ID Application certificate and the repository’s local public project settings. Submit the resulting app archive to Apple separately with a Keychain profile, staple the accepted ticket and check the bundle with codesign, stapler and Gatekeeper. Keep the app inside the testing user’s Applications folder.

Run `bash test/verify-private-app.sh "release/private/mac-arm64/Hive Mind.app"` in `desktop/` to check the signed Apple silicon build. The private app displays **Hive Mind** and keeps its original bundle ID and `Application Support/Hive Mind Preview` folder. Quit the previous build before installing the new one and keep only one copy in Applications.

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
