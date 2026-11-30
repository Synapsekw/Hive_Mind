---
type: spec
status: approved
last-updated: 2026-11-30
tags: [project/hive-mind, spec, desktop, sync, web]
related: ["[[2026-11-26-vault-sync-design]]"]
---

# Hive Mind for Mac: the app with folder sync built in — design

Vault sync shipped on 2026-11-27 ([[2026-11-26-vault-sync-design]]). Setting it up means making
a key in Settings, running `node sync/src/cli.ts setup --url … --publishable-key … --folder …`
in a terminal and pasting the key into a Keychain prompt. A person who is not technical cannot do
that.

This spec wraps Hive Mind in a desktop app. You install it, sign in as on the website, choose a
folder and you are done. The app shows the same Hive Mind as the website and keeps the folder
synced in the background. The data stays in the cloud database. The website, teammates and agents
work as they do today.

## Decisions (Danijel, 2026-11-30)

| Question      | Decision                                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| Shape         | A desktop app that contains the full Hive Mind plus the folder sync. Not local-first.                            |
| Where data is | In the cloud, as today. The app is a client of the same database as the website.                                 |
| Direction     | One way, folder into the hive, unchanged from the vault-sync spec.                                               |
| Platforms     | Mac first. The code stays Windows-ready; a Windows build and its signing follow as their own step.               |
| Signing       | Signed and notarized with Danijel's Apple Developer account. Windows signing (e.g. Azure Trusted Signing) later. |
| Technology    | Electron. It runs the existing `sync/` engine without a rewrite and has standard signing and updates.            |
| UI source     | The window loads the hosted site, so a site deploy updates the app's screens without an app release.             |
| Terminal tool | `node sync/src/cli.ts` stays, for development and testing.                                                       |

Rejected: Tauri (Rust shell; the TypeScript engine would need a bundled Node or a rewrite), a
background service set up only from the browser (a browser cannot hand a site a real folder path),
and local-first storage (a teammate could not read a note that lives only on a closed laptop;
sharing is decided in the cloud database).

## 1. Parts and where they live

### `desktop/` (new package, `@hive-mind/desktop`)

- **`main.ts`**: the Electron main process. One `BrowserWindow`, the menu-bar icon (`Tray`), the
  sync scheduler, the bridge handlers, the auto-updater, "open at login".
- **`preload.ts`**: exposes `window.hiveDesktop` with `contextBridge`. Nothing else.
- **`origin.ts`**: the one place that decides whether a URL is the Hive Mind site.
- **`platform.ts`**: the desktop's key store (Electron `safeStorage`, an encrypted file in the
  app's data folder) and paths. It satisfies the engine's platform interface (below).
- **`scheduler.ts`**: runs `runOnce` every 15 minutes, at start-up, on **Sync now**, and never two
  at once.
- Build with `electron-builder`: a signed, notarized, universal `.dmg`, with auto-update from the
  repo's GitHub releases.

### `sync/` (existing engine)

- A small **platform interface**: `readKey`, `writeKey`, `deleteKey`, `notify`, `lock`,
  `paths`. `mac.ts` (Keychain, launchd) becomes the CLI's implementation; `desktop/platform.ts`
  is the app's. `run.ts`, `walk.ts`, the stores and the guard are unchanged.
