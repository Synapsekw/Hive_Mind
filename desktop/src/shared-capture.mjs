import {
  mkdirSync,
  realpathSync,
  lstatSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  isId,
  save,
  status,
  scan,
  flush,
  verify,
  checkIdentity,
} from "../../scripts/mac-capture/queue.mjs";
import {
  collectProject,
  deliverProject,
  projectStatus,
} from "./codex-project.mjs";

const maxChats = 20;

function checkMarker(folder, id) {
  const path = join(folder, ".hive-pilot");
  const stat = lstatSync(path);
  if (
    !stat.isFile() ||
    stat.nlink !== 1 ||
    stat.size !== 36 ||
    realpathSync(path) !== path ||
    readFileSync(path, "utf8") !== id
  )
    throw Error("Wrong capture folder");
}
export function checkShared(p) {
  if (
    p.client !== "shared" ||
    !p.native ||
    !Array.isArray(p.cowork) ||
    p.cowork.length > maxChats
  )
    throw Error("Wrong project");
  checkMarker(p.folder, p.id);
}

export function initShared(p) {
  mkdirSync(join(p.folder, "Cowork"), { mode: 0o700 });
  p.cowork = [];
  save(p);
}

function chatFolder(p, id) {
  return join(p.folder, "Cowork", id);
}

export function newStarter(p) {
  checkShared(p);
  const parent = join(p.folder, "Cowork");
  if (realpathSync(parent) !== parent || p.cowork.length >= maxChats)
    throw Error("Check the Cowork folder or start a new project");
  const id = randomUUID(),
    folder = chatFolder(p, id);
  mkdirSync(folder, { mode: 0o700 });
  writeFileSync(join(folder, ".hive-pilot"), id, { flag: "wx", mode: 0o600 });
  p.cowork.push({ id, events: [], issues: [] });
  save(p);
  return [
    "Synthetic Hive capture test. Work only in the shared folder already selected in Cowork (" +
      p.folder +
      ").",
    "For this entire conversation save all your files ONLY in its existing subfolder Cowork/" +
      id +
      "/. Do not inspect other folders, use external connectors or modify hidden files.",
    "On every turn, including this one, write my full message verbatim to 001.prompt.txt and your exact final answer to 001.reply.txt in that subfolder before replying. Use plain UTF-8 with no extra text or newline. Increment both numbers together on each new turn (002, 003, etc.). Never overwrite a turn.",
    "In that same subfolder create mint.txt containing only plum 81. Reply only PLUM-81 ready.",
  ].join(" ");
}

// Child events share the parent's locked journal. No child ever writes its own
// state.json over that journal, or supplies a path or agent from the workspace.
function child(p, c) {
  return {
    id: c.id,
    folder: chatFolder(p, c.id),
    state: p.state,
    me: p.me,
    source: "cowork-assisted",
    client: "shared-cowork",
    events: c.events,
    issues: c.issues,
  };
}
function coworkStatus(p) {
  const rows = p.cowork
    .filter((c) => c.events.length || c.issues.length)
    .map((c) => status(child(p, c)));
  const sum = (k) => rows.reduce((n, row) => n + row[k], 0);
  return {
    chats: rows.length,
    note: rows.findLast((r) => r.note)?.note,
    prompts: sum("prompts"),
    replies: sum("replies"),
    files: sum("files"),
    pending: sum("pending"),
    interrupts: sum("interrupts"),
    issues: rows.flatMap((row) => row.issues),
    complete: rows.length > 0 && rows.every((row) => row.complete),
  };
}

export function sharedStatus(p, health) {
  const summary = (s, h) => ({
    chats: s.chats,
    note: s.note,
    prompts: s.prompts,
    replies: s.replies,
    files: s.files,
    pending: s.pending,
    issues: s.issues.length,
    paired: s.complete,
    verified: h?.verified || 0,
    error: h?.error || "",
  });
  const a = projectStatus(p),
    b = coworkStatus(p);
  const codex = summary(a, health.codex),
    cowork = summary(b, health.cowork);
  return {
    codex,
    cowork,
    chats: a.chats + b.chats,
    prompts: a.prompts + b.prompts,
    replies: a.replies + b.replies,
    files: a.files + b.files,
    pending: a.pending + b.pending,
    issues: a.issues.concat(b.issues),
    interrupts: b.interrupts,
    complete: a.complete && b.complete,
    verified:
      codex.verified && cowork.verified ? codex.verified + cowork.verified : 0,
  };
}

export async function syncShared(
  p,
  { inspectTurn, signal, login, check, expected, health, delivering },
) {
  let connection;
  function sink() {
    // Share a single login, only once a queue actually needs network access.
    return (connection ??= login().then((s) => {
      signal.throwIfAborted();
      checkIdentity(p, s);
      return s;
    }));
  }
  async function run(name, collect, deliver) {
    const state = (health[name] ??= {});
    try {
      const counts = await collect();
      signal.throwIfAborted();
      const total = counts.prompts + counts.replies + counts.files;
      if (!counts.complete || check || total !== state.verified)
        state.verified = 0;
      const turns = expected?.[name];
      if (
        check &&
        (!Number.isSafeInteger(turns) || turns < 1 || turns !== counts.prompts)
      )
        throw Error("Count mismatch");
      if (check || counts.pending) {
        delivering();
        const backend = await sink();
        signal.throwIfAborted();
        state.verified = await deliver(backend, check ? turns : undefined);
      }
      if (check) state.verificationError = "";
      state.error = state.verificationError || "";
    } catch {
      state.verified = 0;
      if (!signal.aborted)
        state.error = check
          ? "Check the turn count, files and connection, then verify again."
          : name === "codex"
            ? "Check the Codex project hooks and connection. Retry to continue."
            : "Check the Cowork output folders and connection. Retry to continue.";
      if (check && !signal.aborted) state.verificationError = state.error;
    }
  }
  await Promise.all([
    run(
      "codex",
      async () => {
        const counts = await collectProject(p, inspectTurn, signal);
        // A running turn isn't an upload yet.
        if (!p.native.chats.some((c) => c.events.some((e) => !e.receipt)))
          counts.pending = 0;
        return counts;
      },
      (backend, n) => deliverProject(p, backend, signal, n),
    ),
    run(
      "cowork",
      () => {
        const budget = { bytes: 100 * 1024 * 1024, entries: 250 };
        for (const c of p.cowork) {
          if (!isId(c.id) || !c.events.every((e) => isId(e.id)))
            throw Error("Bad queue");
          const q = child(p, c);
          checkMarker(q.folder, q.id);
          scan(
            q,
            () => {
              c.issues = q.issues;
              save(p);
            },
            budget,
          );
        }
        return coworkStatus(p);
      },
      async (backend, n) => {
        let total = 0;
        for (const c of p.cowork) {
          if (!c.events.length) continue;
          signal.throwIfAborted();
          const q = child(p, c);
          const row = await flush(q, backend, () => save(p));
          if (n) total += (await verify(q, backend, row.prompts)).verified;
        }
        if (n && !coworkStatus(p).complete)
          throw Error("Incomplete Cowork chats");
        return total;
      },
    ),
  ]);
  signal.throwIfAborted();
}
