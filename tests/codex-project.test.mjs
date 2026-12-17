import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  realpathSync,
  readdirSync,
  symlinkSync,
  linkSync,
  renameSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { captureEngine } from "../desktop/src/capture.mjs";
import { matchTurn, eligible } from "../desktop/src/codex-check.mjs";
import { hash, loadPilot, scan } from "../scripts/mac-capture/queue.mjs";

const me = {
  agent_id: "a",
  hive_id: "h",
  workspace_id: "w",
  trust_tier: "vendor",
  member_id: "m",
};
const hook = realpathSync("desktop/src/project-hook.py");
const uuid = randomUUID;
function history(id, text, reply) {
  return {
    id,
    rootTurnId: id,
    status: "completed",
    error: null,
    items: [
      { type: "userMessage", content: [{ type: "text", text }] },
      { type: "agentMessage", text: "thinking", phase: "commentary" },
      { type: "agentMessage", text: reply, phase: "final_answer" },
    ],
  };
}
test("require persistent top-level desktop chat, exact project, turn and message hashes", () => {
  const chat = uuid(),
    id = uuid(),
    cwd = "/test";
  const t = {
    id: chat,
    sessionId: chat,
    cwd,
    originator: "Codex Desktop",
    source: "vscode",
    ephemeral: false,
    parentThreadId: null,
    attachedToThreadId: null,
    forkedFromId: null,
    threadSource: null,
  };
  assert.ok(eligible(t, cwd, chat));
  for (const x of [
    { cwd: "/other" },
    { id: uuid() },
    { ephemeral: true },
    { parentThreadId: uuid() },
    { attachedToThreadId: uuid() },
    { source: "subAgent" },
    { originator: "other" },
    { threadSource: "suggestion" },
  ])
    assert.ok(!eligible({ ...t, ...x }, cwd, chat));
  const h = history(id, "Hi", "Yes");
  const e = { turn: id, prompt: hash("Hi"), reply: hash("Yes") };
  assert.deepEqual(matchTurn(e, h), { prompt: "Hi", reply: "Yes" });
  for (const x of [
    { status: "inProgress" },
    { rootTurnId: uuid() },
    { id: uuid() },
    { items: h.items.slice(1) },
    { items: [...h.items, ...h.items] },
    { items: history(id, "Hi", "No").items },
  ])
    assert.ok(!matchTurn(e, { ...h, ...x }));
});

