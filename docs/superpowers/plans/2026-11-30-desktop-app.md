# Hive Mind for Mac Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed Mac app that shows the hosted Hive Mind site in its own window and keeps one
folder synced into one workspace in the background, set up with a folder picker instead of a
terminal.

**Architecture:** An Electron shell (`desktop/`) loads the hosted site in a sandboxed window and
exposes a narrow `window.hiveDesktop` bridge to that origin only. The main process runs the
existing `sync/` engine (`now` + `runOnce`) on a 15-minute schedule, with the key held by
Electron `safeStorage`. The site's Settings → Sync tab shows a desktop version when the bridge
exists (choose folder, start, status, confirm held deletes, stop) and a **Download for Mac** link
when it does not.

**Tech Stack:** Electron 45.5.0, electron-builder 26.18.0, electron-updater 6.8.11, esbuild
0.28.2, Node `node:test` for desktop and engine tests, Vitest for web, TypeScript 5.9.

**Spec:** `docs/superpowers/specs/2026-11-30-desktop-app-design.md` (approved 2026-11-30).

## Global Constraints

- Data stays in the cloud database. No migration. The app uses the existing sync key,
  `sync-session` and the `sync_*` functions unchanged.
- One way: folder into the hive. The app never writes into the folder.
- Mac first. Code stays Windows-ready (no Mac-only call outside `main.ts` and `sync/src/mac.ts`).
- The bridge is exposed only to the configured site origin, and every IPC call re-checks that the
  sender is the window's main frame on that origin.
- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`.
- The window never leaves the site origin; other links open in the default browser; no new
  windows.
- No bridge call answers the key. The page can hand a key in; nothing gives it back.
- A folder path only ever comes from the Mac's folder picker in the main process. The page
  receives a display string (`~/…`) and never sends a path.
- The app ships only the site origin, the Supabase project URL and the publishable key. The
  service-role key and the JWT secret never enter `desktop/`.
- Key format: `/^hsync_[0-9a-f]{64}$/`.
- Schedule: every 15 minutes (900 000 ms), at start-up and on wake; never two runs at once.
- Log lines carry counts and fixed words only, never a path, a note's text or the key.
- Words shown to people are plain sentences, from the spec's Errors section, verbatim where the
  spec gives them.
- Engine tests (58) keep passing; `pnpm typecheck && pnpm lint && pnpm test && pnpm build` green.
- Commit identity `Danijel Jovanovic <info@synapse-solutions.ai>`; commit headers lower case, at
  most 100 characters; stage by explicit path; every commit ends with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Refinements of the spec (from reading the code)

1. **No path-conversion function.** `sync/src/walk.ts` already builds vault paths by joining
   `readdirSync` names with `/` and NFC-normalising them, so it never sees `\`. A conversion
   would corrupt Mac names that contain `\`. The spec's "path function with `\` input" test is
   replaced by a walk test asserting `/`-joined paths (Task 1).
2. **The platform interface is the existing `NowDeps`.** `now()` already takes every outside
   effect as a dependency. Task 1 moves `now` out of `cli.ts` (whose run-as-script guard breaks
   in a bundle) into `sync/src/now.ts`, moves `acquireLock` into `sync/src/lock.ts`, and adds
   `configAt(dir)`. `mac.ts` keeps the Keychain and launchd.
3. **The bridge contract lives in `web/src/settings/desktop.ts`** and `desktop/` imports it, the
   same direction as `sync/` importing `web/src/import/*`.
4. **Signing in inside the app is by password.** An emailed sign-in link opens the default
   browser and signs that in, not the app. Recorded as a known limit; a hand-off link is a later
   spec.
5. **One live key per workspace.** Making the app's key revokes the CLI's key for that workspace
   (existing rule). The How-to-test tells Danijel to run `node sync/src/cli.ts uninstall` first.
6. **The terminal command stays in the key dialog** (for development); the browser's Sync tab
   adds a **Download for Mac** link above the rows.
7. **Progress** comes from a new `progress` callback on `runOnce` that counts file uploads; notes
   are fast enough not to need one.
8. **Electron's binary is not downloaded on Netlify or CI.** `ELECTRON_SKIP_BINARY_DOWNLOAD=1`
   in `netlify.toml` and `.github/workflows/ci.yml`; desktop tests never import `electron`.

## Performance and data budget

- First paint: the hosted site's own; the app adds window start-up only.
- Sync tab status, menu-bar state, progress: read from the app over IPC, **0 server
  round-trips**. Pushed by `onStatus`, never polled.
- Recent runs: the existing bounded `sync_runs` read in `load-settings.ts`, unchanged.
- Making a key: one existing server action (`createSyncKey`) plus one `sync-session` call from
  the app to check it.
- A run: the engine's existing batches (`BATCH_NOTES` 50, `BATCH_BYTES` 990 000, `BATCH_FILES`
  200, `UPLOAD_BUDGET` 2 GB). Watch the first live run of about 14k items against the hosted
  statement timeout (about 8 s).

## File map

| File                                                                                                               | Responsibility                                    |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| `sync/src/lock.ts` (new)                                                                                           | `acquireLock`, moved from `mac.ts`                |
| `sync/src/now.ts` (new)                                                                                            | `now`, `NowDeps`, moved from `cli.ts`             |
| `sync/src/config.ts`                                                                                               | adds `configAt(dir)`                              |
| `sync/src/run.ts`                                                                                                  | adds `progress` to `RunOptions`                   |
| `web/src/settings/desktop.ts` (new)                                                                                | the bridge contract and `getDesktop()`            |
| `web/src/settings/DesktopSync.tsx` (new)                                                                           | the desktop block of the Sync tab                 |
| `web/src/settings/SyncTab.tsx`, `Settings.tsx`, `text.ts`                                                          | wiring, download link, words                      |
| `desktop/package.json`, `tsconfig.json`, `build.mjs`, `electron-builder.yml`, `build/entitlements.mac.plist` (new) | package, bundle, packaging                        |
| `desktop/src/site.ts`                                                                                              | origin, project URL, publishable key (build-time) |
| `desktop/src/origin.ts`                                                                                            | `sameOrigin`, `allowedSender`                     |
| `desktop/src/keystore.ts`                                                                                          | the encrypted key file                            |
| `desktop/src/display.ts`                                                                                           | `tildePath`                                       |
| `desktop/src/connect.ts`                                                                                           | checks and stores a key + folder                  |
| `desktop/src/status.ts`                                                                                            | outcome to `DesktopState`                         |
| `desktop/src/runner.ts`                                                                                            | one run through `now` with desktop deps           |
| `desktop/src/scheduler.ts`                                                                                         | 15-minute schedule, no overlap                    |
| `desktop/src/main.ts`, `preload.ts`, `tray.ts`                                                                     | Electron wiring (not unit-tested)                 |
| `desktop/test/*.test.ts`                                                                                           | node:test for every pure module                   |

---

### Task 1: Engine split for a second host

**Files:**

- Create: `sync/src/lock.ts`, `sync/src/now.ts`
- Modify: `sync/src/mac.ts` (remove `acquireLock`, re-export it), `sync/src/cli.ts` (import and
  re-export `now`/`NowDeps`), `sync/src/config.ts` (add `configAt`), `sync/src/run.ts` (add
  `progress`)
- Test: `sync/test/config.test.ts` (new), `sync/test/run.test.ts`, `sync/test/walk.test.ts`

**Interfaces:**

- Consumes: nothing new.
- Produces:
  - `sync/src/lock.ts`: `export function acquireLock(file: string): (() => void) | null`
  - `sync/src/now.ts`: `export type NowDeps` (unchanged shape) and
    `export async function now(confirmDeletes: boolean, d: NowDeps): Promise<number>`
    (no default deps; returns 2 not set up, 0 ok or skipped, 1 stopped).
  - `sync/src/config.ts`: `export function configAt(dir: string): ConfigStore` with
    `type ConfigStore = { paths: { dir: string; config: string; state: string; cache: string; lock: string }; loadConfig(): Config | null; saveConfig(c: Config): void; clearConfig(): void; loadState(): State; saveState(s: State): void }`
    (`clearConfig` removes `config.json` and `state.json`; `loadConfig` then answers null)
  - `RunOptions.progress?: (done: number, total: number) => void`

- [ ] **Step 1: Write the failing tests**

`sync/test/config.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configAt } from "../src/config.ts";

test("configAt keeps config and state under the given folder, private", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "cfg-")), "app");
  const c = configAt(dir);
  assert.equal(c.paths.config, join(dir, "config.json"));
  assert.equal(c.paths.cache, join(dir, "cache.json"));
  assert.equal(c.paths.lock, join(dir, "run.lock"));
  assert.equal(c.loadConfig(), null);
  assert.deepEqual(c.loadState(), { failuresInRow: 0, notified: [] });
  c.saveConfig({ url: "https://p.supabase.co", anonKey: "pk", folder: "/v" });
  assert.deepEqual(c.loadConfig(), {
    url: "https://p.supabase.co",
    anonKey: "pk",
    folder: "/v",
  });
  assert.equal(statSync(c.paths.config).mode & 0o777, 0o600);
  c.clearConfig();
  assert.equal(c.loadConfig(), null);
  assert.deepEqual(c.loadState(), { failuresInRow: 0, notified: [] });
});
```

Add to `sync/test/run.test.ts` (use the file's existing fake-store and temp-vault helpers; read
the top of the file for their names):

```ts
test("progress counts file uploads against the run's file total", async () => {
  // A vault with three non-note files and one note.
  // ...build it with the file's existing helper, e.g. vault({ "a.png": "1", "b.png": "2", "c.pdf": "3", "n.md": "# n" })
  const calls: [number, number][] = [];
  await runOnce({
    root,
    cachePath,
    store,
    confirmDeletes: false,
    progress: (done, total) => calls.push([done, total]),
  });
  assert.deepEqual(calls, [
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
});
```

Add to `sync/test/walk.test.ts`:

```ts
test("vault paths are joined with / at every depth", () => {
  // folder a/b/c.md under a temp root, built like the file's other tests
  const { entries } = walk(root, () => false);
  assert.deepEqual(
    entries.map((e) => e.path),
    ["a/b/c.md"],
  );
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test sync/test/config.test.ts sync/test/run.test.ts sync/test/walk.test.ts`
Expected: `configAt` is not exported; `progress` is never called. (The walk test may pass
already; it guards the refinement.)

- [ ] **Step 3: Implement**

`sync/src/config.ts`: wrap the existing read/write in `configAt(dir)` and keep the Mac exports:

```ts
export type ConfigStore = {
  paths: {
    dir: string;
    config: string;
    state: string;
    cache: string;
    lock: string;
  };
  loadConfig(): Config | null;
  saveConfig(c: Config): void;
  clearConfig(): void;
  loadState(): State;
  saveState(s: State): void;
};

export function configAt(dir: string): ConfigStore {
  const p = {
    dir,
    config: join(dir, "config.json"),
    state: join(dir, "state.json"),
    cache: join(dir, "cache.json"),
    lock: join(dir, "run.lock"),
  };
  return {
    paths: p,
    loadConfig: () => read<Config>(p.config),
    saveConfig: (c) => write(p.config, c),
    clearConfig: () => {
      rmSync(p.config, { force: true });
      rmSync(p.state, { force: true });
    },
    loadState: () => read<State>(p.state) ?? { failuresInRow: 0, notified: [] },
    saveState: (s) => write(p.state, s),
  };
}

const mac = configAt(
  join(homedir(), "Library", "Application Support", "hive-sync"),
);
export const paths = {
  ...mac.paths,
  log: join(homedir(), "Library", "Logs", "hive-sync.log"),
  agent: join(homedir(), "Library", "LaunchAgents", "ai.hive-mind.sync.plist"),
};
export const loadConfig = mac.loadConfig;
export const saveConfig = mac.saveConfig;
export const loadState = mac.loadState;
export const saveState = mac.saveState;
```

(`read` and `write` must be declared above `configAt`; add `rmSync` to the `node:fs` import.)

`sync/src/lock.ts`: move `acquireLock` verbatim from `mac.ts` with its imports
(`closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync`, `dirname`). In
`mac.ts` delete it and add `export { acquireLock } from "./lock.ts";`.

`sync/src/now.ts`: move `NowDeps` and `now` verbatim from `cli.ts`. Imports:
`import type { Config, loadConfig, loadState, saveState } from "./config.ts";` is not valid for
values used in `typeof`; use
`import type * as ConfigMod from "./config.ts";` and write `loadConfig: typeof ConfigMod.loadConfig`
(same for the others), `import type { Phrase } from "./mac.ts";`, `import type { Report } from "./run.ts";`,
`import { FolderMissing, KeyRefused, Unreachable } from "./store.ts";`. Type `notify` as
`(phrase: Phrase) => void`. Remove the default `d = realNowDeps`. `now.ts` must import no value
from `mac.ts` or `cli.ts`.

`sync/src/cli.ts`: delete the moved code, `import { now, type NowDeps } from "./now.ts";`,
`export { now, type NowDeps };`, and call `now(c.confirmDeletes, realNowDeps)` in `main`.

`sync/src/run.ts`: add `progress?: (done: number, total: number) => void;` to `RunOptions`. In
the file-upload section, compute the candidate list once,
`const toUpload = [...newPaths, ...plan.changed].filter((p) => !isNote(p));`, loop over it, keep
`let uploaded = 0;`, and right after `spent += e.size;` call
`o.progress?.(++uploaded, toUpload.length);`.

- [ ] **Step 4: Run the engine tests**

Run: `node --test "sync/test/*.test.ts" && pnpm --filter @hive-mind/sync typecheck`
Expected: all pass (58 + the new ones).

- [ ] **Step 5: Commit**

```bash
git add sync/src/lock.ts sync/src/now.ts sync/src/mac.ts sync/src/cli.ts sync/src/config.ts sync/src/run.ts sync/test/config.test.ts sync/test/run.test.ts sync/test/walk.test.ts
git commit -m "refactor(sync): split now, lock and config so a second host can run the engine"
```

---

### Task 2: The bridge contract and the desktop package's security core

**Files:**

- Create: `web/src/settings/desktop.ts`, `web/src/settings/desktop.test.ts`
- Create: `desktop/package.json`, `desktop/tsconfig.json`, `desktop/src/site.ts`,
  `desktop/src/origin.ts`, `desktop/src/keystore.ts`, `desktop/src/display.ts`,
  `desktop/test/origin.test.ts`, `desktop/test/keystore.test.ts`, `desktop/test/display.test.ts`
- Modify: `pnpm-workspace.yaml` (add `desktop`, and `onlyBuiltDependencies: [electron]` if the
  file does not already allow it), root `package.json` `test` script (add
  `node --test "desktop/test/*.test.ts"` after the sync tests), `netlify.toml` and
  `.github/workflows/ci.yml` (`ELECTRON_SKIP_BINARY_DOWNLOAD: "1"` in the build/job env)

**Interfaces:**

- Consumes: nothing.
- Produces:
  - `web/src/settings/desktop.ts`:

    ```ts
    export type DesktopState =
      | "idle"
      | "synced"
      | "syncing"
      | "needs-you"
      | "offline"
      | "folder-missing"
      | "signed-out"
      | "error";
    export type DesktopStatus = {
      state: DesktopState;
      folder: string | null; // display form, "~/…"
      workspaceId: string | null;
      lastAt: string | null; // ISO, last finished run
      held: number; // deletions held back on the last run
      progress: { done: number; total: number } | null;
    };
    export type SaveResult =
      "ok" | "no-folder" | "bad-key" | "refused" | "unreachable" | "not-stored";
    export interface HiveDesktop {
      version: 1;
      chooseFolder(): Promise<string | null>;
      saveKey(key: string, workspaceId: string): Promise<SaveResult>;
      status(): Promise<DesktopStatus>;
      syncNow(): Promise<void>;
      confirmDeletes(): Promise<void>;
      stop(): Promise<void>;
      onStatus(cb: (s: DesktopStatus) => void): () => void;
    }
    export const CHANNELS = {
      chooseFolder: "hive:choose-folder",
      saveKey: "hive:save-key",
      status: "hive:status",
      syncNow: "hive:sync-now",
      confirmDeletes: "hive:confirm-deletes",
      stop: "hive:stop",
      pushStatus: "hive:status-changed",
    } as const;
    export const IDLE: DesktopStatus;
    export function getDesktop(w?: unknown): HiveDesktop | null;
    ```

  - `desktop/src/origin.ts`: `sameOrigin(url: string, origin: string): boolean`,
    `allowedSender(frame: { url: string; isMain: boolean } | null, origin: string): boolean`,
    `checkSiteOrigin(raw: string): string` (throws unless `https:` or `http://localhost:<port>`).
  - `desktop/src/keystore.ts`: `type Crypt = { available(): boolean; encrypt(s: string): Buffer; decrypt(b: Buffer): string }`,
    `keyStore(file: string, crypt: Crypt): { read(): string | null; write(key: string): boolean; remove(): void }`.
  - `desktop/src/display.ts`: `tildePath(abs: string, home: string): string`.
  - `desktop/src/site.ts`: `SITE_ORIGIN`, `SUPABASE_URL`, `PUBLISHABLE_KEY` (strings from
    esbuild `define`).

- [ ] **Step 1: Write the failing tests**

`web/src/settings/desktop.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { getDesktop, IDLE } from "./desktop";

const fake = {
  version: 1,
  chooseFolder: async () => null,
  saveKey: async () => "ok",
  status: async () => IDLE,
  syncNow: async () => {},
  confirmDeletes: async () => {},
  stop: async () => {},
  onStatus: () => () => {},
};

describe("getDesktop", () => {
  it("answers the bridge when the window has a whole one", () => {
    expect(getDesktop({ hiveDesktop: fake })).toBe(fake);
  });
  it("answers null in a plain browser, for a partial bridge, or another version", () => {
    expect(getDesktop({})).toBeNull();
    expect(getDesktop(undefined)).toBeNull();
    expect(
      getDesktop({ hiveDesktop: { ...fake, stop: undefined } }),
    ).toBeNull();
    expect(getDesktop({ hiveDesktop: { ...fake, version: 2 } })).toBeNull();
  });
  it("IDLE is set up for nothing", () => {
    expect(IDLE).toEqual({
      state: "idle",
      folder: null,
      workspaceId: null,
      lastAt: null,
      held: 0,
      progress: null,
    });
  });
});
```

`desktop/test/origin.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedSender, checkSiteOrigin, sameOrigin } from "../src/origin.ts";

const SITE = "https://hive-mind-synapse.netlify.app";

test("sameOrigin matches scheme, host and port exactly", () => {
  assert.equal(sameOrigin(`${SITE}/settings?tab=sync`, SITE), true);
  assert.equal(
    sameOrigin("https://hive-mind-synapse.netlify.app.evil.com/", SITE),
    false,
  );
  assert.equal(
    sameOrigin("http://hive-mind-synapse.netlify.app/", SITE),
    false,
  );
  assert.equal(
    sameOrigin("https://x--hive-mind-synapse.netlify.app/", SITE),
    false,
  );
  assert.equal(sameOrigin("not a url", SITE), false);
  assert.equal(sameOrigin("file:///etc/passwd", SITE), false);
});

test("only the main frame on the site may call the bridge", () => {
  assert.equal(
    allowedSender({ url: `${SITE}/settings`, isMain: true }, SITE),
    true,
  );
  assert.equal(
    allowedSender({ url: `${SITE}/settings`, isMain: false }, SITE),
    false,
  );
  assert.equal(
    allowedSender({ url: "https://evil.com/", isMain: true }, SITE),
    false,
  );
  assert.equal(allowedSender(null, SITE), false);
});

test("the site origin must be https, or http on localhost", () => {
  assert.equal(checkSiteOrigin("https://hive-mind-synapse.netlify.app/"), SITE);
  assert.equal(
    checkSiteOrigin("http://localhost:3000"),
    "http://localhost:3000",
  );
  assert.throws(() => checkSiteOrigin("http://example.com"));
  assert.throws(() => checkSiteOrigin(""));
});
```

`desktop/test/keystore.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keyStore, type Crypt } from "../src/keystore.ts";

const KEY = `hsync_${"a1".repeat(32)}`;
const rot: Crypt = {
  available: () => true,
  encrypt: (s) => Buffer.from(s.split("").reverse().join(""), "utf8"),
  decrypt: (b) => b.toString("utf8").split("").reverse().join(""),
};
const file = () => join(mkdtempSync(join(tmpdir(), "ks-")), "key.bin");

test("a key goes in encrypted and comes back", () => {
  const f = file();
  const ks = keyStore(f, rot);
  assert.equal(ks.read(), null);
  assert.equal(ks.write(KEY), true);
  assert.equal(readFileSync(f, "utf8").includes(KEY), false);
  assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.equal(ks.read(), KEY);
  ks.remove();
  assert.equal(ks.read(), null);
});

test("a malformed key, or no encryption, is refused and nothing is written", () => {
  const f = file();
  assert.equal(keyStore(f, rot).write("hsync_short"), false);
  assert.equal(
    keyStore(f, { ...rot, available: () => false }).write(KEY),
    false,
  );
  assert.equal(keyStore(f, rot).read(), null);
});

test("a file that decrypts to something else reads as no key", () => {
  const f = file();
  const ks = keyStore(f, rot);
  ks.write(KEY);
  assert.equal(keyStore(f, { ...rot, decrypt: () => "junk" }).read(), null);
  assert.equal(
    keyStore(f, {
      ...rot,
      decrypt: () => {
        throw new Error("x");
      },
    }).read(),
    null,
  );
});
```

`desktop/test/display.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { tildePath } from "../src/display.ts";

test("a path under home is shown with ~", () => {
  assert.equal(
    tildePath("/Users/d/Dev/DRA Vault", "/Users/d"),
    "~/Dev/DRA Vault",
  );
  assert.equal(tildePath("/Users/d", "/Users/d"), "~");
  assert.equal(tildePath("/Users/dx/v", "/Users/d"), "/Users/dx/v");
  assert.equal(tildePath("/Volumes/Drive/v", "/Users/d"), "/Volumes/Drive/v");
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test "desktop/test/*.test.ts"; pnpm --filter @hive-mind/web exec vitest run src/settings/desktop.test.ts`
Expected: modules not found.

- [ ] **Step 3: Implement**

`web/src/settings/desktop.ts`: the types and `CHANNELS` above, plus:

```ts
// The Mac app's bridge, as the page sees it. It exists only inside the app, on this site; in a
// browser `getDesktop()` answers null. The bridge never answers a key and never takes a path:
// a folder is chosen in the Mac's own picker and comes back only as "~/…" for showing.
export const IDLE: DesktopStatus = {
  state: "idle",
  folder: null,
  workspaceId: null,
  lastAt: null,
  held: 0,
  progress: null,
};

const CALLS = [
  "chooseFolder",
  "saveKey",
  "status",
  "syncNow",
  "confirmDeletes",
  "stop",
  "onStatus",
] as const;

export function getDesktop(
  w: unknown = typeof window === "undefined" ? undefined : window,
): HiveDesktop | null {
  const d = (w as { hiveDesktop?: Record<string, unknown> } | undefined)
    ?.hiveDesktop;
  if (!d || d.version !== 1) return null;
  return CALLS.every((c) => typeof d[c] === "function")
    ? (d as unknown as HiveDesktop)
    : null;
}
```

`desktop/package.json`:

```json
{
  "name": "@hive-mind/desktop",
  "productName": "Hive Mind",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "dist/main.cjs",
  "engines": { "node": ">=23.6" },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "build": "node build.mjs",
    "start": "node build.mjs && electron .",
    "dist": "node build.mjs && electron-builder --mac --publish never",
    "release": "node build.mjs && electron-builder --mac --publish always"
  },
  "dependencies": { "electron-updater": "6.8.11" },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "electron": "45.5.0",
    "electron-builder": "26.18.0",
    "esbuild": "0.28.2",
    "typescript": "^5.9.3"
  }
}
```

(Task 2 adds only the `typecheck` script's needs; `build.mjs` arrives in Task 5. Until then set
`"build": "echo desktop build arrives with the shell"` so `pnpm -r build` stays green, and
replace it in Task 5.)

`desktop/tsconfig.json`: copy `sync/tsconfig.json` and set `"include": ["src", "test"]`,
`"types": ["node"]`, `"lib": ["ES2023", "DOM"]`.

`desktop/src/site.ts`:

```ts
// Fixed when the app is built (esbuild `define`): the site the window shows and the bridge
// trusts, and the public project address and publishable key the sync signs in with. Nothing
// secret is ever here.
declare const __HIVE_SITE_ORIGIN__: string;
declare const __HIVE_SUPABASE_URL__: string;
declare const __HIVE_PUBLISHABLE_KEY__: string;
export const SITE_ORIGIN = __HIVE_SITE_ORIGIN__;
export const SUPABASE_URL = __HIVE_SUPABASE_URL__;
export const PUBLISHABLE_KEY = __HIVE_PUBLISHABLE_KEY__;
```

`desktop/src/origin.ts`:

```ts
// The one place that decides whether a URL, or a frame calling the bridge, is the Hive Mind site.
export function sameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

export function allowedSender(
  frame: { url: string; isMain: boolean } | null,
  origin: string,
): boolean {
  return frame !== null && frame.isMain && sameOrigin(frame.url, origin);
}

export function checkSiteOrigin(raw: string): string {
  const u = new URL(raw); // throws on ""
  const local = u.protocol === "http:" && u.hostname === "localhost";
  if (u.protocol !== "https:" && !local) throw new Error("site must be https");
  return u.origin;
}
```

`desktop/src/keystore.ts`:

```ts
// The sync key on this Mac: encrypted by the system (Electron safeStorage, backed by the
// Keychain) and kept in one private file. Nothing here logs or answers the key to the page.
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

export type Crypt = {
  available(): boolean;
  encrypt(s: string): Buffer;
  decrypt(b: Buffer): string;
};
const KEY = /^hsync_[0-9a-f]{64}$/;

export function keyStore(file: string, crypt: Crypt) {
  return {
    read(): string | null {
      try {
        const key = crypt.decrypt(readFileSync(file));
        return KEY.test(key) ? key : null;
      } catch {
        return null;
      }
    },
    write(key: string): boolean {
      if (!KEY.test(key) || !crypt.available()) return false;
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, crypt.encrypt(key), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
      return this.read() === key;
    },
    remove(): void {
      rmSync(file, { force: true });
    },
  };
}
```

`desktop/src/display.ts`:

```ts
import { sep } from "node:path";
/** A folder as the page may show it: under home as "~/…", anything else as it is. */
export function tildePath(abs: string, home: string): string {
  if (abs === home) return "~";
  return abs.startsWith(home + sep) ? `~${abs.slice(home.length)}` : abs;
}
```

Workspace and CI wiring: add `- desktop` to `pnpm-workspace.yaml` `packages`; add
`onlyBuiltDependencies:\n  - electron` (merge with any existing list); in the root
`package.json` `test` script insert ` && node --test "desktop/test/*.test.ts"` after the sync
tests; in `netlify.toml` `[build.environment]` add `ELECTRON_SKIP_BINARY_DOWNLOAD = "1"`; in
`.github/workflows/ci.yml` add `env: ELECTRON_SKIP_BINARY_DOWNLOAD: "1"` at job level for every
job that runs `pnpm install`. Run `pnpm install` to update `pnpm-lock.yaml`.

- [ ] **Step 4: Run the tests and gates**

Run: `node --test "desktop/test/*.test.ts" && pnpm --filter @hive-mind/web exec vitest run src/settings/desktop.test.ts && pnpm typecheck && pnpm lint`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add web/src/settings/desktop.ts web/src/settings/desktop.test.ts desktop/package.json desktop/tsconfig.json desktop/src/site.ts desktop/src/origin.ts desktop/src/keystore.ts desktop/src/display.ts desktop/test/origin.test.ts desktop/test/keystore.test.ts desktop/test/display.test.ts pnpm-workspace.yaml package.json pnpm-lock.yaml netlify.toml .github/workflows/ci.yml
git commit -m "feat(desktop): bridge contract, origin check, encrypted key store"
```

