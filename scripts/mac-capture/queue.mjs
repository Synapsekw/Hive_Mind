import {
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  renameSync,
  lstatSync,
  realpathSync,
  openSync,
  fstatSync,
  closeSync,
  constants,
} from "node:fs";
import { join, extname } from "node:path";
import { randomUUID, createHash } from "node:crypto";
export const hash = (b) => createHash("sha256").update(b).digest("hex");
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
export const isId = (x) =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
const write = (path, bytes) => {
  const tmp = path + "." + randomUUID() + ".tmp";
  writeFileSync(tmp, bytes, { mode: 0o600, flag: "wx" });
  renameSync(tmp, path);
};
export const save = (p) =>
  write(join(p.state, "state.json"), JSON.stringify(p));
export function createPilot(root, client, me) {
  if (!["codex", "cowork", "exec", "shared"].includes(client))
    throw Error("Unknown pilot client");
  mkdirSync(root, { recursive: true, mode: 0o700 });
  root = realpathSync(root);
  const id = randomUUID(),
    folder = join(root, client + "-" + id),
    state = join(root, ".queue", id);
  mkdirSync(folder, { mode: 0o700 });
  mkdirSync(state, { recursive: true, mode: 0o700 });
  const p = {
    id,
    folder,
    state,
    client,
    me,
    source:
      client === "exec"
        ? "codex-exec"
        : client === "codex"
          ? "codex-hook"
          : "cowork-assisted",
    events: [],
    issues: [],
    created: new Date().toISOString(),
  };
  write(join(folder, ".hive-pilot"), id);
  save(p);
  return p;
}
export function loadPilot(root, id) {
  if (!isId(id)) throw Error("Expected pilot UUID");
  root = realpathSync(root);
  const state = join(root, ".queue", id);
  const file = join(state, "state.json");
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || realpathSync(file) !== file)
    throw Error("Unsafe pilot state");
  const p = json(file);
  if (
    p.id !== id ||
    state !== p.state ||
    realpathSync(state) !== state ||
    !["codex", "cowork", "exec", "shared"].includes(p.client) ||
    join(root, p.client + "-" + id) !== p.folder ||
    (p.client === "shared" &&
      (!p.native ||
        !Array.isArray(p.cowork) ||
        p.cowork.length > 20 ||
        !p.cowork.every(
          (c) =>
            isId(c.id) &&
            Array.isArray(c.issues) &&
            c.events.every((e) => isId(e.id)),
        ))) ||
    !p.events.every((e) => isId(e.id))
  )
    throw Error("Pilot identity changed");
  return p;
}
export function parseEvent(path) {
  const m = /^([0-9]{3,6})\.(prompt|reply|interrupt)\.txt$/.exec(path);
  return m ? { kind: m[2], turn: Number(m[1]) } : { kind: "file" };
}
export function fromCodex(e) {
  if (
    e.type === "item.completed" &&
    e.item?.type === "agent_message" &&
    e.item.phase !== "commentary"
  )
    return e.item.text;
}
const safeTypes = new Set(
  "txt md csv tsv pdf docx pptx xlsx odt html css js ts py sql json yaml yml xml svg png jpg jpeg gif webp mp3 wav mp4 mov zip rtf".split(
    " ",
  ),
);
export function scan(p, persist = save, budget) {
  if (p.native || p.client === "shared")
    throw Error("Use the desktop preview for Codex projects");
  const previousCount = p.events.length;
  const issues = [];
  const issue = (name, reason) => issues.push({ name, reason });
  const marker = join(p.folder, ".hive-pilot");
  if (
    realpathSync(p.folder) !== p.folder ||
    !lstatSync(marker).isFile() ||
    readFileSync(marker, "utf8") !== p.id
  )
    throw Error("Pilot folder changed");
  const names = new Set();
  function walk(parent, depth) {
    if (depth > 6) {
      issue(parent, "depth");
      return;
    }
    const base = join(p.folder, parent);
    if (realpathSync(base) !== base) throw Error("Linked directory");
    for (const name of readdirSync(base).sort()) {
      if (name.startsWith(".")) continue;
      const path = join(parent, name);
      if (names.size >= 250 || (budget && --budget.entries < 0)) {
        issue(path, "entry limit");
        break;
      }
      names.add(path);
      const file = join(base, name),
        s = lstatSync(file);
      if (s.isDirectory()) {
        walk(path, depth + 1);
        continue;
      }
      if (!s.isFile() || s.nlink !== 1 || realpathSync(file) !== file) {
        issue(path, "unsafe path");
        continue;
      }
      const { kind, turn } = parseEvent(path);
      if (
        kind === "file" &&
        (!safeTypes.has(extname(name).slice(1).toLowerCase()) ||
          /^(credentials?|secrets?|id_rsa|passwords?)(\.|$)/i.test(name))
      ) {
        issue(path, "excluded type");
        continue;
      }
      if (
        !s.size ||
        (budget && (budget.bytes -= s.size) < 0) ||
        s.size > (kind === "file" ? 50 * 1024 * 1024 : 256 * 1024)
      ) {
        issue(path, "size");
        continue;
      }
      const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
      let data;
      try {
        const f = fstatSync(fd);
        if (
          f.ino !== s.ino ||
          f.dev !== s.dev ||
          f.nlink !== 1 ||
          f.size !== s.size
        ) {
          issue(path, "changed");
          continue;
        }
        data = readFileSync(fd);
        if (data.length !== s.size || fstatSync(fd).mtimeMs !== s.mtimeMs) {
          issue(path, "in progress");
          continue;
        }
      } finally {
        closeSync(fd);
      }
      if (
        kind !== "file" &&
        (!turn || !data.toString().trim() || data.toString().includes("\ufffd"))
      ) {
        issue(path, "invalid text");
        continue;
      }
      const sha = hash(data);
      const previous = p.events.findLast((e) => e.path === path);
      if (previous?.sha === sha) continue;
      if (kind !== "file" && previous) {
        issue(path, "changed turn");
        continue;
      }
      const id = randomUUID();
      write(join(p.state, id), data);
      p.events.push({
        id,
        path,
        kind,
        turn,
        sha,
        format: 2,
        size: data.length,
        at: new Date().toISOString(),
      });
    }
  }
  walk("", 0);
  for (const e of p.events)
    if (!names.has(e.path)) issue(e.path, "missing source");
  if (p.client === "cowork" && readdirSync(p.folder).includes(".hook-source"))
    p.source = "claude-hook";
  const changed =
    previousCount !== p.events.length ||
    JSON.stringify(p.issues) !== JSON.stringify(issues);
  p.issues = issues;
  if (changed) persist(p);
  return status(p);
}
export function status(p) {
  const count = (k) => p.events.filter((e) => e.kind === k).length;
  const prompts = count("prompt"),
    replies = count("reply"),
    pending = p.events.filter((e) => !e.receipt).length;
  const consecutive = (k) =>
    p.events
      .filter((e) => e.kind === k)
      .map((e) => e.turn)
      .sort((a, b) => a - b)
      .every((x, i) => x === i + 1);
  return {
    id: p.id,
    folder: p.folder,
    source: p.source,
    prompts,
    replies,
    files: count("file"),
    pending,
    interrupts: count("interrupt"),
    issues: p.issues,
    complete:
      !!prompts &&
      prompts === replies &&
      consecutive("prompt") &&
      consecutive("reply") &&
      !count("interrupt") &&
      !pending &&
      !p.issues.length,
    note: p.events.find((e) => e.receipt)?.receipt?.note,
  };
}
export function checkIdentity(p, sink) {
  if (
    !["workspace_id", "member_id", "hive_id", "agent_id", "trust_tier"].every(
      (k) => p.me[k] && p.me[k] === sink.me[k],
    )
  )
    throw Error("Hive identity changed");
}
export async function verify(p, sink, expectedTurns) {
  checkIdentity(p, sink);
  const s = status(p);
  if (
    expectedTurns !== undefined &&
    (!Number.isSafeInteger(expectedTurns) ||
      expectedTurns <= 0 ||
      s.prompts !== expectedTurns ||
      s.replies !== expectedTurns ||
      !s.complete)
  )
    throw Error(
      "Expected " +
        expectedTurns +
        " paired turns, found " +
        s.prompts +
        " prompts and " +
        s.replies +
        " replies. Check status for gaps.",
    );
  if (p.events.some((e) => !e.receipt)) throw Error("Unsynced pilot items");
  for (const e of p.events) {
    const bytes = readFileSync(join(p.state, e.id));
    if (hash(bytes) !== e.sha) throw Error("Corrupt snapshot");
    await sink.check(p, e, bytes);
  }
  return { ...status(p), verified: p.events.length };
}
export async function flush(p, sink, persist = save) {
  checkIdentity(p, sink);
  for (const e of p.events) {
    if (e.receipt) continue;
    const bytes = readFileSync(join(p.state, e.id));
    if (hash(bytes) !== e.sha) throw Error("Corrupt snapshot");
    e.receipt = await sink.deliver(p, e, bytes);
    persist(p);
  }
  return status(p);
}
