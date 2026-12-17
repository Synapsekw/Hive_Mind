// Offline Electron integration test. Run with the test build and a disposable
// home (see README). No account, site, Keychain entry or pilot is needed.
const { app, BrowserWindow, Menu, ipcMain, session } = require("electron");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { existsSync, writeFileSync } = require("node:fs");
const assert = require("node:assert/strict");
const home = homedir();
assert.ok(
  home === process.env.HIVE_TEST_HOME && !existsSync(join(home, "HivePilot")),
);
app.setPath("appData", home);
app.setPath("sessionData", home);

const origin = "https://workspace.example";
const fixture = `<!doctype html>
<style>body {margin:40px auto;max-width:840px;background:#191a1d;color:#eee;font:14px system-ui;
--line:#ffffff25;--fg:#eee;--fg2:#ddd;--muted:#b5b5bc;--brand:#ffbd46;
--grad:#ffbd46;--on-brand:#171717;--active-fg:#ffcf73;--font-mono:monospace}</style>
<main aria-label="Settings">
<button id="tab-sync" aria-selected="true">Sync</button>
<section id="panel-sync" role="tabpanel">
<section aria-labelledby="settings-sync"><div><h2 id="settings-sync">Sync</h2></div>
<ul role="list" aria-label="Sync keys"></ul></section></section></main>`;
const calls = [];
let loads = 0;
app.once("ready", () => {
  session.defaultSession.protocol.handle("https", (request) => {
    assert.equal(new URL(request.url).origin, origin);
    loads++;
    return new Response(fixture, { headers: { "Content-Type": "text/html" } });
  });
});
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (name, listener) => {
  if (name !== "capture:action") return handle(name, listener);
  return handle(name, async (e, action) => {
    assert.equal(action, "status");
    const result = await listener(e, action);
    assert.equal("folder" in result, false);
    assert.equal(result.active, false);
    calls.push(e.senderFrame.url);
    return result;
  });
};
const created = once(app, "browser-window-created");
require("../dist/main.cjs");
assert.equal(app.getPath("userData"), join(home, "Hive Mind Preview"));

async function test() {
  const [, win] = await created;
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code);
  const count = () =>
    js('document.querySelectorAll("[data-hive-capture]").length');
  const hydrate = `document.querySelector("ul").insertAdjacentHTML("beforebegin", "<div><h3>Sync a folder on this Mac</h3></div>")`;
  const waitFor = async (n) => {
    for (let i = 0; i < 100 && calls.length < n; i++) await delay(20);
    assert.equal(calls.length, n);
    assert.equal(await count(), 1);
  };
  await once(wc, "did-finish-load");
  assert.equal(wc.getURL(), origin + "/");
  assert.equal(BrowserWindow.getAllWindows().length, 1);
  assert.equal(await count(), 0);
  assert.equal(
    await js("window.hiveDesktop.version === 2 && !window.hiveCapture"),
    true,
  );
  await js('history.pushState(null, "", "/vault"); window.marker = 42');
  for (const event of ["activate", "second-instance"]) {
    win.close();
    assert.equal(win.isVisible(), false);
    app.emit(event, {});
    assert.equal(win.isVisible(), true);
    assert.equal(await js("window.marker"), 42);
    assert.equal(wc.getURL(), origin + "/vault");
  }
  const item = Menu.getApplicationMenu()
    .items.flatMap((i) => i.submenu?.items ?? [])
    .find((i) => i.accelerator === "CmdOrCtrl+Shift+C");
  const ready = once(wc, "did-finish-load");
  item.click();
  await ready;
  assert.equal(wc.getURL(), origin + "/settings?tab=sync");
  assert.equal(await count(), 0);
  await js(hydrate);
  await waitFor(1);
  const requests = loads;
  assert.equal(
    await js('document.querySelector("[data-hive-capture]").shadowRoot'),
    null,
  );
  await js(
    'document.querySelector("[data-hive-capture]").click(); document.querySelector("ul").insertAdjacentHTML("beforebegin","<aside>Review</aside>")',
  );
  assert.equal(
    await js('!!document.querySelector("[data-hive-capture] + ul")'),
    true,
  );
  assert.equal(calls.length, 1);
  await js('document.querySelector("main").inert = true');
  assert.equal(await count(), 0);
  await js('document.querySelector("main").inert = false');
  await waitFor(2);
  await js(
    'history.replaceState(null, "", "?tab=agents"); document.querySelector("#panel-sync").hidden = true',
  );
  assert.equal(await count(), 0);
  await js(
    'document.querySelector("#panel-sync").hidden = false; history.replaceState(null, "", "?tab=sync")',
  );
  await waitFor(3);
  await js('document.querySelector("ul").remove()');
  assert.equal(await count(), 0);
  await js(
    'history.pushState(null,"","/"); document.querySelector("[aria-labelledby=settings-sync]").insertAdjacentHTML("beforeend",\'<ul role="list" aria-label="Sync keys"></ul>\')',
  );
  assert.equal(await count(), 0);
  await js('history.pushState(null,"","/settings?tab=sync")');
  await waitFor(4);
  assert.equal(loads, requests);
  assert.equal(BrowserWindow.getAllWindows().length, 1);
  wc.send("capture:update", {
    connected: true,
    installed: true,
    id: "example1",
    client: "codex",
    chats: 2,
    prompts: 4,
    replies: 4,
    files: 4,
    pending: 0,
    paired: true,
  });
  await delay(150);
  assert.ok(
    await js(
      'document.querySelector("[data-hive-capture]").offsetHeight > 260',
    ),
  );
  writeFileSync(
    join(home, "fixture.png"),
    (await wc.capturePage()).resize({ width: 1024 }).toPNG(),
  );
  console.log(
    "PASS: home, Dock, second launch, shortcut, hydration, isolation, tab changes, status updates, single window",
  );
}
setTimeout(() => {
  console.error("Workspace smoke test timed out");
  app.exit(1);
}, 15000);
test().then(
  () => app.quit(),
  (err) => {
    console.error(err);
    app.exit(1);
  },
);