---

### Task 3: The Sync tab's desktop and browser versions

**Files:**

- Create: `web/src/settings/DesktopSync.tsx`, `web/src/settings/DesktopSync.test.tsx`
- Modify: `web/src/settings/text.ts` (words), `web/src/settings/SyncTab.tsx` (render
  `DesktopSync` or the download line), `web/src/settings/Settings.tsx` (desktop start and stop
  handlers), `web/src/settings/settings.module.css` (only if a new class is needed; reuse
  `s.section`, `s.rows`, `s.item`, `s.confirm`, `s.secondary`, `s.note`, `s.meta` first)

Before UI work: load the `frontend-design` skill, read `docs/ui-concept.md`, and look at
`/dev/settings` (Sync tab) in the running dev server with a screenshot before and after
(memory: UI changes, look first).

**Interfaces:**

- Consumes: `HiveDesktop`, `DesktopStatus`, `SaveResult`, `getDesktop`, `IDLE` from Task 2.
- Produces: `DesktopSync` props:

  ```ts
  {
    desktop: HiveDesktop;
    workspaces: Workspace[];
    liveKeyFor: (workspaceId: string) => SyncKey | null;
    busy: boolean;
    onStart: (workspaceId: string) => void; // Settings makes the key and hands it in
    onStop: () => void; // Settings revokes the key and calls desktop.stop()
    message: string | null; // set by Settings after a start/stop
  }
  ```