async function setup(t, client = "codex") {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "native-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sent = [],
    checks = [],
    records = new Map();
  const sink = {
    me,
    async deliver(p, e, b) {
      sent.push([p.id, e.path, b.toString()]);
      return { note: p.id };
    },
    async check(p, e) {
      checks.push(e.id);
    },
  };
  const options = {
    root,
    resumeFile: join(root, "approved"),
    hook,
    login: async () => sink,
    inspectTurn: async (folder, e) => {
      const data = records.get(e.turn);
      if (!data || data.chat !== e.chat) return null;
      return matchTurn(e, data.history);
    },
  };
  const cap = captureEngine(options);
  await cap.start(client);
  const folder = cap.view().folder;
  assert.throws(() => scan(loadPilot(root, cap.view().id)), /desktop/);
  const put = (path, data) => writeFileSync(join(folder, path), data);
  const emit = (hook_event_name, session_id, turn_id, fields = {}) =>
    execFileSync(
      "python3",
      ["-I", "-B", join(folder, ".codex/project-hook.py")],
      {
        cwd: folder,
        input: JSON.stringify({
          cwd: folder,
          session_id,
          turn_id,
          hook_event_name,
          ...fields,
        }),
      },
    );
  const begin = (chat, prompt = "test", reply = "received") => {
    const id = uuid();
    records.set(id, { chat, history: history(id, prompt, reply) });
    emit("UserPromptSubmit", chat, id, { prompt });
    return () => emit("Stop", chat, id, { last_assistant_message: reply });
  };
  return {
    cap,
    sink,
    folder,
    put,
    emit,
    begin,
    records,
    options,
    sent,
    checks,
  };
}
test("same folder keeps two live chats separate, including resumed text and per-turn file snapshots", async (t) => {
  const { cap, folder, put, begin, sent, checks, options } = await setup(t);
  const a = uuid(),
    b = uuid();
  put("unchanged.md", "not sent");
  const end = begin(a, "one", "first");
  put("fruit.csv", "apricot 37");
  end();
  end();
  const two = begin(b, "two", "second");
  put("fruit.csv", "apricot 38");
  put("summary.md", "new");
  two();
  put("fruit.csv", "later");
  begin(a, "three", "third")();
  await cap.tick();
  await cap.tick();
  assert.equal(cap.view().chats, 2);
  assert.equal(cap.view().files, 3);
  assert.equal(sent.length, 9);
  const idFor = (v) => sent.find((x) => x[2] === v)[0];
  assert.equal(idFor("one"), idFor("three"));
  assert.notEqual(idFor("one"), idFor("two"));
  assert.equal(idFor("apricot 37"), idFor("one"));
  assert.equal(idFor("apricot 38"), idFor("two"));
  assert.equal(cap.view().note, idFor("three"));
  assert.equal(readdirSync(folder).filter((x) => x.endsWith(".txt")).length, 0);
  await cap.verify(2);
  assert.equal(cap.view().verified, 0);
  await cap.verify(3);
  assert.equal(checks.length, 9);
  assert.equal(cap.view().verified, 9);
  cap.pause();
  const restored = captureEngine(options);
  assert.equal(restored.view().active, false);
  await restored.resume();
  assert.equal(restored.view().chats, 2);
  assert.equal(sent.length, 9);
});
test("only paired, confirmed user turns are eligible, with no ambient scan", async (t) => {
  const { cap, emit, put, sent, begin, records, folder } = await setup(t);
  put("unrelated.md", "private");
  emit("Stop", uuid(), uuid(), { last_assistant_message: "orphan" });
  const id = uuid();
  emit("UserPromptSubmit", id, uuid(), { agent_id: "sub", prompt: "child" });
  begin(
    uuid(),
    "This is an app-generated request for a suggested next user message. Test",
  )();
  begin(uuid(), "not persisted", "ignore")();
  records.clear();
  await cap.tick();
  assert.deepEqual(sent, []);
  begin(uuid(), "hi", "ok")();
  await cap.tick();
  assert.equal(sent.length, 2);
  assert.equal(cap.view().chats, 1);
  assert.ok(!readdirSync(folder).includes("001.prompt.txt"));
});
test("unsafe paths, overlap and tampered snapshots never become file uploads", async (t) => {
  const { cap, begin, folder, put, sent } = await setup(t);
  const end = begin(uuid());
  put("secrets.json", "no");
  put(".hidden", "no");
  symlinkSync(".hidden", join(folder, "unsafe.txt"));
  linkSync(join(folder, ".hidden"), join(folder, "hard.txt"));
  end();
  const a = begin(uuid()),
    b = begin(uuid());
  put("shared.md", "ambiguous");
  a();
  b();
  await cap.tick();
  assert.equal(
    sent.filter((x) => x[2] === "no" || x[2] === "ambiguous").length,
    0,
  );
  assert.ok(cap.view().issues > 0);
  const last = begin(uuid());
  put("fresh.csv", "safe");
  last();
  renameSync(join(folder, ".hive-turns"), join(folder, ".swapped"));
  symlinkSync(".swapped", join(folder, ".hive-turns"));
  await cap.tick();
  assert.ok(cap.view().error);
  assert.ok(!sent.some((x) => x[2] === "safe"));
});
test("native delivery retries the pending receipt without changing notes or resending the prompt", async (t) => {
  const { cap, sink, begin, sent } = await setup(t);
  const original = sink.deliver;
  sink.deliver = async (p, e, b) => {
    if (e.kind === "reply") throw Error("offline");
    return original(p, e, b);
  };
  begin(uuid())();
  await cap.tick();
  assert.equal(sent.length, 1);
  assert.equal(cap.view().pending, 1);
  sink.deliver = original;
  await cap.retry();
  assert.equal(sent.length, 2);
  assert.equal(sent[0][0], sent[1][0]);
  assert.equal(cap.view().pending, 0);
});
test("overlapping valid turns keep text without claiming shared file edits", async (t) => {
  const { cap, begin, put, sent } = await setup(t);
  const one = begin(uuid()),
    two = begin(uuid());
  put("both.md", "ambiguous");
  one();
  two();
  await cap.tick();
  assert.equal(sent.length, 4);
  assert.equal(cap.view().issues, 2);
  assert.equal(cap.view().files, 0);
  await cap.verify(2);
  assert.equal(cap.view().verified, 0);
});
test("a stale marker or altered snapshot blocks the whole batch", async (t) => {
  const { cap, folder, put, begin, sent } = await setup(t);
  const done = begin(uuid());
  put("a.txt", "before");
  done();
  put(".hive-turns/" + hash("before") + ".blob", "after");
  await cap.tick();
  assert.ok(cap.view().error);
  assert.equal(sent.length, 0);
  put(".hive-turns/" + hash("before") + ".blob", "before");
  put(".hive-pilot", uuid());
  await cap.retry();
  assert.ok(cap.view().error);
  assert.equal(sent.length, 0);
});
test("a missing stop remains pending and an interrupt creates a gap without a fabricated reply", async (t) => {
  const { cap, begin, emit, records, sent } = await setup(t);
  const chat = uuid();
  begin(chat);
  const [id] = records.keys();
  await cap.tick();
  assert.equal(cap.view().pending, 1);
  emit("Interrupt", chat, id);
  await cap.tick();
  assert.equal(sent.length, 0);
  assert.equal(cap.view().issues, 1);
  assert.equal(cap.view().pending, 0);
});
test("a Codex turn staged while closed is delivered once on startup, without resuming manually", async (t) => {
  const { cap, begin, put, options, sent } = await setup(t);
  cap.stop();
  const end = begin(uuid(), "after quit", "done");
  put("turn.txt", "synthetic");
  end();
  for (let i = 0; i < 2; i++) {
    const next = captureEngine(options);
    await next.restore();
    await next.tick();
    assert.equal(next.view().active, true);
    assert.equal(next.view().chats, 1);
    assert.equal(sent.length, 3);
    next.stop();
  }
});
test("automatic startup does not enable a project with a changed hook", async (t) => {
  const { cap, put, options, sent } = await setup(t);
  cap.stop();
  put(".codex/hooks.json", "{}");
  const next = captureEngine(options);
  await next.restore();
  assert.ok(next.view().error);
  assert.equal(next.view().active, false);
  assert.equal(sent.length, 0);
});
test("shared folder: simultaneous same-name writes, separate notes, verified readback and restart", async (t) => {
  const { cap, folder, put, begin, sent, checks, options } = await setup(
    t,
    "shared",
  );
  const chat = uuid();
  const finish = begin(chat, "codex one", "codex reply");
  const starter = await cap.starter();
  const sub = readdirSync(join(folder, "Cowork"))[0];
  const area = "Cowork/" + sub + "/";
  assert.ok(starter.includes(area));
  put(area + "001.prompt.txt", "cowork one");
  put(area + "001.reply.txt", "cowork reply");
  put(area + "fruit.csv", "plum");
  put("fruit.csv", "mint");
  await cap.tick();
  assert.equal(sent.length, 3);
  finish();
  await cap.tick();
  const idFor = (v) => sent.find((x) => x[2] === v)[0];
  const a = idFor("codex one"),
    b = idFor("cowork one");
  assert.notEqual(a, b);
  assert.equal(idFor("mint"), a);
  assert.equal(idFor("plum"), b);
  assert.equal(sent.length, 6);
  await cap.verify({ codex: 1, cowork: 1 });
  assert.equal(cap.view().verified, 6);
  assert.equal(checks.length, 6);
  await cap.verify({ codex: 2, cowork: 0 });
  assert.equal(cap.view().verified, 0);
  cap.stop();
  const second = captureEngine(options);
  await second.restore();
  assert.equal(second.view().active, true);
  const end = begin(chat, "codex two", "codex reply two");
  put("fruit.csv", "mint two");
  put(area + "002.prompt.txt", "cowork two");
  put(area + "002.reply.txt", "cowork reply two");
  put(area + "fruit.csv", "plum two");
  end();
  second.pause();
  const third = captureEngine(options);
  await third.restore();
  assert.equal(third.view().active, false);
  assert.equal(sent.length, 6);
  await third.resume();
  await third.tick();
  assert.equal(sent.length, 12);
  assert.equal(idFor("mint two"), a);
  assert.equal(idFor("plum two"), b);
  assert.notEqual(await third.starter(), starter);
  const other = readdirSync(join(folder, "Cowork")).find(
    (name) => name !== sub,
  );
  put("Cowork/" + other + "/001.prompt.txt", "next chat");
  put("Cowork/" + other + "/001.reply.txt", "next answer");
  await third.tick();
  assert.ok(![a, b].includes(idFor("next chat")));
  await third.verify({ codex: 2, cowork: 3 });
  assert.equal(third.view().verified, 14);
  put(area + "001.reply.txt", "overwritten");
  await third.tick();
  assert.equal(third.view().cowork.paired, false);
  assert.equal(third.view().codex.verified, 6);
  assert.equal(third.view().verified, 0);
});

