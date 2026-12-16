import { spawn, execFileSync } from "node:child_process";
import {
  mkdirSync,
  existsSync,
  copyFileSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { fromCodex } from "./queue.mjs";

export function coworkPrompt(p) {
  if (p.client !== "cowork") throw Error("Expected Cowork pilot");
  return (
    "Synthetic Hive pilot. Use only the local Mac folder " +
    p.folder +
    ". For every turn in this conversation, starting with this one, save my entire message exactly as sent as 001.prompt.txt and your exact final reply as 001.reply.txt before responding. Increment both numbers on each new turn (002, 003, etc.). Never overwrite a turn. No web or external connectors. Create plum.csv there containing name,qty and plum,81 on separate lines. Reply only PLUM-81 ready."
  );
}
export function prepare(p, hook = new URL("./hook.py", import.meta.url)) {
  if (p.client === "exec") return;
  const codex = p.client === "codex";
  const root = codex ? join(p.folder, ".codex") : join(p.state, "plugin");
  const dir = codex ? root : join(root, "hooks");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  copyFileSync(hook, join(dir, "hook.py"));
  const command = codex
    ? 'python3 -B "' + dir.replace(/["$\x60\\]/g, "\\$&") + '/hook.py"'
    : 'python3 -B "${CLAUDE_PLUGIN_ROOT}/hooks/hook.py"';
  const hooks = Object.fromEntries(
    ["UserPromptSubmit", "Stop", ...(codex ? ["Interrupt"] : [])].map((k) => [
      k,
      [{ hooks: [{ type: "command", command }] }],
    ]),
  );
  writeFileSync(join(dir, "hooks.json"), JSON.stringify({ hooks }, null, 2));
  if (!codex) {
    mkdirSync(join(root, ".claude-plugin"));
    writeFileSync(
      join(root, ".claude-plugin/plugin.json"),
      JSON.stringify({
        name: "hive-mac-pilot",
        description:
          "Log synthetic work in a marked Hive pilot folder only. No network access.",
        version: "0.1.0",
      }),
    );
    execFileSync(
      "/usr/bin/zip",
      ["-qr", join(p.state, "hive-mac-pilot.zip"), ".claude-plugin", "hooks"],
      { cwd: root },
    );
  }
}
const bundled =
  "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex";
export async function runExec(
  p,
  prompt,
  exe = existsSync(bundled) ? bundled : "codex",
  args,
  signal,
) {
  if (p.client !== "exec") throw Error("Not a Codex exec pilot");
  const threadFile = join(p.state, "codex-thread");
  const previous = existsSync(threadFile)
    ? readFileSync(threadFile, "utf8")
    : undefined;
  if (
    previous !== undefined &&
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(previous)
  )
    throw Error("Invalid Codex thread");
  signal?.throwIfAborted();
  const number = p.events.filter((e) => e.kind === "prompt").length + 1;
  if (number > 1 && !previous) throw Error("No Codex thread to resume");
  args ??= [
    "exec",
    "--json",
    "--skip-git-repo-check",
    "--ignore-user-config",
    "-s",
    "workspace-write",
    ...(previous ? ["resume", previous] : []),
    "-",
  ];
  const record = (key, value) =>
    writeFileSync(
      join(p.folder, String(number).padStart(3, "0") + "." + key + ".txt"),
      value,
      { mode: 0o600, flag: "wx" },
    );
  record("prompt", prompt);
  // Never propagate the Hive environment to the model process.
  const env = Object.fromEntries(
    ["PATH", "HOME", "USER", "LANG", "TMPDIR", "SHELL"]
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  );
  if (signal) env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
  const child = spawn(exe, args, {
    cwd: p.folder,
    signal,
    env,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const close = once(child, "close").catch(() => [null]);
  child.stdin.on("error", () => {});
  child.stdin.end(prompt);
  let sawThread = false;
  let reply,
    complete = false;
  for await (const line of createInterface({ input: child.stdout })) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (
      event.type === "thread.started" &&
      /^[a-f0-9-]{36}$/.test(event.thread_id)
    ) {
      if (sawThread || (previous && previous !== event.thread_id)) {
        child.kill();
        record("interrupt", "Unexpected Codex thread");
        throw Error("Unexpected Codex thread");
      }
      sawThread = true;
      if (!previous)
        writeFileSync(threadFile, event.thread_id, { mode: 0o600, flag: "wx" });
    }
    const message = fromCodex(event);
    if (message) reply = message;
    if (event.type === "turn.completed") complete = true;
  }
  const [code] = await close;
  if (
    code !== 0 ||
    !complete ||
    !reply ||
    (signal && !sawThread) ||
    signal?.aborted
  ) {
    record("interrupt", "Codex did not return a confirmed final message.");
    throw Error("Codex ended without a confirmed reply");
  }
  record("reply", reply);
  return reply;
}