Words for `text.ts` (verbatim):

```ts
export const DESKTOP_TITLE = "Sync a folder on this Mac";
export const DESKTOP_WORKSPACE = "Workspace";
export const DESKTOP_FOLDER = "Folder";
export const DESKTOP_CHOOSE = "Choose folder…";
export const DESKTOP_CHANGE = "Change folder";
export const DESKTOP_START = "Start syncing";
export const DESKTOP_REPLACES =
  "This replaces the workspace's current sync key.";
export const DESKTOP_SYNC_NOW = "Sync now";
export const DESKTOP_STOP = "Stop syncing on this Mac";
export const DESKTOP_STOP_ASIDE = "Notes already in the hive stay.";
export const DESKTOP_REMOVE = "Remove";
export const DESKTOP_KEEP_FOR_NOW = "Keep for now";
export const DESKTOP_DOWNLOAD = "Download Hive Mind for Mac";
export const DESKTOP_DOWNLOAD_URL =
  "https://github.com/Synapsekw/Hive_Mind/releases/latest";
export function desktopHeld(n: number): string {
  return `${n} ${n === 1 ? "note is" : "notes are"} gone from your folder. Remove ${n === 1 ? "it" : "them"} from the hive too?`;
}
export function desktopState(
  s: DesktopStatus,
  now: number = Date.now(),
): string {
  switch (s.state) {
    case "idle":
      return "Not syncing yet.";
    case "synced":
      return s.lastAt ? `Synced ${runWhen(s.lastAt, now)}.` : "Synced.";
    case "syncing":
      return s.progress
        ? `Syncing… uploading files ${s.progress.done.toLocaleString("en-US")} / ${s.progress.total.toLocaleString("en-US")}`
        : "Syncing…";
    case "needs-you":
      return desktopHeld(s.held);
    case "offline":
      return "Can't reach the hive. Will try again in 15 minutes.";
    case "folder-missing":
      return "Your folder is missing. Plug in the drive or choose it again.";
    case "signed-out":
      return "This Mac was disconnected. Set up sync again.";
    case "error":
      return "The last sync stopped. It will try again in 15 minutes.";
  }
}
export const DESKTOP_SAVE_FAILED: Record<Exclude<SaveResult, "ok">, string> = {
  "no-folder": "Choose a folder first.",
  "bad-key": "The key could not be made. Try again.",
  refused: "The hive refused the new key. Try again.",
  unreachable: "Can't reach the hive. Check the connection and try again.",
  "not-stored": "This Mac could not store the key safely.",
};
```

(If `runWhen` has a different signature, read it in `text.ts` and call it the way `SyncTab`
does. Add each new constant to any no-literals allow-list the `no-literals.test.ts` checks.)

- [ ] **Step 1: Write the failing tests**

`web/src/settings/DesktopSync.test.tsx` renders with `renderToStaticMarkup` (as
`web/src/shell/Loading.test.tsx` does) and checks words and buttons; `desktopState` and
`desktopHeld` are tested in `web/src/settings/sync.test.ts`:

```tsx
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DesktopSync } from "./DesktopSync";
import { IDLE, type HiveDesktop } from "./desktop";
import { fixtureSettings } from "./fixture";

const desktop = (over: Partial<HiveDesktop> = {}): HiveDesktop => ({
  version: 1,
  chooseFolder: async () => "~/Vault",
  saveKey: async () => "ok",
  status: async () => IDLE,
  syncNow: async () => {},
  confirmDeletes: async () => {},
  stop: async () => {},
  onStatus: () => () => {},
  ...over,
});
const ws = fixtureSettings().workspaces;
const html = (initial = IDLE) =>
  renderToStaticMarkup(
    <DesktopSync
      desktop={desktop()}
      initialStatus={initial}
      workspaces={ws}
      liveKeyFor={() => null}
      busy={false}
      onStart={() => {}}
      onStop={() => {}}
      message={null}
    />,
  );

describe("DesktopSync", () => {
  it("before setup: workspace, choose folder, start (disabled until a folder)", () => {
    const h = html();
    expect(h).toContain("Sync a folder on this Mac");
    expect(h).toContain("Choose folder…");
    expect(h).toMatch(/Start syncing<\/button>/);
    expect(h).toContain('aria-disabled="true"');
  });
  it("set up: folder, state, sync now, change, stop", () => {
    const h = html({
      ...IDLE,
      state: "synced",
      folder: "~/Vault",
      workspaceId: ws[0].id,
      lastAt: new Date().toISOString(),
    });
    expect(h).toContain("~/Vault");
    expect(h).toContain("Sync now");
    expect(h).toContain("Change folder");
    expect(h).toContain("Stop syncing on this Mac");
  });
  it("held deletes ask before removing", () => {
    const h = html({
      ...IDLE,
      state: "needs-you",
      held: 47,
      folder: "~/Vault",
      workspaceId: ws[0].id,
    });
    expect(h).toContain(
      "47 notes are gone from your folder. Remove them from the hive too?",
    );
    expect(h).toContain(">Remove<");
    expect(h).toContain("Keep for now");
  });
  it("never renders a key", () => {
    expect(html()).not.toMatch(/hsync_/);
  });
});
```

Add `initialStatus: DesktopStatus` to the props (used for the first render; `useEffect` then
calls `desktop.status()` and subscribes with `desktop.onStatus`, unsubscribing on unmount).

In `sync.test.ts` add:

```ts
it("desktop words", () => {
  expect(desktopHeld(1)).toBe(
    "1 note is gone from your folder. Remove it from the hive too?",
  );
  expect(desktopState({ ...IDLE, state: "offline" })).toBe(
    "Can't reach the hive. Will try again in 15 minutes.",
  );
  expect(
    desktopState({
      ...IDLE,
      state: "syncing",
      progress: { done: 1240, total: 12500 },
    }),
  ).toBe("Syncing… uploading files 1,240 / 12,500");
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm --filter @hive-mind/web exec vitest run src/settings`
Expected: `DesktopSync` and the new words are missing.

- [ ] **Step 3: Implement**

`DesktopSync.tsx` (client component):

- State: `status` (from `initialStatus`, then `desktop.status()` and `onStatus`), `picked`
  (display folder from `chooseFolder`, or null), `workspaceId` (first workspace by default; the
  set-up one once `status.workspaceId` is set).
- Not set up (`status.state === "idle"`): a `<select>` of workspaces labelled
  `DESKTOP_WORKSPACE` (shown only when there is more than one; otherwise the name as text), a
  `DESKTOP_FOLDER` row with the picked path or `DESKTOP_CHOOSE` button, a `DESKTOP_REPLACES`
  note when `liveKeyFor(workspaceId)` is not null, and `DESKTOP_START` (`s.confirm`,
  `aria-disabled` until `picked` is set or while `busy`) calling `onStart(workspaceId)`.
- Set up: the folder, `desktopState(status)` in an `aria-live="polite"` paragraph, buttons
  `DESKTOP_SYNC_NOW` (`desktop.syncNow()`), `DESKTOP_CHANGE` (`chooseFolder` then
  `onStart(status.workspaceId)` with the new folder picked), `DESKTOP_STOP` with
  `DESKTOP_STOP_ASIDE` (asks once in place, using the same confirm-after-500 ms pattern
  `SyncTab` uses, then `onStop()`).
- `needs-you`: the held sentence, `DESKTOP_REMOVE` (`desktop.confirmDeletes()`) and
  `DESKTOP_KEEP_FOR_NOW` (dismisses the box until the next status push).
- `message` from Settings shows under the block.

`SyncTab.tsx`: accept `desktop: HiveDesktop | null`, `desktopStatus: DesktopStatus`,
`onDesktopStart`, `onDesktopStop`, `desktopMessage`. Above the rows: if `desktop` render
`DesktopSync`, else a line `<a href={DESKTOP_DOWNLOAD_URL} className={s.secondary} target="_blank" rel="noopener noreferrer">{DESKTOP_DOWNLOAD}</a>`.

`Settings.tsx`:

- `const desktop = useMemo(() => getDesktop(), [])` must run after mount to avoid a hydration
  mismatch: hold it in `useState<HiveDesktop | null>(null)` and set it in `useEffect`.
- `startDesktop(workspaceId)`: same guard and busy handling as `makeSyncKey`, calls
  `actions.createSyncKey(workspaceId)`; on a token, `const r = await desktop.saveKey(answer.token, workspaceId)`;
  never calls `setFresh` (the key is never drawn); sets `desktopMessage` to `null` on `"ok"`
  (then `router.refresh()`), else to `DESKTOP_SAVE_FAILED[r]`. The token variable goes out of
  scope at the end of the function; it is not put in state.
