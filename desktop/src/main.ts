// The Mac app: one locked window on the Hive Mind site, a bridge only that site can call, the
// menu-bar icon and the sync on a schedule. The key and any folder path stay in this process.
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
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
  existsSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { autoUpdater } from "electron-updater";
import { scanFolder, folderId } from "../../sync/src/run.ts";
import { sha256Hex } from "../../sync/src/cache.ts";
import { acquireLock } from "../../sync/src/lock.ts";
import { restStore } from "../../sync/src/rest-store.ts";
import { KeyRefused } from "../../sync/src/store.ts";
import { configAt, paths as cliPaths } from "../../sync/src/config.ts";
import { syncSession } from "../../sync/src/session.ts";
import {
  CHANNELS,
  IDLE,
  type DesktopStatus,
} from "../../web/src/settings/desktop.ts";
import { connect } from "./connect.ts";
import { tildePath } from "./display.ts";
import { keyStore } from "./keystore.ts";
import { allowedSender, permissionAllowed, sameOrigin } from "./origin.ts";
import { realRunUntil, syncOnce } from "./runner.ts";
import { createScheduler } from "./scheduler.ts";
import { PUBLISHABLE_KEY, SITE_ORIGIN, SUPABASE_URL } from "./site.ts";
import { afterRun, stateOf, statusOf, type SetUp } from "./status.ts";
import { makeTray } from "./tray.ts";
import { startCaptureService } from "./capture-service.mjs";
declare const __PRIVATE_PREVIEW__: boolean;
const preview = __PRIVATE_PREVIEW__;
if (preview) {
  // Existing sign-in, sync keys and capture preferences live under the original name.
  const dir = join(app.getPath("appData"), "Hive Mind Preview");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  app.setPath("userData", dir);
}
let capture: ReturnType<typeof startCaptureService>;

const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

