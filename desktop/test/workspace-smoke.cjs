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
const actions = [];
let pilot;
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
  return handle(name, async (e, action, value) => {
    if (pilot && action !== "status") {
      actions.push([action, value]);
      return pilot;
    }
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
  // The fixture alone can inspect the closed root via Electron's debugger.
  // Send real pointer input to test the trusted-click boundary and IPC payload.
  wc.debugger.attach();
  const command = (method, params) => wc.debugger.sendCommand(method, params);
  const { root } = await command("DOM.getDocument");
  const { nodeId } = await command("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: "[data-hive-capture]",
  });
  const { node } = await command("DOM.describeNode", { nodeId });
  const { object } = await command("DOM.resolveNode", {
    backendNodeId: node.shadowRoots[0].backendNodeId,
  });
  async function inside(body) {
    const { result, exceptionDetails } = await command(
      "Runtime.callFunctionOn",
      {
        objectId: object.objectId,
        functionDeclaration: "function(){" + body + "}",
        returnByValue: true,
      },
    );
    assert.ok(!exceptionDetails, exceptionDetails?.exception?.description);
    return result.value;
  }
  const visible = () =>
    inside(
      'return [...this.querySelectorAll("button")].filter(b=>b.offsetWidth).map(b=>b.textContent.trim())',
    );
  const click = async (text) => {
    const point =
      await inside(`const b = [...this.querySelectorAll("button")].find(b=>b.offsetWidth && b.textContent.trim()===${JSON.stringify(text)});
      if(!b || b.disabled) return null;
      b.scrollIntoView({block:"nearest"});
      const r = b.getBoundingClientRect();
      return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2)}`);
    assert.ok(point, text);
    for (const type of ["mouseDown", "mouseUp"])
      wc.sendInputEvent({ type, ...point, button: "left", clickCount: 1 });
    await delay(80);
  };
  await click("Set up both apps");
  assert.ok((await visible()).includes("Create shared folder"));
  assert.deepEqual(actions, []);
  const counts = {
    chats: 1,
    prompts: 1,
    replies: 1,
    files: 1,
    pending: 0,
    issues: 0,
    verified: 0,
    paired: true,
  };
  const empty = {
    ...counts,
    chats: 0,
    prompts: 0,
    replies: 0,
    files: 0,
    paired: false,
  };
  pilot = {
    connected: true,
    installed: true,
    id: "shared01",
    client: "shared",
    active: true,
    codex: empty,
    cowork: empty,
  };
  await click("Create shared folder");
  await click("Copy folder path");
  await click("Copy Codex sample");
  await click("Next · Cowork");
  await click("Copy new starter");
  await click("Next · Check counts");
  assert.ok(
    await inside('return this.querySelector("[data-act=verify]").disabled'),
  );
  pilot.codex = { ...counts, prompts: 2, replies: 2, note: "sample1" };
  pilot.cowork = { ...counts, issues: 1, paired: false };
  wc.send("capture:update", pilot);
  await delay(80);
  assert.ok(
    await inside(
      'return [...this.querySelectorAll("[role=status]")].some(el=>el.offsetWidth && el.textContent.includes("1 gap"))',
    ),
  );
  pilot.cowork.error = "Delivery pending.";
  wc.send("capture:update", pilot);
  await delay(80);
  assert.ok(
    (await visible()).includes("Retry"),
    "Retry a single failed client",
  );
  pilot.cowork = { ...counts, note: "sample2" };
  wc.send("capture:update", pilot);
  await delay(80);
  await inside(
    'this.querySelector("#codex-turns").value="2";this.querySelector("#cowork-turns").value="1"',
  );
  await click("Verify in Hive");
  assert.deepEqual(actions, [
    ["shared", undefined],
    ["path", undefined],
    ["sample", undefined],
    ["starter", undefined],
    ["verify", { codex: 2, cowork: 1 }],
  ]);
  assert.equal(loads, requests);
  pilot.active = false;
  wc.send("capture:update", pilot);
  await delay(80);
  assert.ok((await visible()).includes("Resume"));
  assert.ok(!(await visible()).includes("Create shared folder"));
  wc.debugger.detach();
  writeFileSync(
    join(home, "fixture.png"),
    (await wc.capturePage()).resize({ width: 1024 }).toPNG(),
  );
  console.log(
    "PASS: home, Dock, second launch, shortcut, hydration, isolation, tab changes, status updates, single window, shared folder setup, per-app counts",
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