- `stopDesktop()`: finds the live key for `desktopStatus.workspaceId`, calls
  `actions.revokeSyncKey(key.id)` (ignore a refusal: it may already be gone), then
  `desktop.stop()`, then `router.refresh()`.

- [ ] **Step 4: Run the tests, then look at it**

Run: `pnpm --filter @hive-mind/web test && pnpm typecheck && pnpm lint`
Expected: all pass. Then open `/dev/settings`, Sync tab, in a browser (download line) and with a
fake bridge injected in the console (`window.hiveDesktop = {...}` before the tab mounts, or a
`?desktop=fake` switch in `DevSettings` if one is simple to add there) and take screenshots of:
not set up, synced, syncing with progress, needs-you.

- [ ] **Step 5: Commit**

```bash
git add web/src/settings/DesktopSync.tsx web/src/settings/DesktopSync.test.tsx web/src/settings/text.ts web/src/settings/sync.test.ts web/src/settings/SyncTab.tsx web/src/settings/Settings.tsx
git commit -m "feat(settings): desktop sync block and a download link in the sync tab"
```

(Add `settings.module.css`, `no-literals.test.ts` or `DevSettings` files if changed.)

---

### Task 4: The app's sync core (runner, states, schedule, connect)

**Files:**

- Create: `desktop/src/status.ts`, `desktop/src/runner.ts`, `desktop/src/scheduler.ts`,
  `desktop/src/connect.ts`
- Test: `desktop/test/status.test.ts`, `desktop/test/runner.test.ts`,
  `desktop/test/scheduler.test.ts`, `desktop/test/connect.test.ts`

**Interfaces:**

- Consumes: `now`, `NowDeps` (`sync/src/now.ts`); `configAt`, `ConfigStore` (`sync/src/config.ts`);
  `acquireLock` (`sync/src/lock.ts`); `runOnce`, `Report` (`sync/src/run.ts`); `restStore`
  (`sync/src/rest-store.ts`); `syncSession` (`sync/src/session.ts`); `KeyRefused`,
  `FolderMissing`, `Unreachable` (`sync/src/store.ts`); `keyStore` (Task 2);
  `DesktopState`, `DesktopStatus`, `SaveResult` (`web/src/settings/desktop.ts`).
- Produces:
  - `status.ts`: `type Outcome = { kind: "not-set-up" } | { kind: "skipped" } | { kind: "ok"; report: Report } | { kind: "error"; error: unknown }`;
    `stateOf(o: Outcome, before: DesktopState): DesktopState`.
  - `runner.ts`: `type RunnerDeps = { config: ConfigStore; keys: { read(): string | null }; run: (o: { config: Config; key: string; confirmDeletes: boolean; cachePath: string; progress: (done: number, total: number) => void }) => Promise<Report>; log: (line: string) => void }`;
    `syncOnce(d: RunnerDeps, confirmDeletes: boolean, progress: (done: number, total: number) => void): Promise<Outcome>`;
    `realRun` (the default `run`: `runOnce` with `restStore(config, syncSession({...config, key}))`).
  - `scheduler.ts`: `createScheduler(o: { run: (confirm: boolean) => Promise<void>; everyMs: number; timers?: { set(fn: () => void, ms: number): unknown; clear(h: unknown): void } }): { start(): void; stop(): void; trigger(confirm?: boolean): Promise<void> }`.
  - `connect.ts`: `connect(d: { folder: string | null; key: string; workspaceId: string; url: string; anonKey: string; isDirectory(p: string): boolean; signIn(key: string): Promise<void>; keys: { write(k: string): boolean }; config: ConfigStore; saveWorkspace(id: string): void }): Promise<SaveResult>`.

- [ ] **Step 1: Write the failing tests**

`desktop/test/status.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { stateOf } from "../src/status.ts";
import {
  FolderMissing,
  KeyRefused,
  Unreachable,
} from "../../sync/src/store.ts";

const report = (held: number) =>
  ({
    counts: {
      added: 0,
      changed: 0,
      moved: 0,
      deleted: 0,
      skipped: 0,
      too_big: 0,
    },
    tooBig: [],
    refusedDeletes: held,
    failed: [],
    deferred: 0,
  }) as never;

test("each outcome has one state", () => {
  assert.equal(stateOf({ kind: "not-set-up" }, "synced"), "idle");
  assert.equal(stateOf({ kind: "skipped" }, "syncing"), "syncing");
  assert.equal(stateOf({ kind: "ok", report: report(0) }, "syncing"), "synced");
  assert.equal(
    stateOf({ kind: "ok", report: report(47) }, "syncing"),
    "needs-you",
  );
  assert.equal(
    stateOf({ kind: "error", error: new KeyRefused("x") }, "synced"),
    "signed-out",
  );
  assert.equal(
    stateOf({ kind: "error", error: new FolderMissing("x") }, "synced"),
    "folder-missing",
  );
  assert.equal(
    stateOf({ kind: "error", error: new Unreachable("x") }, "synced"),
    "offline",
  );
  assert.equal(
    stateOf({ kind: "error", error: new Error("x") }, "synced"),
    "error",
  );
});
```

(Use the real `Counts` fields from `sync/src/store.ts` in `report`, then drop the `as never`.)

`desktop/test/runner.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configAt } from "../../sync/src/config.ts";
import { Unreachable } from "../../sync/src/store.ts";
import { syncOnce, type RunnerDeps } from "../src/runner.ts";

const KEY = `hsync_${"b2".repeat(32)}`;
const okReport = {
  counts: {
    added: 1,
    changed: 0,
    moved: 0,
    deleted: 0,
    skipped: 0,
    too_big: 0,
  },
  tooBig: [],
  refusedDeletes: 0,
  failed: [],
  deferred: 0,
};
const deps = (
  over: Partial<RunnerDeps> = {},
): RunnerDeps & { lines: string[] } => {
  const config = configAt(mkdtempSync(join(tmpdir(), "run-")));
  config.saveConfig({
    url: "https://p.supabase.co",
    anonKey: "pk",
    folder: "/v",
  });
  const lines: string[] = [];
  return {
    config,
    keys: { read: () => KEY },
    run: async () => okReport as never,
    log: (l) => lines.push(l),
    lines,
    ...over,
  };
};

test("not set up without a key or a config", async () => {
  assert.deepEqual(
    await syncOnce(deps({ keys: { read: () => null } }), false, () => {}),
    { kind: "not-set-up" },
  );
});

test("a run passes confirm and progress through and answers its report", async () => {
  let seen: { confirmDeletes: boolean } | null = null;
  const d = deps({
    run: async (o) => {
      seen = o;
      o.progress(1, 1);
      return okReport as never;
    },
  });
  const ticks: number[] = [];
  const out = await syncOnce(d, true, (done) => ticks.push(done));
  assert.equal(out.kind, "ok");
  assert.equal(seen!.confirmDeletes, true);
  assert.deepEqual(ticks, [1]);
  assert.equal(d.config.loadState().last?.ok, true);
});

test("an error is answered, logged without a path, and counted", async () => {
  const d = deps({
    run: async () => {
      throw new Unreachable("sync-session could not be reached");
    },
  });
  const out = await syncOnce(d, false, () => {});
  assert.equal(out.kind, "error");
  assert.ok(out.kind === "error" && out.error instanceof Unreachable);
  assert.equal(d.config.loadState().failuresInRow, 1);
  assert.ok(d.lines.every((l) => !l.includes("/v")));
});

test("a second run while one holds the lock is skipped", async () => {
  const d = deps();
  let release!: () => void;
  const first = syncOnce(
    {
      ...d,
      run: () => new Promise((r) => (release = () => r(okReport as never))),
    },
    false,
    () => {},
  );
  assert.deepEqual(await syncOnce(d, false, () => {}), { kind: "skipped" });
  release();
  assert.equal((await first).kind, "ok");
});
```

`desktop/test/scheduler.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createScheduler } from "../src/scheduler.ts";

const fakeTimers = () => {
  const fns: (() => void)[] = [];
  return {
    fns,
    set: (fn: () => void) => (fns.push(fn), fns.length),
    clear: () => {
      fns.length = 0;
    },
  };
};

test("start runs once now and then on every tick", async () => {
  const calls: boolean[] = [];
  const t = fakeTimers();
  const s = createScheduler({
    run: async (c) => {
      calls.push(c);
    },
    everyMs: 900_000,
    timers: t,
  });
  s.start();
  await new Promise((r) => setImmediate(r));
  t.fns[0]();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, [false, false]);
  s.stop();
  assert.equal(t.fns.length, 0);
});

test("a trigger during a run waits and runs once more; a confirm is not lost", async () => {
  const calls: boolean[] = [];
  let finish!: () => void;
  const s = createScheduler({
    run: (c) => {
      calls.push(c);
      return calls.length === 1
        ? new Promise<void>((r) => (finish = r))
        : Promise.resolve();
    },
    everyMs: 900_000,
    timers: fakeTimers(),
  });
  const a = s.trigger();
  const b = s.trigger(true);
  const c = s.trigger();
  finish();
  await Promise.all([a, b, c]);
  assert.deepEqual(calls, [false, true]);
});
```

