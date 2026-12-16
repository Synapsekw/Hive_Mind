import { test } from "node:test";
import assert from "node:assert/strict";
import {
  realpathSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  captureEngine,
  importToken,
  allowedCapture,
} from "../desktop/src/capture.mjs";
import { runExec } from "../scripts/mac-capture/client.mjs";

const me = {
  agent_id: "a",
  member_id: "m",
  workspace_id: "w",
  hive_id: "h",
  trust_tier: "vendor",
};
function fixture(t, overrides = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hive-capture-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const delivered = [],
    checked = [];
  const sink = {
    me,
    deliver: async (p, e) => {
      delivered.push(e.id);
      return { note: "id" };
    },
    check: async (p, e) => checked.push(e.id),
  };
  const config = {
    root,
    login: async () => sink,
    execute: async (p, prompt) => {
      const n = p.events.filter((e) => e.kind === "prompt").length + 1;
      for (const [name, value] of [
        ["00" + n + ".prompt.txt", prompt],
        ["00" + n + ".reply.txt", "reply"],
        ["mint.txt", String(n)],
      ])
        writeFileSync(join(p.folder, name), value);
    },
    ...overrides,
  };
  return { cap: captureEngine(config), sink, config, delivered, checked };
}
test("Cowork only delivers from the selected pilot, verifies and resumes paused after restart", async (t) => {
  const { cap, config, delivered, checked } = fixture(t);
  await cap.start("cowork");
  const p = cap.view();
  assert.match(cap.instruction(), /001.prompt.txt/);
  assert.ok(!JSON.stringify(p).includes("agent_id"));
  writeFileSync(join(config.root, "unrelated.txt"), "private");
  for (const name of ["001.prompt.txt", "001.reply.txt", "a.csv"])
    writeFileSync(join(p.folder, name), "sample");
  await cap.tick();
  await cap.tick();
  assert.equal(delivered.length, 3);
  await cap.verify(2);
  assert.equal(cap.view().verified, 0);
  assert.ok(cap.view().error);
  await cap.verify(1);
  assert.equal(cap.view().verified, 3);
  assert.equal(checked.length, 3);
  cap.pause();
  const restored = captureEngine(config);
  assert.equal(restored.view().active, false);
  assert.equal(restored.view().id, p.id);
  writeFileSync(join(p.folder, "a.csv"), "changed");
  await restored.tick();
  assert.equal(delivered.length, 3);
  await restored.resume();
  assert.equal(delivered.length, 4);
});
test("two in-app Codex actions run fixed tasks in one session", async (t) => {
  const { cap, delivered } = fixture(t);
  await cap.start("exec");
  const id = cap.view().id;
  await cap.next();
  await cap.verify(2);
  assert.equal(cap.view().id, id);
  assert.equal(cap.view().verified, 6);
  assert.equal(cap.view().files, 2);
  await cap.next();
  assert.equal(delivered.length, 6);
});
test("stop cancels sign-in and a late result cannot start new capture", async (t) => {
  let unblock, signal;
  const { cap } = fixture(t, {
    login: (s) => {
      signal = s;
      return new Promise((r) => (unblock = r));
    },
  });
  const task = cap.start("cowork");
  cap.pause();
  assert.ok(signal.aborted);
  unblock({ me });
  await task;
  assert.equal(cap.view().active, false);
  assert.equal(cap.view().id, undefined);
});
test("unconfirmed uploads remain queued and another identity cannot submit them", async (t) => {
  const { cap, sink, delivered } = fixture(t);
  await cap.start("cowork");
  writeFileSync(join(cap.view().folder, "a.csv"), "sample");
  const send = sink.deliver;
  sink.deliver = async () => {
    throw Error("sensitive data");
  };
  await cap.tick();
  assert.equal(cap.view().pending, 1);
  assert.ok(!JSON.stringify(cap.view()).includes("sensitive"));
  sink.deliver = send;
  sink.me = { ...me, member_id: "other" };
  await cap.retry();
  assert.equal(delivered.length, 0);
  sink.me = me;
  await cap.retry();
  assert.equal(delivered.length, 1);
});
test("capture IPC accepts only the site's main Sync tab and fixed actions", () => {
  const origin = "https://hive.example";
  const url = origin + "/settings?tab=sync";
  assert.ok(allowedCapture(origin, url, true, "cowork"));
  assert.ok(allowedCapture(origin, url + "&from=menu", true, "status"));
  assert.equal(allowedCapture(origin, url, false, "exec"), false);
  assert.equal(allowedCapture(origin, url, true, "shell"), false);
  for (const other of [
    undefined,
    "bad",
    "file:///bundle/capture.html",
    origin + "/settings",
    origin + "/settings?tab=agents",
    origin + "/vault?tab=sync",
    url + "&tab=agents",
    "https://hive.example.evil.test/settings?tab=sync",
    "http://hive.example/settings?tab=sync",
  ])
    assert.equal(allowedCapture(origin, other, true, "exec"), false);
});
test("setup import only accepts a matching project and valid agent token", () => {
  const token = "hive_" + "c".repeat(64);
  const src =
    "SUPABASE_URL=https://test.example\nHIVE_AGENT_TOKEN=" + token + "\n";
  assert.equal(importToken(src, "https://test.example"), token);
  assert.throws(() => importToken(src, "https://other.example"));
  assert.throws(() =>
    importToken(src.replace("hive_", "hsync_"), "https://test.example"),
  );
});
test("never launch a different thread or turn a local saved string into Codex flags", async (t) => {
  const { cap } = fixture(t);
  await cap.start("exec");
  const p = cap.view(),
    state = join(p.folder, "..", ".queue", p.id);
  writeFileSync(join(state, "codex-thread"), "--last");
  await assert.rejects(
    runExec(
      { ...p, client: "exec", state, events: [] },
      "test",
      process.execPath,
      ["-e", "process.exit(0)"],
    ),
    /thread/,
  );
  assert.ok(!existsSync(join(p.folder, "002.prompt.txt")));
  assert.ok(
    readFileSync(join(p.folder, "001.prompt.txt"), "utf8").includes("mint.txt"),
  );
});
