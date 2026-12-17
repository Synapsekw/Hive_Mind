import { test } from "node:test";
import {
  runExec,
  prepare,
  coworkPrompt,
} from "../scripts/mac-capture/client.mjs";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  linkSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  createPilot,
  scan,
  flush,
  status,
  fromCodex,
  verify,
} from "../scripts/mac-capture/queue.mjs";
import { privateNote, formatEntry } from "../scripts/mac-capture/hive.mjs";

test("Codex stream preserves exact prompt and final reply, a failed run has no invented answer", async (t) => {
  const { p } = fixture(t, "exec");
  await runExec(p, "hello", process.execPath, [
    "-e",
    `console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'green'}})); console.log(JSON.stringify({type:'turn.completed'}))`,
  ]);
  assert.equal(readFileSync(join(p.folder, "001.prompt.txt"), "utf8"), "hello");
  assert.equal(readFileSync(join(p.folder, "001.reply.txt"), "utf8"), "green");
  const other = fixture(t, "exec").p;
  await assert.rejects(
    runExec(other, "hi", process.execPath, ["-e", "process.exit(1)"]),
  );
  assert.equal(scan(other).replies, 0);
  assert.equal(status(other).interrupts, 1);
});
test("Codex hook registration stays inside the new project", (t) => {
  const { p } = fixture(t, "codex");
  prepare(p);
  const config = JSON.parse(
    readFileSync(join(p.folder, ".codex/hooks.json"), "utf8"),
  );
  assert.deepEqual(Object.keys(config.hooks).sort(), [
    "Interrupt",
    "Stop",
    "UserPromptSubmit",
  ]);
  assert.equal(scan(p).files, 0);
});
test("verify requires live note and file readbacks for every local receipt without writing", async (t) => {
  const { p, put } = fixture(t);
  turn(put);
  scan(p);
  const client = { me, deliver: async () => ({ note: "id" }) };
  await flush(p, client);
  const seen = [];
  client.check = async (p, e, b) => {
    seen.push(b.toString());
    if (e.kind === "file") throw Error("download failed");
  };
  await assert.rejects(verify(p, client), /download failed/);
  assert.equal(seen.length, 3);
  client.check = async () => {};
  assert.equal((await verify(p, client)).verified, 3);
});
test("Cowork packaging includes a working hook for marked folders without unrecognized events", (t) => {
  const { p } = fixture(t);
  prepare(p);
  const dir = join(p.state, "plugin", "hooks");
  const cfg = JSON.parse(readFileSync(join(dir, "hooks.json"), "utf8"));
  assert.deepEqual(Object.keys(cfg.hooks).sort(), ["Stop", "UserPromptSubmit"]);
  const hook = (hook_event_name, props) =>
    spawnSync("python3", ["-B", join(dir, "hook.py")], {
      input: JSON.stringify({
        cwd: p.folder,
        session_id: "first",
        hook_event_name,
        ...props,
      }),
    });
  assert.equal(hook("UserPromptSubmit", { prompt: "one" }).status, 0);
  hook("UserPromptSubmit", {
    prompt: "should not be collected",
    session_id: "second",
  });
  hook("Stop", { last_assistant_message: "two" });
  const s = scan(p);
  assert.equal(s.source, "claude-hook");
  assert.equal(s.prompts, 1);
  assert.equal(s.replies, 1);
});
test("Codex preserves the native session mapping between turns and never resumes another chat", async (t) => {
  const { p } = fixture(t, "exec");
  const id = randomUUID();
  for (const reply of ["first", "second"]) {
    await runExec(p, "request " + reply, process.execPath, [
      "-e",
      `console.log(JSON.stringify({type:'thread.started',thread_id:'${id}'})); console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:'${reply}'}})); console.log(JSON.stringify({type:'turn.completed'}))`,
    ]);
    scan(p);
  }
  assert.equal(readFileSync(join(p.state, "codex-thread"), "utf8"), id);
  assert.equal(status(p).replies, 2);
  assert.equal(readFileSync(join(p.folder, "002.reply.txt"), "utf8"), "second");
});
const me = {
  agent_id: "a",
  member_id: "m",
  workspace_id: "w",
  hive_id: "h",
  trust_tier: "vendor",
};
function fixture(t, client = "cowork") {
  const dir = mkdtempSync(join(tmpdir(), "pilot-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const p = createPilot(dir, client, me);
  return {
    dir,
    p,
    put: (name, data) => writeFileSync(join(p.folder, name), data),
  };
}
function turn(put) {
  put("001.prompt.txt", "Draft a note");
  put("001.reply.txt", "It is ready.");
  put("report.txt", "draft 1");
}
test("an unpaired reply, missing turn and empty prompt cannot pass as complete", (t) => {
  const { p, put } = fixture(t);
  put("001.prompt.txt", "");
  put("002.reply.txt", "yes");
  scan(p);
  assert.equal(status(p).complete, false);
  assert.ok(status(p).issues.length > 0);
});
test("files replay offline from immutable snapshots, duplicates converge, differing credentials block", async (t) => {
  const { p, put } = fixture(t);
  turn(put);
  scan(p);
  scan(p);
  put("report.txt", "draft 2");
  scan(p);
  const seen = new Map();
  const sink = {
    me,
    async deliver(p, e, bytes) {
      seen.set(e.id, bytes.toString());
      if (seen.size === 2) throw Error("loss");
      return "ok";
    },
  };
  await assert.rejects(
    flush(p, { ...sink, me: { ...me, workspace_id: "else" } }),
    /identity/,
  );
  assert.equal(seen.size, 0);
  await assert.rejects(flush(p, sink), /loss/);
  assert.equal(status(p).complete, false);
  sink.deliver = async (p, e, bytes) => {
    seen.set(e.id, bytes.toString());
    return "confirmed";
  };
  await flush(p, sink);
  await flush(p, sink);
  assert.equal(status(p).complete, true);
  assert.deepEqual(
    [...seen.values()].sort(),
    ["Draft a note", "It is ready.", "draft 1", "draft 2"].sort(),
  );
  assert.equal(status(p).files, 2);
});
test("do not copy links, hidden files or secrets, report unsupported file", (t) => {
  const { dir, p, put } = fixture(t);
  const secret = join(dir, "private");
  writeFileSync(secret, "no");
  symlinkSync(secret, join(p.folder, "report.txt"));
  linkSync(secret, join(p.folder, "hard.txt"));
  symlinkSync(dir, join(p.folder, "linked"));
  put(".env", "no");
  put("identity.pem", "no");
  mkdirSync(join(p.folder, "nested"));
  put("nested/test.csv", "a,b");
  scan(p);
  assert.equal(status(p).files, 1);
  assert.ok(status(p).issues.length >= 3);
});
test("never overwrite a captured turn silently and keep methods distinct", (t) => {
  const { p, put } = fixture(t);
  turn(put);
  scan(p);
  put("001.reply.txt", "edited");
  scan(p);
  assert.equal(status(p).replies, 1);
  assert.equal(status(p).complete, false);
  assert.ok(status(p).issues.length);
  assert.equal(status(p).source, "cowork-assisted");
});
test("native hook only records scoped pilot turns and ignores unrelated sessions", (t) => {
  const { p, put } = fixture(t, "codex");
  const id = randomUUID();
  const run = (event, data = {}) => {
    const r = spawnSync("python3", ["-B", "scripts/mac-capture/hook.py"], {
      input: JSON.stringify({
        hook_event_name: event,
        session_id: id,
        cwd: p.folder,
        ...data,
      }),
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stderr);
  };
  run("UserPromptSubmit", { prompt: "private", cwd: tmpdir() });
  run("UserPromptSubmit", { prompt: "hello", turn_id: "one" });
  run("Stop", { last_assistant_message: "answer", turn_id: "one" });
  run("Stop", { last_assistant_message: "answer", turn_id: "one" });
  run("UserPromptSubmit", { prompt: "repeat", turn_id: "two" });
  run("Interrupt", { turn_id: "two" });
  scan(p);
  assert.equal(status(p).prompts, 2);
  assert.equal(status(p).replies, 1);
  assert.equal(status(p).complete, false);
  assert.equal(status(p).source, "codex-hook");
});
test("Codex JSONL extracts only final user-visible replies and ignores command output", () => {
  assert.equal(
    fromCodex({
      type: "item.completed",
      item: { type: "command_execution", aggregated_output: "no" },
    }),
    undefined,
  );
  assert.equal(
    fromCodex({
      type: "item.completed",
      item: { type: "agent_message", text: "answer" },
    }),
    "answer",
  );
  assert.equal(
    fromCodex({
      type: "item.completed",
      item: { type: "agent_message", phase: "commentary", text: "draft" },
    }),
    undefined,
  );
});
test("refuse changed ownership, held, shared or linked targets", () => {
  const n = {
    workspace_id: "w",
    member_id: "m",
    hive_id: "h",
    written_by_agent: "a",
    effective: "private",
    quarantined: false,
    frontmatter: { pilot: "abc" },
  };
  assert.equal(privateNote(n, me, "abc", []), true);
  for (const patch of [
    { written_by_agent: "b" },
    { workspace_id: "q" },
    { effective: "group" },
    { quarantined: true },
    { frontmatter: {} },
  ])
    assert.equal(privateNote({ ...n, ...patch }, me, "abc", []), false);
  assert.equal(privateNote(n, me, "abc", [{}]), false);
});
test("the one-time Cowork instruction points at a single pilot", (t) => {
  const { p } = fixture(t);
  const prompt = coworkPrompt(p);
  assert.ok(prompt.includes(p.folder));
  assert.ok(!prompt.includes(p.state));
  assert.match(prompt, /001\.prompt\.txt/);
  assert.match(prompt, /001\.reply\.txt/);
});
test("verify can detect an entirely missing turn using an independent count", async (t) => {
  const { p, put } = fixture(t);
  turn(put);
  scan(p);
  const sink = {
    me,
    deliver: async () => ({ note: "id" }),
    check: async () => {},
  };
  await flush(p, sink);
  await assert.rejects(verify(p, sink, 2), /Expected 2/);
  assert.equal((await verify(p, sink, 1)).verified, 3);
});
test("new note entries retain exact whitespace in prompt and response bodies", (t) => {
  const { p, put } = fixture(t);
  const text = "  two spaces\n\n*middle*\n   ";
  put("001.prompt.txt", text);
  scan(p);
  assert.ok(formatEntry(p.events[0], Buffer.from(text)).trim().includes(text));
});
test("a substituted folder marker cannot approve a scan", (t) => {
  const { dir, p, put } = fixture(t);
  const other = join(dir, "marker");
  writeFileSync(other, p.id);
  rmSync(join(p.folder, ".hive-pilot"));
  symlinkSync(other, join(p.folder, ".hive-pilot"));
  put("injected.md", "something");
  assert.throws(() => scan(p), /folder changed/);
  assert.equal(p.events.length, 0);
});