`desktop/test/connect.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configAt } from "../../sync/src/config.ts";
import { KeyRefused, Unreachable } from "../../sync/src/store.ts";
import { connect } from "../src/connect.ts";

const KEY = `hsync_${"c3".repeat(32)}`;
const base = () => {
  const config = configAt(mkdtempSync(join(tmpdir(), "con-")));
  const stored: string[] = [];
  const ws: string[] = [];
  return {
    stored,
    ws,
    config,
    d: {
      folder: "/Users/d/Vault",
      key: KEY,
      workspaceId: "w1",
      url: "https://p.supabase.co",
      anonKey: "pk",
      isDirectory: () => true,
      signIn: async () => {},
      keys: { write: (k: string) => (stored.push(k), true) },
      config,
      saveWorkspace: (id: string) => ws.push(id),
    },
  };
};

test("a checked key and folder are stored, config written", async () => {
  const b = base();
  assert.equal(await connect(b.d), "ok");
  assert.deepEqual(b.stored, [KEY]);
  assert.deepEqual(b.ws, ["w1"]);
  assert.deepEqual(b.config.loadConfig(), {
    url: "https://p.supabase.co",
    anonKey: "pk",
    folder: "/Users/d/Vault",
  });
});

test("nothing is stored unless every check passes", async () => {
  for (const [over, want] of [
    [{ folder: null }, "no-folder"],
    [{ isDirectory: () => false }, "no-folder"],
    [{ key: "hsync_nope" }, "bad-key"],
    [
      {
        signIn: async () => {
          throw new KeyRefused("x");
        },
      },
      "refused",
    ],
    [
      {
        signIn: async () => {
          throw new Unreachable("x");
        },
      },
      "unreachable",
    ],
    [{ keys: { write: () => false } }, "not-stored"],
  ] as const) {
    const b = base();
    assert.equal(await connect({ ...b.d, ...over } as never), want);
    assert.equal(b.config.loadConfig(), null);
  }
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test "desktop/test/*.test.ts"`
Expected: the four modules are missing.

- [ ] **Step 3: Implement**

`desktop/src/status.ts`:

```ts
import type { Report } from "../../sync/src/run.ts";
import {
  FolderMissing,
  KeyRefused,
  Unreachable,
} from "../../sync/src/store.ts";
import type { DesktopState } from "../../web/src/settings/desktop.ts";

export type Outcome =
  | { kind: "not-set-up" }
  | { kind: "skipped" }
  | { kind: "ok"; report: Report }
  | { kind: "error"; error: unknown };

export function stateOf(o: Outcome, before: DesktopState): DesktopState {
  if (o.kind === "not-set-up") return "idle";
  if (o.kind === "skipped") return before;
  if (o.kind === "ok")
    return o.report.refusedDeletes > 0 ? "needs-you" : "synced";
  if (o.error instanceof KeyRefused) return "signed-out";
  if (o.error instanceof FolderMissing) return "folder-missing";
  if (o.error instanceof Unreachable) return "offline";
  return "error";
}
```

`desktop/src/runner.ts`:

```ts
// One run of the engine for the app: `now` with the app's own config folder, key store, lock and
// log. The app shows state in its window and menu bar, so `now`'s notifications are dropped.
import { acquireLock } from "../../sync/src/lock.ts";
import { now } from "../../sync/src/now.ts";
import type { Config, ConfigStore } from "../../sync/src/config.ts";
import { restStore } from "../../sync/src/rest-store.ts";
import { runOnce, type Report } from "../../sync/src/run.ts";
import { syncSession } from "../../sync/src/session.ts";
import type { Outcome } from "./status.ts";

export type RunnerDeps = {
  config: ConfigStore;
  keys: { read(): string | null };
  run: (o: {
    config: Config;
    key: string;
    confirmDeletes: boolean;
    cachePath: string;
    progress: (done: number, total: number) => void;
  }) => Promise<Report>;
  log: (line: string) => void;
};

export const realRun: RunnerDeps["run"] = ({
  config,
  key,
  confirmDeletes,
  cachePath,
  progress,
}) =>
  runOnce({
    root: config.folder,
    cachePath,
    store: restStore(config, syncSession({ ...config, key })),
    confirmDeletes,
    progress,
  });

export async function syncOnce(
  d: RunnerDeps,
  confirmDeletes: boolean,
  progress: (done: number, total: number) => void,
): Promise<Outcome> {
  let ran: Outcome | null = null;
  const code = await now(confirmDeletes, {
    loadConfig: d.config.loadConfig,
    loadState: d.config.loadState,
    saveState: d.config.saveState,
    keychainRead: () => d.keys.read(),
    acquireLock: () => acquireLock(d.config.paths.lock),
    run: async (o) => {
      try {
        const report = await d.run({
          ...o,
          cachePath: d.config.paths.cache,
          progress,
        });
        ran = { kind: "ok", report };
        return report;
      } catch (error) {
        ran = { kind: "error", error };
        throw error;
      }
    },
    notify: () => {},
    log: d.log,
  });
  if (ran) return ran;
  return code === 2 ? { kind: "not-set-up" } : { kind: "skipped" };
}
```

`desktop/src/scheduler.ts`:

```ts
// Runs the sync now, on every tick, and on demand, never two at once. A trigger during a run is
// kept and run once after it; a confirm asked for during a run is not lost.
export function createScheduler(o: {
  run: (confirm: boolean) => Promise<void>;
  everyMs: number;
  timers?: {
    set(fn: () => void, ms: number): unknown;
    clear(h: unknown): void;
  };
}) {
  const timers = o.timers ?? {
    set: (fn: () => void, ms: number) => setInterval(fn, ms),
    clear: (h: unknown) => clearInterval(h as NodeJS.Timeout),
  };
  let handle: unknown = null;
  let running: Promise<void> | null = null;
  let again: { confirm: boolean } | null = null;
  let after: Promise<void> | null = null;

  const go = (confirm: boolean): Promise<void> => {
    running = o
      .run(confirm)
      .catch(() => {})
      .finally(() => {
        running = null;
      });
    return running;
  };

  function trigger(confirm = false): Promise<void> {
    if (!running) return go(confirm);
    again = { confirm: (again?.confirm ?? false) || confirm };
    after ??= running.then(() => {
      const next = again!;
      again = null;
      after = null;
      return go(next.confirm);
    });
    return after;
  }

  return {
    start() {
      if (handle !== null) return;
      handle = timers.set(() => void trigger(), o.everyMs);
      void trigger();
    },
    stop() {
      if (handle !== null) timers.clear(handle);
      handle = null;
    },
    trigger,
  };
}
```

`desktop/src/connect.ts`:

```ts
// Sets this Mac up for one workspace: the folder must exist, the key must be well formed and
// accepted by the hive, and only then is anything stored. A failure leaves the old setup as it was.
import type { ConfigStore } from "../../sync/src/config.ts";
import { KeyRefused } from "../../sync/src/store.ts";
import type { SaveResult } from "../../web/src/settings/desktop.ts";

const KEY = /^hsync_[0-9a-f]{64}$/;

export async function connect(d: {
  folder: string | null;
  key: string;
  workspaceId: string;
  url: string;
  anonKey: string;
  isDirectory(p: string): boolean;
  signIn(key: string): Promise<void>;
  keys: { write(k: string): boolean };
  config: ConfigStore;
  saveWorkspace(id: string): void;
}): Promise<SaveResult> {
  if (!d.folder || !d.isDirectory(d.folder)) return "no-folder";
  if (!KEY.test(d.key)) return "bad-key";
  try {
    await d.signIn(d.key);
  } catch (e) {
    return e instanceof KeyRefused ? "refused" : "unreachable";
  }
  if (!d.keys.write(d.key)) return "not-stored";
  d.config.saveConfig({ url: d.url, anonKey: d.anonKey, folder: d.folder });
  d.config.saveState({ failuresInRow: 0, notified: [] });
  d.saveWorkspace(d.workspaceId);
  return "ok";
}
```

- [ ] **Step 4: Run the tests**

Run: `node --test "desktop/test/*.test.ts" && pnpm --filter @hive-mind/desktop typecheck`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add desktop/src/status.ts desktop/src/runner.ts desktop/src/scheduler.ts desktop/src/connect.ts desktop/test/status.test.ts desktop/test/runner.test.ts desktop/test/scheduler.test.ts desktop/test/connect.test.ts
git commit -m "feat(desktop): run the sync engine on a schedule with app states and a checked setup"
```

---

### Task 5: The Electron shell (window, bridge, menu bar, build)

**Files:**

- Create: `desktop/src/main.ts`, `desktop/src/preload.ts`, `desktop/src/tray.ts`,
  `desktop/build.mjs`, `desktop/test/bundle.test.ts`
- Modify: `desktop/package.json` (`build` script to `node build.mjs`), `.gitignore` (add
  `desktop/dist/`, `desktop/release/`)

**Interfaces:**

- Consumes: everything from Tasks 2 and 4; `CHANNELS`, `IDLE` from `web/src/settings/desktop.ts`.
- Produces: `desktop/dist/main.cjs`, `desktop/dist/preload.cjs` (bundles); a runnable app with
  `pnpm --filter @hive-mind/desktop start`.

- [ ] **Step 1: Write the failing test**

`desktop/test/bundle.test.ts` builds the bundles and checks the security settings and that no
secret or Node-only code reaches the preload:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("..", import.meta.url));
execFileSync(process.execPath, ["build.mjs"], {
  cwd: dir,
  env: {
    ...process.env,
    HIVE_SITE_URL: "https://hive-mind-synapse.netlify.app",
    HIVE_SUPABASE_URL: "https://p.supabase.co",
    HIVE_PUBLISHABLE_KEY: "sb_publishable_test",
  },
});
const main = readFileSync(`${dir}/dist/main.cjs`, "utf8");
const preload = readFileSync(`${dir}/dist/preload.cjs`, "utf8");

test("the window is isolated and sandboxed", () => {
  assert.match(main, /contextIsolation:\s*!0|contextIsolation:\s*true/);
  assert.match(main, /sandbox:\s*!0|sandbox:\s*true/);
  assert.match(main, /nodeIntegration:\s*!1|nodeIntegration:\s*false/);
});

test("the preload only exposes the bridge, only on the site", () => {
  assert.ok(preload.includes("https://hive-mind-synapse.netlify.app"));
  assert.ok(preload.includes("hiveDesktop"));
  assert.ok(!/require\(["']node:/.test(preload));
});

test("no secret names are in the app", () => {
  for (const f of [main, preload]) {
    assert.ok(!/service_role|SUPABASE_SERVICE|JWT_SECRET/i.test(f));
  }
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test desktop/test/bundle.test.ts`
Expected: `build.mjs` missing.

