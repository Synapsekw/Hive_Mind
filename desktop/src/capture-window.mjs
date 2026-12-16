import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  safeStorage,
  shell,
  clipboard,
} from "electron";
import { existsSync, readFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { join, basename } from "node:path";
import { pathToFileURL } from "node:url";
import { keyStore } from "./keystore.ts";
import { SUPABASE_URL, PUBLISHABLE_KEY } from "./site.ts";
import { inspectCodex } from "./codex-check.mjs";
import { allowedCapture, importToken, captureEngine } from "./capture.mjs";
import { connect } from "../../scripts/mac-capture/hive.mjs";
import { runExec } from "../../scripts/mac-capture/client.mjs";

export function captureWindow({ openNote, onState }) {
  const page = join(__dirname, "capture.html");
  const url = pathToFileURL(page).href;
  const pattern = /^hive_[0-9a-f]{64}$/;
  const slot = keyStore(
    join(app.getPath("userData"), "capture", "agent.bin"),
    {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (s) => safeStorage.encryptString(s),
      decrypt: (b) => safeStorage.decryptString(b),
    },
    pattern,
  );
  const login = (signal, key = slot.read()) =>
    connect({
      SUPABASE_URL,
      SUPABASE_ANON_KEY: PUBLISHABLE_KEY,
      HIVE_AGENT_TOKEN: key,
      signal,
    });
  const executable = [
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex",
    "/Applications/Codex.app/Contents/Resources/codex",
    join(homedir(), ".local", "bin", "codex"),
    "/opt/homebrew/bin/codex",
    "/usr/local/bin/codex",
  ].find((f) => existsSync(f));
  let panel = null,
    connected = false,
    connecting = false,
    warning = "",
    previous = "",
    lastLine = "";
  const engine = captureEngine({
    root: join(homedir(), "HivePilot"),
    login,
    hook: join(__dirname, "project-hook.py"),
    inspectTurn: (folder, e, signal) =>
      inspectCodex(executable, folder, e, signal),
    execute: (p, prompt, signal) => {
      if (!executable) throw Error("Missing Codex");
      return runExec(
        p,
        prompt,
        executable,
        undefined,
        AbortSignal.any([signal, AbortSignal.timeout(180000)]),
      );
    },
    changed: publish,
  });
  function state() {
    const s = engine.view();
    return {
      ...s,
      connected,
      connecting,
      warning,
      installed: !!executable,
      busy: s.busy === "Checking folder" ? "" : s.busy,
    };
  }
  function publish() {
    const s = state();
    const line = s.active
      ? s.error
        ? "Capture needs attention"
        : s.pending
          ? "Saving to Hive"
          : "Capturing · " + s.prompts + " prompts"
      : "";
    if (line !== lastLine) {
      lastLine = line;
      onState(line);
    }
    const next = JSON.stringify(s);
    if (panel && !panel.isDestroyed() && next !== previous) {
      previous = next;
      panel.webContents.send("capture:update", s);
    }
  }
  const timer = setInterval(() => {
    if (connected) void engine.tick();
  }, 4000);
  async function configure(action) {
    if (connected || connecting) return;
    connecting = true;
    publish();
    try {
      let key;
      if (action === "paste") {
        key = clipboard.readText().trim();
        if (!pattern.test(key)) throw Error("Invalid agent");
      } else {
        const result = await dialog.showOpenDialog(panel, {
          title: "Select your Hive Mind .env file",
          message:
            "Select the Hive Mind .env for your agent. Only its agent token is saved, encrypted on this Mac.",
          properties: ["openFile", "showHiddenFiles"],
        });
        if (result.canceled) return;
        const file = result.filePaths[0];
        if (
          basename(file) !== ".env" ||
          !lstatSync(file).isFile() ||
          lstatSync(file).size > 65536
        )
          throw Error("Invalid setup");
        key = importToken(readFileSync(file, "utf8"), SUPABASE_URL);
      }
      await login(undefined, key);
      if (!slot.write(key)) throw Error("Cannot save key");
      connected = true;
      if (action === "paste" && clipboard.readText().trim() === key)
        clipboard.clear();
    } finally {
      connecting = false;
    }
  }
  ipcMain.handle("capture:action", async (event, action, value) => {
    const wc = panel?.webContents;
    if (
      !wc ||
      event.sender !== wc ||
      !allowedCapture(
        url,
        event.senderFrame?.url,
        event.senderFrame === wc.mainFrame,
        action,
      )
    )
      throw Error("Not allowed");
    if (action === "status") return state();
    warning = "";
    try {
      const s = engine.view();
      if (action === "import" || action === "paste") await configure(action);
      else if (action === "pause") engine.pause();
      else if (action === "forget" && !s.busy && !connecting && !s.active) {
        engine.clear();
        slot.remove();
        connected = false;
      } else if (connected && !connecting) {
        switch (action) {
          case "cowork":
          case "codex":
          case "exec":
            if (action === "exec" && !executable) throw Error("Missing Codex");
            await engine.start(action);
            break;
          case "retry":
            await engine.retry();
            break;
          case "verify":
            await engine.verify(value);
            break;
          case "resume":
            await engine.resume();
            break;
          case "next":
            await engine.next();
            break;
          case "copy":
            if (s.active && s.client === "cowork")
              clipboard.writeText(engine.instruction());
            break;
          case "folder":
            if (
              s.folder &&
              (!lstatSync(s.folder).isDirectory() ||
                (await shell.openPath(s.folder)))
            )
              throw Error("Missing folder");
            break;
          case "claude":
            if (
              s.active &&
              s.client === "cowork" &&
              (await shell.openPath("/Applications/Claude.app"))
            )
              throw Error("Missing Claude");
            break;
          case "note":
            if (/^[a-f0-9-]{36}$/.test(s.note))
              openNote("/vault?note=" + s.note);
            break;
        }
      }
    } catch {
      warning =
        action === "import" || action === "paste"
          ? "Could not connect. Check the agent token, project and Keychain access."
          : "Could not complete this action. Check the app or folder and try again.";
    }
    publish();
    return state();
  });
  function open() {
    if (panel && !panel.isDestroyed()) {
      panel.show();
      panel.focus();
      return;
    }
    connected = !!slot.read();
    panel = new BrowserWindow({
      title: "Capture · Hive Mind",
      width: 660,
      height: 698,
      minWidth: 565,
      minHeight: 565,
      show: false,
      backgroundColor: "#161719",
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        devTools: false,
        partition: "capture-local",
        preload: join(__dirname, "capture-preload.cjs"),
      },
    });
    const wc = panel.webContents;
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.session.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));
    wc.session.setPermissionCheckHandler(() => false);
    wc.on("will-navigate", (e) => e.preventDefault());
    wc.on("will-attach-webview", (e) => e.preventDefault());
    panel.once("ready-to-show", () => panel?.show());
    panel.once("closed", () => {
      panel = null;
      previous = "";
    });
    void panel.loadFile(page);
  }
  return {
    open,
    stop: () => {
      clearInterval(timer);
      engine.pause();
    },
  };
}