const data = app.getPath("userData");
const config = configAt(join(data, "sync"));
function keySlot(keyId?: string) {
  if (keyId && !/^[0-9a-f-]{36}$/.test(keyId)) throw new Error("bad key id");
  return keyStore(
    join(data, "sync", keyId ? "key-" + keyId + ".bin" : "key.bin"),
    {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (s) => safeStorage.encryptString(s),
      decrypt: (b) => safeStorage.decryptString(b),
    },
  );
}
const keys = { read: () => keySlot(config.loadConfig()?.keyId).read() };
const logFile = join(app.getPath("logs"), "sync.log");
/** Fixed words and counts only: never a path, a note's text or the key. */
const log = (line: string) => {
  try {
    mkdirSync(app.getPath("logs"), { recursive: true });
    appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`);
  } catch {
    // A log that cannot be written never stops the sync.
  }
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
let reviewed: string | null = null;
let status: DesktopStatus = IDLE;
let quitting = false;
let tray: ReturnType<typeof makeTray> | null = null;

function setStatus(next: Partial<DesktopStatus>) {
  status = { ...status, ...next };
  if (win && !win.isDestroyed())
    win.webContents.send(CHANNELS.pushStatus, status);
  tray?.update(status);
}

/** What the files on this Mac say about the setup; null without a config or a key. */
function setUp(): SetUp {
  const c = config.loadConfig();
  if (!c || !keys.read()) return null;
  return {
    folder: tildePath(c.folder, homedir()),
    workspaceId: c.workspaceId ?? readWorkspace(),
    keyId: c.keyId,
    last: config.loadState().last,
  };
}
const isSetUp = () => setUp() !== null;
/** Show the in-memory state merged with the setup's facts (idle when not set up). */
const refresh = (next: Partial<DesktopStatus> = {}) =>
  setStatus(statusOf({ ...status, ...next }, setUp()));

// Bumped by Stop and by a new setup: a run that started before it is cut off at the network
// and its result is never shown.
let generation = 0;

const scheduler = createScheduler({
  everyMs: 900_000,
  run: async (confirm) => {
    const startedGen = generation;
    const current = () => generation === startedGen;
    if (!isSetUp()) return setStatus({ ...IDLE });
    const before = status.state;
    setStatus({ state: "syncing", progress: null });
    let state: DesktopStatus["state"];
    try {
      const out = await syncOnce(
        { config, keys, run: realRunUntil(() => !current()), log },
        confirm,
        (done, total) => {
          if (current()) setStatus({ progress: { done, total } });
        },
      );
      state = stateOf(out, before);
    } catch {
      log("sync stopped");
      state = "error";
    }
    switch (afterRun({ startedGen, gen: generation, setUp: isSetUp() })) {
      case "show":
        return refresh({ state, progress: null });
      case "refresh":
        return refresh({ state: "idle", progress: null });
      case "clear":
        // The run wrote its state file after Stop cleared the setup; remove it again.
        config.clearConfig();
        return setStatus({ ...IDLE });
      case "idle":
        return setStatus({ ...IDLE });
    }
  },
});

/**
 * Every bridge call goes through here: only the main frame of this window, on the site. A refused
 * call, or one that fails, answers a fixed error with no detail (no path, no reason).
 */
function guard<A extends unknown[], R>(fn: (...a: A) => R | Promise<R>) {
  return async (e: IpcMainInvokeEvent, ...a: A): Promise<R> => {
    const f = e.senderFrame;
    const ok =
      win !== null &&
      !win.isDestroyed() &&
      e.sender === win.webContents &&
      allowedSender(
        f ? { url: f.url, isMain: f === win.webContents.mainFrame } : null,
        SITE_ORIGIN,
      );
    if (!ok) throw new Error("not allowed");
    try {
      return await fn(...a);
    } catch {
      throw new Error("failed");
    }
  };
}

ipcMain.handle(
  CHANNELS.chooseFolder,
  guard(async () => {
    reviewed = null;
    picked = null;
    if (existsSync(cliPaths.agent)) {
      await dialog.showMessageBox(win!, {
        type: "warning",
        message: "Hive sync is already installed",
        detail:
          "Stop the command-line helper before connecting this Mac. Your existing connection is unchanged.",
      });
      return null;
    }
    const r = await dialog.showOpenDialog(win!, {
      properties: ["openDirectory"],
    });
    picked = r.canceled ? null : (r.filePaths[0] ?? null);
    return picked ? tildePath(picked, homedir()) : null;
  }),
);
const fingerprintOf = (scan: Awaited<ReturnType<typeof scanFolder>>) =>
  sha256Hex(
    JSON.stringify([scan.sourceId, scan.manifest, [...scan.unreadable]]),
  );

ipcMain.handle(
  CHANNELS.scan,
  guard(async () => {
    const folder = picked;
    if (!folder) throw new Error("no folder");
    const scan = await scanFolder(folder);
    if (picked !== folder) throw new Error("changed");
    reviewed = fingerprintOf(scan);
    return {
      id: reviewed,
      manifest: scan.manifest,
      excluded: [...scan.unreadable],
    };
  }),
);

ipcMain.handle(
  CHANNELS.saveKey,
  guard(async (key: unknown, workspaceId: unknown, previewId: unknown) => {
    const folder = picked;
    const previous = config.loadConfig();
    const approval = reviewed;
    picked = null;
    reviewed = null;
    if (
      !folder ||
      !approval ||
      previewId !== approval ||
      typeof key !== "string" ||
      typeof workspaceId !== "string"
    )
      return "no-folder";
    const release = acquireLock(config.paths.lock);
    if (!release) return "not-stored";
    let released = false;
    try {
      const scan = await scanFolder(folder);
      if (fingerprintOf(scan) !== approval) return "no-folder";
      const cfg = { url: SUPABASE_URL, anonKey: PUBLISHABLE_KEY };
      const session = syncSession({ ...cfg, key });
      const store = restStore(cfg, session);
      const draft = await store.inventory(null);
      if (!draft.keyId || draft.workspaceId !== workspaceId) return "refused";
      const keyId = draft.keyId;
      const result = await connect({
        ...cfg,
        folder,
        workspaceId,
        key,
        keyId,
        sourceId: scan.sourceId,
        isDirectory: (p) =>
          statSync(p).isDirectory() && folderId(p) === scan.sourceId,
        signIn: async () => {
          await session.token();
        },
        keys: keySlot(keyId),
        config,
        activate: async () => {
          if ((await store.activate()) !== keyId) throw new KeyRefused();
        },
      });
      if (result !== "ok" && result !== "pending") {
        keySlot(keyId).remove();
        return result;
      }
      generation++;
      if (result === "ok" && previous && previous.keyId !== keyId)
        keySlot(previous.keyId).remove();
      refresh({ state: "idle", progress: null });
      release();
      released = true;
      if (scheduler.started()) void scheduler.trigger();
      else scheduler.start();
      return result;
    } finally {
      // The new scheduler run acquires the same lock. Never remove its lock.
      if (!released) release();
    }
  }),
);
ipcMain.handle(
  CHANNELS.status,
  guard(() => statusOf(status, setUp())),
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
    generation++; // a run in flight stops sending and its result is dropped
    scheduler.stop();
    keySlot(config.loadConfig()?.keyId).remove();
    config.clearConfig();
    rmSync(workspaceFile, { force: true });
    picked = null;
    setStatus({ ...IDLE });
  }),
);

/**
 * Shows the window, making it on first use. Only a given path navigates (the menu bar's Open while
 * deletions are held); a Dock click or a second launch just brings back the page as it was.
 */
function openWindow(path?: string) {
  if (!app.isReady()) return;
  if (win && !win.isDestroyed()) {
    if (path !== undefined && win.webContents.getURL() !== SITE_ORIGIN + path)
      void win.loadURL(SITE_ORIGIN + path);
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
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
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: !app.isPackaged,
    },
  });
  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (e, url) => {
    if (!sameOrigin(url, SITE_ORIGIN)) {
      e.preventDefault();
      if (url.startsWith("https://")) void shell.openExternal(url);
    }
  });
  wc.on("will-redirect", (e, url) => {
    if (!sameOrigin(url, SITE_ORIGIN)) e.preventDefault();
  });
  wc.on("will-attach-webview", (e) => e.preventDefault());
  // Every permission is refused except the site's Copy buttons, from its main frame.
  wc.session.setPermissionRequestHandler((from, perm, cb, details) =>
    cb(
      from === win?.webContents &&
        permissionAllowed(
          perm,
          { url: details.requestingUrl, isMain: details.isMainFrame },
          SITE_ORIGIN,
        ),
    ),
  );
  wc.session.setPermissionCheckHandler(
    (from, perm, requestingOrigin, details) =>
      from !== null &&
      from === win?.webContents &&
      permissionAllowed(
        perm,
        {
          url: details.requestingUrl ?? requestingOrigin,
          isMain: details.isMainFrame,
        },
        SITE_ORIGIN,
      ),
  );
  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win?.hide();
    }
  });
  win.once("ready-to-show", () => win?.show());
  void win.loadURL(`${SITE_ORIGIN}${path ?? "/"}`);
}

// Electron passes event arguments. Never treat them as navigation targets.
const openWorkspace = () => openWindow();
const openSync = () => openWindow("/settings?tab=sync");

/**
 * The app's own menu in place of Electron's default, which carries Reload and the developer tools.
 * Help → Show log points Finder at the log file (fixed words and counts only).
 */
function setMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "Hive Mind",
        submenu: [
          { role: "about" },
          { type: "separator" },
          ...(__PRIVATE_PREVIEW__
            ? [
                {
                  label: "Settings…",
                  accelerator: "CmdOrCtrl+,",
                  click: openSync,
                },
                { type: "separator" as const },
              ]
            : []),
          { role: "quit" },
        ],
      },
      {
        label: "Edit",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: "Window",
        submenu: [
          { role: "minimize" },
          { role: "close" },
          ...(__PRIVATE_PREVIEW__
            ? [
                { type: "separator" as const },
                {
                  label: "Sync settings…",
                  accelerator: "CmdOrCtrl+Shift+C",
                  click: openSync,
                },
              ]
            : []),
        ],
      },
      {
        label: "Help",
        submenu: [
          {
            label: "Show log",
            click: () => {
              log("log shown"); // makes sure there is a file to show
              shell.showItemInFolder(logFile);
            },
          },
        ],
      },
    ]),
  );
}

app.on("before-quit", () => {
  quitting = true;
  capture?.stop();
});
app.on("second-instance", openWorkspace);
app.on("activate", openWorkspace);
void app.whenReady().then(() => {
  if (!primary) return;
  // Only the installed app opens at login; a dev run must not register the bare Electron binary.
  // Opened at login, it stays in the menu bar until asked (openAsHidden is gone on recent macOS).
  const atLogin =
    !__PRIVATE_PREVIEW__ &&
    app.isPackaged &&
    app.getLoginItemSettings().wasOpenedAtLogin;
  if (!__PRIVATE_PREVIEW__ && app.isPackaged)
    app.setLoginItemSettings({ openAtLogin: true });
  if (__PRIVATE_PREVIEW__)
    capture = startCaptureService({
      getWindow: () => win,
      openNote: openWindow,
      onState: (line) => tray?.capture(line),
    });
  setMenu();
  tray = makeTray({
    onSettings: preview ? openSync : undefined,
    onSyncNow: () => void scheduler.trigger(),
    onOpen: (p) => openWindow(p),
    onQuit: () => app.quit(),
  });
  status = statusOf(IDLE, setUp());
  tray.update(status);
  if (!atLogin) openWorkspace();
  if (isSetUp()) scheduler.start();
  powerMonitor.on("resume", () => void scheduler.trigger());
  if (!__PRIVATE_PREVIEW__ && app.isPackaged) {
    // At launch and every 6 hours: the app can stay open in the menu bar for weeks.
    const check = () =>
      void autoUpdater
        .checkForUpdatesAndNotify()
        .catch(() => log("update check failed"));
    check();
    setInterval(check, 6 * 60 * 60 * 1000);
  }
});