- [ ] **Step 3: Implement**

`desktop/build.mjs`:

```js
// Bundles the main process and the preload. The site origin, project address and publishable
// key are fixed here from the environment; nothing secret is read.
import { build } from "esbuild";
import { checkSiteOrigin } from "./src/origin.ts";

const need = (k) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not set`);
  return v;
};
const define = {
  __HIVE_SITE_ORIGIN__: JSON.stringify(checkSiteOrigin(need("HIVE_SITE_URL"))),
  __HIVE_SUPABASE_URL__: JSON.stringify(need("HIVE_SUPABASE_URL")),
  __HIVE_PUBLISHABLE_KEY__: JSON.stringify(need("HIVE_PUBLISHABLE_KEY")),
};
const common = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  define,
  external: ["electron"],
  logLevel: "warning",
};
await build({
  ...common,
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.cjs",
  external: ["electron", "electron-updater"],
});
await build({
  ...common,
  entryPoints: ["src/preload.ts"],
  outfile: "dist/preload.cjs",
});
```

(Node 23.6+ runs `build.mjs` importing `origin.ts` directly. Root `pnpm build` runs this, so
the root build needs the three variables: in `desktop/package.json` make `build` default them
for a non-release build, e.g. `"build": "HIVE_SITE_URL=${HIVE_SITE_URL:-https://hive-mind-synapse.netlify.app} HIVE_SUPABASE_URL=${HIVE_SUPABASE_URL:-https://tokyttkztrkjvkaksdnh.supabase.co} HIVE_PUBLISHABLE_KEY=${HIVE_PUBLISHABLE_KEY:-sb_publishable_build_only} node build.mjs"`.
The release build sets the real publishable key from `web/.env.local`'s
`NEXT_PUBLIC_SUPABASE_ANON_KEY` value, which is public.)

`desktop/src/preload.ts`:

```ts
// The bridge, and nothing else, for the Hive Mind site only. Every call is checked again in the
// main process. No call answers the key; no call takes a path.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { CHANNELS } from "../../web/src/settings/desktop.ts";
import type { DesktopStatus } from "../../web/src/settings/desktop.ts";
import { SITE_ORIGIN } from "./site.ts";

if (window.location.origin === SITE_ORIGIN) {
  contextBridge.exposeInMainWorld("hiveDesktop", {
    version: 1,
    chooseFolder: () => ipcRenderer.invoke(CHANNELS.chooseFolder),
    saveKey: (key: unknown, workspaceId: unknown) =>
      ipcRenderer.invoke(CHANNELS.saveKey, String(key), String(workspaceId)),
    status: () => ipcRenderer.invoke(CHANNELS.status),
    syncNow: () => ipcRenderer.invoke(CHANNELS.syncNow),
    confirmDeletes: () => ipcRenderer.invoke(CHANNELS.confirmDeletes),
    stop: () => ipcRenderer.invoke(CHANNELS.stop),
    onStatus: (cb: (s: DesktopStatus) => void) => {
      const h = (_e: IpcRendererEvent, s: DesktopStatus) => cb(s);
      ipcRenderer.on(CHANNELS.pushStatus, h);
      return () => ipcRenderer.removeListener(CHANNELS.pushStatus, h);
    },
  });
}
```

(The preload must import only `electron` and type-only or pure-constant modules: `CHANNELS` is a
plain object, which esbuild inlines.)

`desktop/src/tray.ts`: a `Tray` with a template icon (`desktop/build/trayTemplate.png`, 16×16 and
`@2x`, black on transparent; draw a simple hexagon) whose title or tooltip is the state line
(`desktopState` from `web/src/settings/text.ts`) and whose menu is: the state line (disabled),
**Sync now**, **Open Hive Mind**, separator, **Quit Hive Mind**. When the state is
`needs-you`, **Open Hive Mind** loads `${SITE_ORIGIN}/settings?tab=sync` (check the real query
name for the Sync tab in `web/src/settings/tabs.ts`).

`desktop/src/main.ts` (outline with the security-relevant code in full):

```ts
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  powerMonitor,
  safeStorage,
  shell,
  type IpcMainInvokeEvent,
} from "electron";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { autoUpdater } from "electron-updater";
import { configAt } from "../../sync/src/config.ts";
import { syncSession } from "../../sync/src/session.ts";
import {
  CHANNELS,
  IDLE,
  type DesktopStatus,
} from "../../web/src/settings/desktop.ts";
import { connect } from "./connect.ts";
import { tildePath } from "./display.ts";
import { keyStore } from "./keystore.ts";
import { allowedSender, sameOrigin } from "./origin.ts";
import { realRun, syncOnce } from "./runner.ts";
import { createScheduler } from "./scheduler.ts";
import { PUBLISHABLE_KEY, SITE_ORIGIN, SUPABASE_URL } from "./site.ts";
import { stateOf } from "./status.ts";
import { makeTray } from "./tray.ts";

if (!app.requestSingleInstanceLock()) app.quit();

