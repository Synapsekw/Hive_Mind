import {
  closeSync,
  constants,
  copyFileSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { join, extname, basename } from "node:path";
import {
  hash,
  isId,
  save,
  status,
  flush,
  verify,
} from "../../scripts/mac-capture/queue.mjs";

function read(file, max) {
  if (realpathSync(file) !== file) throw Error("Linked path");
  const fd = openSync(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const s = fstatSync(fd);
    if (!s.isFile() || s.nlink !== 1 || s.size > max || !s.size)
      throw Error("Unsafe snapshot");
    const b = readFileSync(fd);
    if (b.length !== s.size) throw Error("Snapshot changed");
    return b;
  } finally {
    closeSync(fd);
  }
}
function check(p) {
  if (
    !["codex", "shared"].includes(p.client) ||
    read(join(p.folder, ".hive-pilot"), 36).toString() !== p.id
  )
    throw Error("Wrong pilot");
}
export function projectConfig(p) {
  const path = join(p.folder, ".codex/project-hook.py").replaceAll(
    "'",
    "'\\''",
  );
  const command = "/usr/bin/python3 -I -B '" + path + "'";
  return {
    hooks: Object.fromEntries(
      ["UserPromptSubmit", "Stop", "Interrupt"].map((name) => [
        name,
        [{ hooks: [{ type: "command", command }] }],
      ]),
    ),
  };
}
export function installProject(p, hook) {
  check(p);
  const dir = join(p.folder, ".codex");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (realpathSync(dir) !== dir || p.native) throw Error("Wrong project");
  mkdirSync(join(p.folder, ".hive-turns"), { mode: 0o700 });
  copyFileSync(hook, join(dir, "project-hook.py"), constants.COPYFILE_EXCL);
  writeFileSync(
    join(dir, "hooks.json"),
    JSON.stringify(projectConfig(p), null, 2),
    { flag: "wx", mode: 0o600 },
  );
  p.native = { chats: [], skipped: [], hook: hash(readFileSync(hook)) };
  save(p);
}
function child(p, c) {
  return {
    ...c,
    state: p.state,
    me: p.me,
    issues: [],
    source: "codex-project",
  };
}
export function projectStatus(p) {
  const native = p.native;
  const rows = native.chats.map((c) => status(child(p, c)));
  const count = (key) => rows.reduce((sum, row) => sum + row[key], 0);
  const issues = native.skipped.concat(native.chats.flatMap((c) => c.gaps));
  return {
    chats: rows.length,
    note: rows[native.latest]?.note,
    prompts: count("prompts"),
    replies: count("replies"),
    files: count("files"),
    pending: count("pending") + (native.waiting || 0),
    interrupts: 0,
    issues,
    complete:
      rows.length > 0 &&
      rows.every((s) => s.complete) &&
      !issues.length &&
      !native.waiting,
  };
}
const sha = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const types = new Set(
  "txt md csv tsv pdf docx pptx xlsx odt html css js ts py sql json yaml yml xml svg png jpg jpeg gif webp mp3 wav mp4 mov zip rtf".split(
    " ",
  ),
);
function validFile(path, digest) {
  return (
    sha(digest) &&
    path.length <= 1024 &&
    path.split("/").length <= 7 &&
    path
      .split("/")
      .every(
        (part) => part && !part.startsWith(".") && !/[\x00-\x1f\\]/.test(part),
      ) &&
    types.has(extname(path).slice(1).toLowerCase()) &&
    !/^(credentials?|secrets?|id_rsa|passwords?)(\.|$)/i.test(basename(path))
  );
}
function append(p, dir, e, text) {
  const native = p.native;
  let chat = native.chats.find((c) => c.chat === e.chat);
  if (!chat) {
    chat = { chat: e.chat, id: randomUUID(), events: [], turns: [], gaps: [] };
    native.chats.push(chat);
  }
  const turn = chat.turns.length + 1;
  const events = [];
  const snapshot = (kind, path, bytes) => {
    const id = randomUUID();
    writeFileSync(join(p.state, id), bytes, { flag: "wx", mode: 0o600 });
    events.push({
      id,
      path,
      kind,
      turn,
      format: 2,
      sha: hash(bytes),
      size: bytes.length,
      at: new Date(e.at).toISOString(),
    });
  };
  for (const kind of ["prompt", "reply"])
    snapshot(kind, turn + "." + kind + ".txt", Buffer.from(text[kind]));
  const files = Object.entries(e.files);
  if (files.length > 250 || (e.gap && files.length))
    throw Error("Bad manifest");
  let size = 0;
  for (const [path, digest] of files) {
    if (
      !validFile(path, digest) ||
      (p.client === "shared" && /^cowork(?:\/|$)/i.test(path))
    )
      throw Error("Unsafe file");
    const bytes = read(join(dir, digest + ".blob"), 50 * 1024 * 1024);
    size += bytes.length;
    if (hash(bytes) !== digest || size > 100 * 1024 * 1024)
      throw Error("Bad snapshot");
    snapshot("file", path, bytes);
  }
  if (e.gap) chat.gaps.push(e.turn);
  chat.events.push(...events);
  chat.turns.push(e.turn);
  native.latest = native.chats.indexOf(chat);
  save(p);
}
export async function collectProject(p, inspectTurn, signal) {
  check(p);
  const n = p.native;
  if (!n) throw Error("Legacy Codex project");
  const config = join(p.folder, ".codex");
  if (
    hash(read(join(config, "project-hook.py"), 128 * 1024)) !== n.hook ||
    read(join(config, "hooks.json"), 16384).toString() !==
      JSON.stringify(projectConfig(p), null, 2)
  )
    throw Error("Changed hook");
  const dir = join(p.folder, ".hive-turns");
  if (realpathSync(dir) !== dir) throw Error("Unsafe inbox");
  const seen = new Set([...n.skipped, ...n.chats.flatMap((c) => c.turns)]);
  const names = readdirSync(dir);
  if (
    names.length > 1500 ||
    names.filter((name) => name.endsWith(".json")).length > 125
  )
    throw Error("Pilot full");
  const events = names
    .filter((name) => name.endsWith(".json") && !seen.has(name.slice(0, -5)))
    .map((name) => {
      const e = JSON.parse(read(join(dir, name), 1024 * 1024));
      if (
        typeof e.chat !== "string" ||
        typeof e.turn !== "string" ||
        !isId(e.chat) ||
        !isId(e.turn) ||
        name !== e.turn + ".json" ||
        !sha(e.prompt) ||
        !Number.isSafeInteger(e.at) ||
        typeof e.gap !== "boolean"
      )
        throw Error("Bad event");
      return e;
    })
    .sort((a, b) => a.at - b.at || a.turn.localeCompare(b.turn));
  const before = n.waiting;
  n.waiting =
    events.length +
    names.filter(
      (name) =>
        name.endsWith(".start") && !names.includes(name.slice(0, -6) + ".json"),
    ).length;
  for (const e of events.slice(0, 5)) {
    signal.throwIfAborted();
    const text = sha(e.reply) ? await inspectTurn(p.folder, e, signal) : null;
    signal.throwIfAborted();
    if (text === undefined && Date.now() - e.at < 120000) break; // App server can lag Stop by one poll.
    n.waiting--;
    if (!text) {
      n.skipped.push(e.turn);
      save(p);
      continue;
    }
    append(p, dir, e, text);
  }
  if (before !== n.waiting) save(p);
  return projectStatus(p);
}
export async function deliverProject(p, sink, signal, expected) {
  let total = 0;
  for (const c of p.native.chats) {
    signal.throwIfAborted();
    if (!isId(c.id) || !c.events.every((e) => isId(e.id)))
      throw Error("Invalid chat queue");
    const queue = child(p, c);
    await flush(queue, sink, () => save(p));
  }
  if (expected === undefined) return 0;
  const view = projectStatus(p);
  if (
    !view.complete ||
    !Number.isSafeInteger(expected) ||
    view.prompts !== expected
  )
    throw Error("Incomplete project");
  for (const c of p.native.chats) {
    signal.throwIfAborted();
    total += (await verify(child(p, c), sink, c.turns.length)).verified;
  }
  return total;
}