- Windows-ready path handling: folder paths are turned into `/`-separated, NFC-normalised vault
  paths in one function, so the engine never sees `\`. Windows builds and tests come later.
- The engine is bundled with esbuild for the app (Electron's Node does not run `.ts` directly).

### `web/` (existing site)

- **Desktop version of Settings → Sync**, shown when `window.hiveDesktop` exists:
  1. **Workspace**: a picker, chosen for you when you have one.
  2. **Folder**: **Choose folder…** opens the Mac's folder picker (through the bridge). The page
     shows the chosen path shortened with `~`.
  3. **Start syncing**: the page makes a sync key with the existing `createSyncKey` action and
     hands it to `hiveDesktop.saveKey`. The key is never shown.
  - Once set up: the folder, the workspace, the last run, **Sync now**, **Change folder**,
    **Stop syncing on this Mac** (revokes the key and clears it from the app; notes already in
    the hive stay). A held delete shows "47 notes are gone from your folder. Remove them from
    the hive too?" with **Remove** and **Keep for now**. The recent-runs list stays.
- **Browser version of Settings → Sync**: **Download for Mac** in place of the terminal command.
  Making and revoking keys stays.
- A one-time banner in the app after the first sign-in: "Sync a folder from this Mac — Set up".

## 2. The bridge

`window.hiveDesktop` (present only inside the app, only on the Hive Mind site):

| Call                 | Does                                                                    |
| -------------------- | ----------------------------------------------------------------------- |
| `chooseFolder()`     | Opens the Mac's folder picker; answers the chosen path, or null.        |
| `saveKey(key, wsId)` | Stores the key and the workspace; starts the first run.                 |
| `status()`           | The last run, the state (below), the folder, the workspace. No key.     |
| `syncNow()`          | Starts a run unless one is running.                                     |
| `confirmDeletes()`   | Starts a run with `sync_open_run(true)`: removes exactly the held list. |
| `stop()`             | Clears the key, the folder and the schedule.                            |
| `onStatus(cb)`       | Pushes state changes to the page.                                       |

States: `synced` (with time), `syncing` (with a count on long runs), `needs-you` (held delete),
`offline` (retries quietly), `folder-missing` (pauses; deletes nothing), `signed-out` (key
revoked or refused).

## 3. Security

The live website gets a door into the app, so the door is narrow.

- **Origin.** The bridge is exposed only when the page's origin is the configured site origin,
  and every call checks the sender frame's origin again in the main process. A subframe or any
  other origin gets nothing.
- **Isolation.** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`,
  `webSecurity: true`. No `remote`. The preload exposes only the calls above.
- **Navigation.** The window cannot navigate away from the site origin; `will-navigate` and
  `setWindowOpenHandler` send other links to the default browser. No new windows.
- **The key goes one way.** The page can hand a key in; no call gives it back.
- **Paths come from the picker.** The page cannot name a folder; `chooseFolder` is the only way
  a folder gets in.
- **Database limits unchanged.** The sync key keeps every rule it has: one workspace, its own
  vault prefix in storage, no sharing, deletes only behind the guard.
- **No secrets in the app.** The app ships the site URL and the publishable key only. The
  service-role key and the JWT secret never enter it.

## 4. Errors

Plain words in the Sync tab and the menu-bar icon: "Can't reach the hive. Will try again in 15
minutes." "Your folder is missing. Plug in the drive or choose it again." "This Mac was
disconnected. Set up sync again." Details go to a log file; **Help → Show log** opens it. No
stack traces in the UI.

## 5. Performance and data budget

- First paint: the website's own, plus app start-up.
- Status in the Sync tab and the menu-bar icon: read from the app, 0 server round-trips.
- Recent runs: the existing bounded `sync_runs` read the Sync tab already does.
- A sync run: the engine's existing batches, unchanged. Watch the first live run of about 14k
  items against the hosted statement timeout (about 8 s).

## 6. Testing

- Engine: the existing 58 tests, plus a test for the platform interface with a fake platform and
  for the path function with `\` input.
- Bridge: origin check refuses other origins and subframes; no call answers the key; `saveKey`
  refuses a malformed key; `chooseFolder` is the only source of a path.
- Web: the Sync tab's desktop and browser versions with a fake `hiveDesktop`.
- Packaged app: a smoke test that it starts, loads the site and exposes the bridge.
- By hand on Danijel's Mac: install the `.dmg`, sign in, sync the DRA vault, then add, edit,
  rename and delete one file each, and trip the delete guard on purpose.

## 7. Independent units and execution DAG

| Unit | What                                                              | Depends on |
| ---- | ----------------------------------------------------------------- | ---------- |
| a    | Engine platform interface, path function, esbuild bundle          | —          |
| b    | Electron shell: window, preload bridge, origin, security, tray    | —          |
| c    | Web Sync tab, desktop and browser versions, against a fake bridge | —          |
| d    | Wire the engine into the app (scheduler, states, bridge handlers) | a, b       |
| e    | Signing, notarizing, auto-update, release, Download link          | d, c       |

Batch 1: a, b, c in parallel. Batch 2: d. Batch 3: e. Critical path: b → d → e.

No migration. The existing sync key, `sync-session` and the `sync_*` functions cover the app.

## 8. Danijel does by hand

- In the Apple Developer account: a **Developer ID Application** certificate and an
  app-specific password (or an App Store Connect API key) for notarizing. These go into the
  release machine's Keychain or CI secrets, never into the repo or the chat.
- Later, for Windows: a code-signing account (e.g. Azure Trusted Signing).