test("shared folder: a failed upload cannot block the other client or duplicate a receipt", async (t) => {
  const { cap, folder, put, begin, sent, sink } = await setup(t, "shared");
  await cap.starter();
  const area = "Cowork/" + readdirSync(join(folder, "Cowork"))[0] + "/";
  put(area + "001.prompt.txt", "plum");
  put(area + "001.reply.txt", "pear");
  const deliver = sink.deliver;
  sink.deliver = async (p, e, b) => {
    if (b.toString() === "pear") throw Error("offline");
    return deliver(p, e, b);
  };
  begin(uuid())();
  await cap.tick();
  assert.equal(sent.length, 3);
  assert.ok(cap.view().cowork.error);
  assert.ok(cap.view().codex.paired);
  sink.deliver = deliver;
  await cap.retry();
  assert.equal(sent.length, 4);
  assert.ok(cap.view().cowork.paired);
  put(".codex/hooks.json", "changed");
  put(area + "test.txt", "still works");
  await cap.tick();
  assert.ok(cap.view().codex.error);
  assert.equal(sent.at(-1)[2], "still works");
});

test("shared folder: reject linked or unregistered Cowork input and forged Codex paths", async (t) => {
  const { cap, folder, put, begin, sent } = await setup(t, "shared");
  await cap.starter();
  const area = join(folder, "Cowork", readdirSync(join(folder, "Cowork"))[0]);
  const finish = begin(uuid());
  put("test.txt", "mint");
  finish();
  const dir = join(folder, ".hive-turns");
  const file = join(
    dir,
    readdirSync(dir).find((n) => n.endsWith(".json")),
  );
  const event = JSON.parse(readFileSync(file));
  event.files = { "cOwOrK/test.txt": event.files["test.txt"] };
  writeFileSync(file, JSON.stringify(event));
  put("Cowork/unregistered.txt", "not a chat");
  put(".untouched", "private");
  renameSync(area, area + "-moved");
  symlinkSync(area + "-moved", area);
  await cap.tick();
  assert.ok(cap.view().codex.error);
  assert.ok(cap.view().cowork.error);
  assert.equal(sent.length, 0);
  rmSync(area);
  renameSync(area + "-moved", area);
  writeFileSync(join(area, ".hive-pilot"), uuid());
  await cap.retry();
  assert.ok(cap.view().cowork.error);
  assert.equal(sent.length, 0);
});

test("shared verification failure stays visible and identities cannot change on restart", async (t) => {
  const { cap, put, folder, begin, options, sent, sink } = await setup(
    t,
    "shared",
  );
  await cap.starter();
  const area = "Cowork/" + readdirSync(join(folder, "Cowork"))[0] + "/";
  put(area + "001.prompt.txt", "plum");
  put(area + "001.reply.txt", "pear");
  begin(uuid())();
  await cap.tick();
  await cap.verify({ codex: 2, cowork: 1 });
  await cap.tick();
  assert.ok(cap.view().codex.error);
  assert.equal(cap.view().cowork.verified, 2);
  await cap.verify({ codex: 1, cowork: 1 });
  assert.equal(cap.view().verified, 4);
  cap.stop();
  put(area + "unapproved.txt", "never send");
  sink.me = { ...me, workspace_id: "other" };
  const restored = captureEngine(options);
  await restored.restore();
  assert.equal(restored.view().active, false);
  assert.equal(sent.length, 4);
  assert.equal(await restored.starter(), undefined);
});
