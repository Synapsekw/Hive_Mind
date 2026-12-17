import { test } from "node:test";
import assert from "node:assert/strict";
import {
  realpathSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  readFileSync,
  existsSync,
  linkSync,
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
    resumeFile: join(root, "approved"),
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
  for (const action of [
    "cowork",
    "shared",
    "path",
    "starter",
    "sample",
    "coworkNote",
    "codexNote",
  ]) {
    assert.ok(allowedCapture(origin, url, true, action));
    assert.ok(!allowedCapture(origin, url, false, action));
    assert.ok(
      !allowedCapture(origin, origin + "/settings?tab=agents", true, action),
    );
  }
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
test("quit preserves one approved folder, Pause persists, Resume opts back in and Disconnect forgets", async (t) => {
  const { cap, config, delivered } = fixture(t);
  await cap.start("cowork");
  const { folder, id } = cap.view();
  cap.stop();
  writeFileSync(join(folder, "draft.csv"), "while closed");
  const reopened = captureEngine(config);
  await reopened.restore();
  assert.equal(reopened.view().active, true);
  assert.equal(reopened.view().id, id);
  assert.equal(delivered.length, 1);
  reopened.pause();
  reopened.stop();
  writeFileSync(join(folder, "draft.csv"), "while paused");
  const paused = captureEngine(config);
  await paused.restore();
  await paused.tick();
  assert.equal(paused.view().active, false);
  assert.equal(delivered.length, 1);
  await paused.resume();
  paused.stop();
  const again = captureEngine(config);
  await again.restore();
  assert.equal(again.view().active, true);
  assert.equal(delivered.length, 2);
  again.clear();
  assert.equal(existsSync(config.resumeFile), false);
  const forgotten = captureEngine(config);
  await forgotten.restore();
  assert.equal(forgotten.view().id, undefined);
});

test("an absent or different approval never enables the last pilot or re-runs an exec task", async (t) => {
  const { cap, config, delivered } = fixture(t);
  await cap.start("exec");
  const id = cap.view().id;
  cap.stop();
  let attempts = 0,
    runs = 0;
  const settings = {
    ...config,
    login: () => {
      attempts++;
      return config.login();
    },
    execute: () => {
      runs++;
    },
  };
  rmSync(config.resumeFile);
  await captureEngine(settings).restore();
  writeFileSync(config.resumeFile, "00000000-0000-0000-0000-000000000000");
  await captureEngine(settings).restore();
  assert.equal(attempts, 0);
  writeFileSync(config.resumeFile, id);
  const approved = captureEngine(settings);
  await approved.restore();
  assert.equal(approved.view().active, true);
  assert.equal(runs, 0);
  assert.equal(attempts, 1);
  assert.equal(delivered.length, 3);
});

test("automatic startup cancels a late login on pause or shutdown, with different restart intent", async (t) => {
  for (const action of ["pause", "stop"]) {
    const { cap, config, sink, delivered } = fixture(t);
    await cap.start("cowork");
    cap.stop();
    writeFileSync(join(cap.view().folder, "a.csv"), "pending");
    let release;
    const loading = captureEngine({
      ...config,
      login: () =>
        new Promise((r) => {
          release = r;
        }),
    });
    const work = loading.restore();
    loading[action]();
    release(sink);
    await work;
    assert.equal(loading.view().active, false);
    assert.equal(existsSync(config.resumeFile), action === "stop");
    assert.equal(delivered.length, 0);
  }
});

test("initial offline login retries with backoff and Pause cancels retry", async (t) => {
  for (const pause of [true, false]) {
    const { cap, config, sink } = fixture(t);
    await cap.start("cowork");
    cap.stop();
    let now = 0,
      attempts = 0;
    const restored = captureEngine({
      ...config,
      now: () => now,
      login: async () => {
        if (++attempts === 1)
          throw Error("Hive sign-in failed: the hive is not reachable");
        return sink;
      },
    });
    await restored.restore();
    assert.ok(restored.view().error);
    assert.equal(restored.view().active, false);
    await restored.tick();
    assert.equal(attempts, 1);
    if (pause) restored.pause();
    now = 61000;
    await restored.tick();
    assert.equal(restored.view().active, !pause);
    assert.equal(attempts, pause ? 1 : 2);
  }
});

test("resume validates a freshly locked identity and marker before enabling the worker", async (t) => {
  for (const invalid of ["folder", "identity", "pointer", "linked state"]) {
    const { cap, config, sink, delivered } = fixture(t);
    await cap.start("cowork");
    cap.stop();
    const { id, folder } = cap.view();
    const restored = captureEngine({
      ...config,
      login: async () => {
        if (invalid === "folder")
          writeFileSync(join(folder, ".hive-pilot"), "changed");
        if (invalid === "pointer")
          writeFileSync(join(config.root, ".last"), "other");
        if (invalid === "linked state")
          linkSync(
            join(config.root, ".queue", id, "state.json"),
            join(config.root, "linked"),
          );
        if (invalid === "identity") {
          const file = join(config.root, ".queue", id, "state.json");
          const state = JSON.parse(readFileSync(file, "utf8"));
          state.me.workspace_id = "other";
          writeFileSync(file, JSON.stringify(state));
        }
        return sink;
      },
    });
    await restored.restore();
    assert.equal(restored.view().active, false, invalid);
    assert.ok(restored.view().error);
    assert.equal(delivered.length, 0);
  }
});
test("a rejected agent cannot upload staged work or loop on sign-in", async (t) => {
  const { cap, config, delivered } = fixture(t);
  await cap.start("cowork");
  cap.stop();
  writeFileSync(join(cap.view().folder, "sample.md"), "offline");
  let attempts = 0,
    now = 0;
  const next = captureEngine({
    ...config,
    now: () => now,
    login: async () => {
      attempts++;
      throw Error("Hive sign-in failed: unknown, expired or revoked token");
    },
  });
  await next.restore();
  now = 1e6;
  await next.tick();
  assert.equal(attempts, 1);
  assert.equal(next.view().active, false);
  assert.ok(next.view().error);
  assert.equal(delivered.length, 0);
});
