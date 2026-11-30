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
import { allowedSender, permissionAllowed, sameOrigin } from "./origin.ts";
import { realRunUntil, syncOnce } from "./runner.ts";
import { createScheduler } from "./scheduler.ts";
import { PUBLISHABLE_KEY, SITE_ORIGIN, SUPABASE_URL } from "./site.ts";
import { afterRun, stateOf, statusOf, type SetUp } from "./status.ts";
import { makeTray } from "./tray.ts";

const primary = app.requestSingleInstanceLock();
if (!primary) app.quit();

const data = app.getPath("userData");
const config = configAt(join(data, "sync"));
const keys = keyStore(join(data, "sync", "key.bin"), {
  available: () => safeStorage.isEncryptionAvailable(),
  encrypt: (s) => safeStorage.encryptString(s),
  decrypt: (b) => safeStorage.decryptString(b),
});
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
    workspaceId: readWorkspace(),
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
    const r = await dialog.showOpenDialog(win!, {
      properties: ["openDirectory"],
    });
    picked = r.canceled ? null : (r.filePaths[0] ?? null);
    return picked ? tildePath(picked, homedir()) : null;
  }),
);
ipcMain.handle(
  CHANNELS.saveKey,
  guard(async (key: unknown, workspaceId: unknown) => {
    // Only a folder just picked in the Mac's picker, used for this one attempt whatever its answer:
    // no stored folder is reused, so no caller can repoint the sync without the picker.
    const folder = picked;
    picked = null;
    const r = await connect({
      folder,
      key: String(key),
      workspaceId: String(workspaceId),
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
      generation++; // a run for the old setup is cut off and not shown
      refresh({ state: "idle", progress: null });
      // `start` runs once itself; an already running schedule is asked for one run.
      if (scheduler.started()) void scheduler.trigger();
      else scheduler.start();
    }
    return r;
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
    keys.remove();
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
    if (path !== undefined) void win.loadURL(`${SITE_ORIGIN}${path}`);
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

/**
 * The app's own menu in place of Electron's default, which carries Reload and the developer tools.
 * Help → Show log points Finder at the log file (fixed words and counts only).
 */
function setMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "Hive Mind",
        submenu: [{ role: "about" }, { type: "separator" }, { role: "quit" }],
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
        submenu: [{ role: "minimize" }, { role: "close" }],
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
});
app.on("second-instance", () => openWindow());
app.on("activate", () => openWindow());
void app.whenReady().then(() => {
  if (!primary) return;
  // Only the installed app opens at login; a dev run must not register the bare Electron binary.
  // Opened at login, it stays in the menu bar until asked (openAsHidden is gone on recent macOS).
  const atLogin = app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin;
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true });
  setMenu();
  tray = makeTray({
    onSyncNow: () => void scheduler.trigger(),
    onOpen: (p) => openWindow(p),
    onQuit: () => app.quit(),
  });
  status = statusOf(IDLE, setUp());
  tray.update(status);
  if (!atLogin) openWindow();
  if (isSetUp()) scheduler.start();
  powerMonitor.on("resume", () => void scheduler.trigger());
  if (app.isPackaged) {
    // At launch and every 6 hours: the app can stay open in the menu bar for weeks.
    const check = () =>
      void autoUpdater
        .checkForUpdatesAndNotify()
        .catch(() => log("update check failed"));
    check();
    setInterval(check, 6 * 60 * 60 * 1000);
  }
});
