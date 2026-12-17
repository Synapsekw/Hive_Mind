import {
  rmSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  realpathSync,
  lstatSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { parseEnv } from "node:util";
import {
  createPilot,
  loadPilot,
  scan,
  flush,
  status,
  verify,
  checkIdentity,
} from "../../scripts/mac-capture/queue.mjs";
import { coworkPrompt } from "../../scripts/mac-capture/client.mjs";
import {
  installProject,
  projectStatus,
  collectProject,
  deliverProject,
} from "./codex-project.mjs";
import { isSyncPage } from "./sync-page.mjs";
import { acquireLock } from "../../sync/src/lock.ts";

import {
  checkShared,
  initShared,
  sharedStatus,
  newStarter,
  syncShared,
} from "./shared-capture.mjs";

const actions = new Set([
  "shared",
  "path",
  "starter",
  "sample",
  "codexNote",
  "coworkNote",
  "status",
  "import",
  "paste",
  "forget",
  "exec",
  "cowork",
  "codex",
  "next",
  "copy",
  "folder",
  "claude",
  "note",
  "pause",
  "resume",
  "verify",
  "retry",
]);
export function allowedCapture(expected, url, main, action) {
  return main === true && isSyncPage(expected, url) && actions.has(action);
}
export function importToken(source, project) {
  const { HIVE_AGENT_TOKEN: token, SUPABASE_URL: url } = parseEnv(source);
  if (url !== project || !/^hive_[0-9a-f]{64}$/.test(token))
    throw Error("Invalid setup");
  return token;
}

const example = [
  "Synthetic Hive capture test. Create only mint.txt in the current folder containing mint 83. Reply only MINT-83 ready.",
  "Change mint.txt in the same folder to contain mint 84. Reply only MINT-84 ready.",
];
export function captureEngine({
  root,
  resumeFile,
  now = Date.now,
  login,
  execute,
  hook,
  inspectTurn,
  changed = () => {},
}) {
  const pointer = join(root, ".last");
  // The folder pointer is only a shortcut. Permission to restart lives in
  // private app data and must name exactly the same pilot.
  function readId(file) {
    const stat = lstatSync(file);
    if (
      !stat.isFile() ||
      stat.size !== 36 ||
      stat.nlink !== 1 ||
      realpathSync(file) !== file
    )
      throw Error("Invalid pilot pointer");
    return readFileSync(file, "utf8");
  }
  function remember() {
    if (!resumeFile) return;
    issue = "Couldn’t save the startup choice on this Mac. Try Resume again.";
    const tmp = resumeFile + "." + randomUUID() + ".tmp";
    writeFileSync(tmp, p.id, { flag: "wx", mode: 0o600 });
    renameSync(tmp, resumeFile);
    autoResume = true;
  }
  let p,
    autoResume = false,
    retryAt = 0,
    retryDelay = 8000,
    stopped = false,
    active = false,
    busy = "",
    error = "",
    verified = 0,
    health = {},
    controller,
    issue = "";
  if (existsSync(pointer)) {
    try {
      p = loadPilot(root, readId(pointer));
    } catch {
      error = "The last session could not be opened. Start a new session.";
    }
  }
  function view() {
    const s =
      p?.client === "shared"
        ? sharedStatus(p, health)
        : p?.native
          ? projectStatus(p)
          : p
            ? status(p)
            : {};
    return {
      id: p?.id,
      client: p?.client,
      folder: p?.folder,
      chats: s.chats,
      note: s.note,
      active,
      autoResume,
      busy,
      error,
      verified: s.verified ?? verified,
      codex: s.codex,
      cowork: s.cowork,
      prompts: s.prompts || 0,
      replies: s.replies || 0,
      files: s.files || 0,
      pending: s.pending || 0,
      interrupts: s.interrupts || 0,
      issues: s.issues?.length || 0,
      paired: !!s.complete,
    };
  }
  function halt() {
    active = false;
    retryAt = 0;
    controller?.abort();
  }
  function pause() {
    halt();
    error = "";
    try {
      if (resumeFile) rmSync(resumeFile, { force: true });
      autoResume = false;
    } catch {
      error =
        "Transfers stopped, but this Mac could not save Pause. Try Pause again before restarting.";
    }
    changed();
  }
  function stop() {
    stopped = true;
    halt();
  }
  async function work(label, fn) {
    if (busy || stopped) return;
    busy = label;
    error = "";
    controller = new AbortController();
    const signal = controller.signal;
    changed();
    try {
      await fn(signal);
    } catch {
      if (!signal.aborted) error = issue || "Check the connection and retry.";
    } finally {
      controller = undefined;
      busy = "";
      issue = "";
      changed();
    }
  }
  function inspect() {
    issue = "The pilot folder changed or is missing. Check it in Finder.";
    const before = p.events.length;
    const s = scan(p);
    if (before !== p.events.length || !s.complete) verified = 0;
    return s;
  }
  async function locked(signal, fn) {
    const release = acquireLock(join(p.state, "lock"));
    if (!release) throw Error("Another process is capturing");
    try {
      issue = "Check the selected pilot and its folder on this Mac.";
      if (readId(pointer) !== p.id) throw Error("Pilot changed");
      p = loadPilot(root, p.id);
      signal.throwIfAborted();
      await fn();
    } finally {
      release();
    }
  }
  async function authorize(signal) {
    issue =
      "Check the Hive connection. Reconnect if the agent or workspace changed.";
    const sink = await login(signal);
    signal.throwIfAborted();
    return sink;
  }
  async function sync(
    signal,
    { check = false, run = false, expected, initial, onValidated } = {},
  ) {
    await locked(signal, async () => {
      // Login can be slow. Check the identity read under lock, even if the
      // folder is empty and there will be no delivery this time.
      if (initial) {
        issue = "Check the connected Hive agent and workspace.";
        checkIdentity(p, initial);
      }
      if (p.client === "shared") {
        issue = "Check the marked shared folder and connection.";
        checkShared(p);
        onValidated?.();
        await syncShared(p, {
          inspectTurn,
          signal,
          check,
          expected,
          health,
          login: async () => initial || authorize(signal),
          delivering: () => {
            busy = check ? "Verifying" : "Saving to Hive";
            changed();
          },
        });
        return;
      }
      if (p.client === "codex") {
        issue =
          "Check the reviewed project hooks and the marked folder. Legacy projects require the new hook.";
        if (!p.native) throw Error("Legacy pilot");
        const count = projectStatus(p).prompts;
        const s = await collectProject(p, inspectTurn, signal);
        signal.throwIfAborted();
        onValidated?.();
        if (count !== s.prompts || !s.complete || check) verified = 0;
        if (!s.pending && !check) return;
        if (
          !check &&
          !p.native.chats.some((c) => c.events.some((e) => !e.receipt))
        )
          return;
        const sink = initial || (await authorize(signal));
        checkIdentity(p, sink);
        busy = check ? "Verifying" : "Saving to Hive";
        changed();
        issue = check
          ? "Check the total expected turns across all chats and any capture gaps."
          : "Delivery pending. Check the connection and retry.";
        verified = await deliverProject(
          p,
          sink,
          signal,
          check ? expected : undefined,
        );
        return;
      }
      const s = inspect();
      onValidated?.();
      if (check) verified = 0;
      if (!s.pending && !check && !run && !initial) return;
      const sink = initial || (await authorize(signal));
      checkIdentity(p, sink);
      signal.throwIfAborted();
      if (run) {
        const turn = s.prompts;
        if (p.client !== "exec" || turn > 1 || (turn === 1 && !s.complete))
          throw Error("Invalid turn");
        busy = "Running Codex";
        changed();
        issue =
          "Codex could not finish. Check the installed app and subscription sign-in.";
        let failed = false;
        try {
          await execute(p, example[turn], signal);
        } catch {
          failed = true;
        }
        signal.throwIfAborted();
        inspect();
        if (failed)
          error =
            "Codex could not finish. Check the installed app and subscription sign-in.";
      }
      if (status(p).pending) {
        busy = "Saving to Hive";
        changed();
        issue =
          "Delivery pending. Check the connection and that the note is private. Retry to continue.";
        await flush(p, sink);
      }
      if (check) {
        verified = 0;
        const current = status(p);
        issue =
          "The counts differ or an item is missing. Compare the session with your conversation.";
        if (
          !current.complete ||
          expected !== current.prompts ||
          !Number.isSafeInteger(expected) ||
          expected < 1
        )
          throw Error("Incomplete");
        busy = "Verifying";
        changed();
        issue =
          "Could not verify all items in Hive. Check the note and try again.";
        const result = await verify(p, sink, expected);
        signal.throwIfAborted();
        verified = result.verified;
      }
    });
  }
  async function start(client) {
    if (
      active ||
      busy ||
      !["cowork", "codex", "exec", "shared"].includes(client)
    )
      return;
    return work("Connecting", async (signal) => {
      const sink = await authorize(signal);
      issue = "Could not create a private session folder.";
      if (
        existsSync(root) &&
        (lstatSync(root).isSymbolicLink() || realpathSync(root) !== root)
      )
        throw Error("Invalid root");
      const q = join(root, ".queue");
      if (existsSync(q) && lstatSync(q).isSymbolicLink())
        throw Error("Invalid queue");
      const next = createPilot(root, client, sink.me);
      if (client === "codex" || client === "shared") installProject(next, hook);
      if (client === "shared") initShared(next);
      health = {};
      const tmp = join(next.state, "current");
      writeFileSync(tmp, next.id, { flag: "wx", mode: 0o600 });
      renameSync(tmp, pointer);
      p = next;
      verified = 0;
      retryAt = 0;
      autoResume = false;
      remember();
      active = true;
      changed();
      if (client === "exec") await sync(signal, { run: true, initial: sink });
    });
  }
  function resume(automatic = false) {
    if (!p || active || busy || stopped) return;
    retryAt = 0;
    return work("Connecting", async (signal) => {
      let sink;
      try {
        sink = await authorize(signal);
      } catch (cause) {
        // Only retry transient startup sign-in errors. A revoked token,
        // another workspace or a missing folder requires human attention.
        if (
          automatic &&
          !signal.aborted &&
          /^Hive sign-in failed: (the hive is not reachable|429|5\\d\\d)$/.test(
            cause?.message,
          )
        ) {
          retryAt = now() + retryDelay;
          retryDelay = Math.min(retryDelay * 2, 300000);
          issue = "Waiting for Hive. Capture will retry automatically.";
        }
        throw cause;
      }
      signal.throwIfAborted();
      checkIdentity(p, sink);
      await sync(signal, {
        initial: sink,
        onValidated: () => {
          signal.throwIfAborted();
          if (automatic) {
            if (readId(resumeFile) !== p.id) throw Error("Approval changed");
          } else remember();
          active = true;
          retryDelay = 8000;
          changed();
        },
      });
    });
  }
  function restore() {
    if (!p || !resumeFile || active || busy || stopped) return;
    retryAt = 0;
    try {
      if (readId(resumeFile) !== p.id) return;
    } catch {
      return; // Explicit pause, legacy installation or unreadable preference.
    }
    autoResume = true;
    return resume(true);
  }
  return {
    start,
    view,
    pause,
    stop,
    restore,
    sample: () => example[0],
    starter: async () => {
      if (!active || busy || p?.client !== "shared") return;
      let prompt;
      await work("Preparing starter", (signal) =>
        locked(signal, () => {
          issue =
            "Check the Cowork folder. Each project supports up to 20 starters.";
          prompt = newStarter(p);
        }),
      );
      return prompt;
    },
    instruction: () => (p?.client === "cowork" ? coworkPrompt(p) : ""),
    tick: () => {
      if (retryAt && now() >= retryAt) return restore();
      if (active && !busy && !error)
        return work("Checking folder", (signal) => sync(signal));
    },
    resume: () => resume(),
    retry: () =>
      active ? work("Retrying", (signal) => sync(signal)) : undefined,
    next: () =>
      active && p.client === "exec" && view().prompts === 1 && view().paired
        ? work("Running Codex", (signal) => sync(signal, { run: true }))
        : undefined,
    verify: (n) =>
      active
        ? work("Verifying", (signal) =>
            sync(signal, { check: true, expected: n }),
          )
        : undefined,
    clear: () => {
      pause();
      if (error) throw Error("Cannot clear capture preference");
      rmSync(pointer, { force: true });
      p = undefined;
      verified = 0;
      error = "";
      changed();
    },
  };
}