const data = app.getPath("userData");
const config = configAt(join(data, "sync"));
const keys = keyStore(join(data, "sync", "key.bin"), {
  available: () => safeStorage.isEncryptionAvailable(),
  encrypt: (s) => safeStorage.encryptString(s),
  decrypt: (b) => safeStorage.decryptString(b),
});
const logFile = join(app.getPath("logs"), "sync.log");
const log = (line: string) => {
  mkdirSync(app.getPath("logs"), { recursive: true });
  appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`);
};
const workspaceFile = join(data, "sync", "workspace.json");
const readWorkspace = (): string | null => {
  try {
    return JSON.parse(readFileSync(workspaceFile, "utf8")).id ?? null;
  } catch {
    return null;
  }
};

let win: BrowserWindow | null = null;
let picked: string | null = null; // the folder from the picker, held here, never sent by the page
let status: DesktopStatus = IDLE;

function setStatus(next: Partial<DesktopStatus>) {
  status = { ...status, ...next };
  win?.webContents.send(CHANNELS.pushStatus, status);
  tray?.update(status);
}

function setUpStatus(): Partial<DesktopStatus> {
  const c = config.loadConfig();
  const st = config.loadState();
  if (!c || !keys.read()) return { ...IDLE };
  return {
    folder: tildePath(c.folder, homedir()),
    workspaceId: readWorkspace(),
    lastAt: st.last?.at ?? null,
    held: st.last?.refused ?? 0,
    state:
      status.state === "idle"
        ? st.last
          ? st.last.refused > 0
            ? "needs-you"
            : "synced"
          : "syncing"
        : status.state,
  };
}

const scheduler = createScheduler({
  everyMs: 900_000,
  run: async (confirm) => {
    if (!config.loadConfig() || !keys.read()) return setStatus({ ...IDLE });
    const before = status.state;
    setStatus({ state: "syncing", progress: null });
    const out = await syncOnce(
      { config, keys, run: realRun, log },
      confirm,
      (done, total) => setStatus({ progress: { done, total } }),
    );
    setStatus({
      ...setUpStatus(),
      state: stateOf(out, before),
      progress: null,
    });
  },
});

/** Every bridge call goes through here: the main frame of the window, on the site. */
function guard<A extends unknown[], R>(fn: (...a: A) => R) {
  return (e: IpcMainInvokeEvent, ...a: A): R => {
    const f = e.senderFrame;
    const ok =
      win !== null &&
      e.sender === win.webContents &&
      allowedSender(
        f ? { url: f.url, isMain: f === win.webContents.mainFrame } : null,
        SITE_ORIGIN,
      );
    if (!ok) throw new Error("not allowed");
    return fn(...a);
  };
}

ipcMain.handle(
  CHANNELS.chooseFolder,
  guard(async () => {
    const r = await dialog.showOpenDialog(win!, {
      properties: ["openDirectory"],
    });
    picked = r.canceled ? null : (r.filePaths[0] ?? null);
    return picked ? tildePath(picked, homedir()) : null;
  }),
);
ipcMain.handle(
  CHANNELS.saveKey,
  guard(async (key: string, workspaceId: string) => {
    const folder = picked ?? config.loadConfig()?.folder ?? null; // Change folder reuses the setup's
    const r = await connect({
      folder,
      key,
      workspaceId,
      url: SUPABASE_URL,
      anonKey: PUBLISHABLE_KEY,
      isDirectory: (p) => {
        try {
          return statSync(p).isDirectory();
        } catch {
          return false;
        }
      },
      signIn: async (k) => {
        await syncSession({
          url: SUPABASE_URL,
          anonKey: PUBLISHABLE_KEY,
          key: k,
        }).token();
      },
      keys,
      config,
      saveWorkspace: (id) =>
        writeFileSync(workspaceFile, JSON.stringify({ id }), { mode: 0o600 }),
    });
    if (r === "ok") {
      picked = null;
      setStatus(setUpStatus());
      scheduler.start();
      void scheduler.trigger();
    }
    return r;
  }),
);
ipcMain.handle(
  CHANNELS.status,
  guard(() => ({ ...status, ...setUpStatus(), state: status.state })),
);
ipcMain.handle(
  CHANNELS.syncNow,
  guard(() => {
    void scheduler.trigger();
  }),
);
ipcMain.handle(
  CHANNELS.confirmDeletes,
  guard(() => {
    void scheduler.trigger(true);
  }),
);
ipcMain.handle(
  CHANNELS.stop,
  guard(() => {
    scheduler.stop();
    keys.remove();
    config.clearConfig();
    rmSync(workspaceFile, { force: true });
    setStatus({ ...IDLE });
  }),
);

function openWindow(path = "/") {
  if (win) {
    win.loadURL(`${SITE_ORIGIN}${path}`);
    win.show();
    return;
  }
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    title: "Hive Mind",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!sameOrigin(url, SITE_ORIGIN)) {
      e.preventDefault();
      if (url.startsWith("https://")) void shell.openExternal(url);
    }
  });
  win.webContents.on("will-redirect", (e, url) => {
    if (!sameOrigin(url, SITE_ORIGIN)) e.preventDefault();
  });
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) =>
    cb(false),
  );
  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win?.hide();
    }
  });
  win.once("ready-to-show", () => win?.show());
  void win.loadURL(`${SITE_ORIGIN}${path}`);
}

let quitting = false;
let tray: ReturnType<typeof makeTray> | null = null;
app.on("before-quit", () => {
  quitting = true;
});
app.on("second-instance", () => openWindow());
app.on("activate", () => openWindow());
app.whenReady().then(() => {
  app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true });
  tray = makeTray({
    onSyncNow: () => void scheduler.trigger(),
    onOpen: (p) => openWindow(p),
    onQuit: () => app.quit(),
  });
  status = { ...IDLE, ...setUpStatus() };
  openWindow();
  if (config.loadConfig() && keys.read()) scheduler.start();
  powerMonitor.on("resume", () => void scheduler.trigger());
  if (app.isPackaged)
    void autoUpdater
      .checkForUpdatesAndNotify()
      .catch(() => log("update check failed"));
});
```

The guard must also run for `status`. Keep every log line to fixed words.

- [ ] **Step 4: Run the test, then launch the app by hand**

Run: `node --test desktop/test/bundle.test.ts && pnpm --filter @hive-mind/desktop typecheck && pnpm build`
Expected: pass. Then `HIVE_SITE_URL=http://localhost:3000 pnpm --filter @hive-mind/desktop start`
with `pnpm dev:web` running and the local Supabase stack up: the window shows the local site;
in DevTools console on the page `typeof window.hiveDesktop === "object"`; on any other origin
(type `location.href = "https://example.com"` in the console) the window does not navigate and
the default browser opens instead. Take a screenshot of the window and the menu-bar menu.

- [ ] **Step 5: Commit**

```bash
git add desktop/src/main.ts desktop/src/preload.ts desktop/src/tray.ts desktop/build.mjs desktop/build/trayTemplate.png desktop/build/trayTemplate@2x.png desktop/test/bundle.test.ts desktop/package.json .gitignore
git commit -m "feat(desktop): electron shell with a locked window, the site-only bridge and the menu bar"
```

---

### Task 6: Signing, notarizing, updates, release docs

**Files:**

- Create: `desktop/electron-builder.yml`, `desktop/build/entitlements.mac.plist`,
  `desktop/build/icon.icns` (from `web/public` brand mark at 1024 px; use `iconutil`),
  `desktop/README.md`
- Modify: `docs/hosted-db-bringup.md` (a "Mac app" section: how to build a release),
  `sync/README.md` (point people to the app; the CLI is for development)

**Interfaces:**

- Consumes: Task 5's bundles.
- Produces: `pnpm --filter @hive-mind/desktop dist` makes `desktop/release/Hive Mind-<v>-universal.dmg`;
  `release` publishes it to GitHub releases with `latest-mac.yml` for updates.

- [ ] **Step 1: Write the failing check**

Add to `desktop/test/bundle.test.ts`:

```ts
test("the release config signs, notarizes and publishes to this repo", () => {
  const yml = readFileSync(`${dir}/electron-builder.yml`, "utf8");
  assert.match(yml, /appId:\s*ai\.synapse\.hive-mind/);
  assert.match(yml, /hardenedRuntime:\s*true/);
  assert.match(yml, /notarize:\s*true/);
  assert.match(yml, /provider:\s*github/);
  assert.match(yml, /owner:\s*Synapsekw/);
  assert.match(yml, /repo:\s*Hive_Mind/);
  assert.match(yml, /target:[\s\S]*dmg[\s\S]*zip/);
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test desktop/test/bundle.test.ts`
Expected: no `electron-builder.yml`.

- [ ] **Step 3: Implement**

`desktop/electron-builder.yml`:

```yaml
appId: ai.synapse.hive-mind
productName: Hive Mind
directories:
  output: release
  buildResources: build
files:
  - dist/**
  - package.json
mac:
  category: public.app-category.productivity
  target:
    - target: dmg
      arch: [universal]
    - target: zip
      arch: [universal]
  hardenedRuntime: true
  gatekeeperAssess: false
  entitlements: build/entitlements.mac.plist
  entitlementsInherit: build/entitlements.mac.plist
  notarize: true
  icon: build/icon.icns
dmg:
  title: Hive Mind
publish:
  provider: github
  owner: Synapsekw
  repo: Hive_Mind
  releaseType: release
```

(The `zip` target is what `electron-updater` uses on Mac.)

`desktop/build/entitlements.mac.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.cs.allow-jit</key>
  <true/>
  <key>com.apple.security.network.client</key>
  <true/>
  <key>com.apple.security.files.user-selected.read-only</key>
  <true/>
</dict>
</plist>
```

`desktop/README.md`: what the app is; development (`HIVE_SITE_URL=http://localhost:3000 pnpm --filter @hive-mind/desktop start`);
release steps for Danijel:

1. In Xcode → Settings → Accounts (or the Apple Developer site), create a **Developer ID
   Application** certificate; it lands in the login Keychain.
2. For notarizing, set in the shell (never in a file in the repo): `APPLE_ID`,
   `APPLE_APP_SPECIFIC_PASSWORD` (from appleid.apple.com → Sign-In and Security → App-Specific
   Passwords) and `APPLE_TEAM_ID`; or `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`.
3. `GH_TOKEN` with `contents: write` on `Synapsekw/Hive_Mind` for publishing.
4. `HIVE_SITE_URL=https://hive-mind-synapse.netlify.app HIVE_SUPABASE_URL=https://tokyttkztrkjvkaksdnh.supabase.co HIVE_PUBLISHABLE_KEY=<the publishable key> pnpm --filter @hive-mind/desktop release`.
5. Bump `version` in `desktop/package.json` for each release; the app updates itself from the
   newest GitHub release.

- [ ] **Step 4: Run the gates and an unsigned local package**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, then
`CSC_IDENTITY_AUTO_DISCOVERY=false pnpm --filter @hive-mind/desktop exec electron-builder --mac --dir -c.mac.notarize=false`
Expected: gates pass; `desktop/release/mac-universal/Hive Mind.app` exists and opens.

- [ ] **Step 5: Commit**

```bash
git add desktop/electron-builder.yml desktop/build/entitlements.mac.plist desktop/build/icon.icns desktop/README.md desktop/test/bundle.test.ts docs/hosted-db-bringup.md sync/README.md
git commit -m "build(desktop): signed, notarized mac release with updates from github releases"
```

---

### Task 7: Live release and hand checks (with Danijel; each live step needs his yes)

Not for a subagent. After `scripts/finish-task.sh` has merged Tasks 1–6 into `develop`:

1. Deploy `develop` to Netlify by the memory procedure (draft, check `/login`, publish), so the
   Sync tab's desktop block and download link are live. Ask first.
2. Danijel creates the Developer ID certificate and sets the notarizing variables and
   `GH_TOKEN` in his own shell (never in chat).
3. Danijel runs the release command; check the GitHub release has the `.dmg`, the `.zip` and
   `latest-mac.yml`.
4. Danijel runs `node sync/src/cli.ts uninstall` (the CLI's launchd job and Keychain item go; its
   key is replaced by the app's anyway).
5. Install the `.dmg`, open the app (no Gatekeeper warning expected), sign in with a password,
   Settings → Sync → choose the DRA vault folder → Start syncing.
6. Watch the first run: progress in the Sync tab and the menu bar; `sync_runs` row; statement
   timings on the hosted DB.
7. Hand checks: add, edit, rename, delete one file each; trip the delete guard on purpose
   (move 30 notes out of the folder), see **Needs you**, press **Remove**; quit and reopen;
   sleep and wake; unplug or rename the folder (**Folder missing**, nothing deleted).
8. `/wrapup`.

## Execution DAG

Edges (from the Interfaces blocks):

- Task 1: none
- Task 2: none
- Task 3: Task 2 (bridge contract)
- Task 4: Task 1 (`now.ts`, `lock.ts`, `configAt`, `progress`), Task 2 (`keyStore`, contract)
- Task 5: Task 4, Task 2
- Task 6: Task 5
- Task 7: Tasks 3 and 6 merged

Parallel batches:

- **Batch 1:** Task 1, Task 2
- **Batch 2:** Task 3, Task 4
- **Batch 3:** Task 5
- **Batch 4:** Task 6
- **Batch 5:** Task 7 (by hand)

Critical path: Task 2 → Task 4 → Task 5 → Task 6 → Task 7. Task 1 runs beside Task 2, and Task 3
beside Task 4. In one worktree with subagent-driven development the tasks run one at a time in
this order: 1, 2, 4, 3, 5, 6.
