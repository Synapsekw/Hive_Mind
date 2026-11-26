// The pure half of the files import: which files the vault's notes mention,
// which note each file lives under, and where it is stored. No network here;
// scripts/import-files/store.mjs does the talking. Spec:
// docs/superpowers/specs/2026-11-26-vault-files-import-design.md
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { parseNote } from "../import-vault.mjs";

export const MAX_FILE_BYTES = 2147483648;
export const MAX_NOTE_BYTES = 1_000_000;

const lower = (s) => s.toLowerCase();
const clean = (p) =>
  p
    .replaceAll("\\", "/")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
const under = (rel, pattern) =>
  rel === pattern || rel.startsWith(`${pattern}/`);
const ext = (p) => {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(p);
  return m ? m[1].toLowerCase() : "";
};

// ------------------------------------------------------------------ walking

export function walkVault(folder, { include = [], exclude = [] } = {}) {
  const inc = include.map(clean).filter(Boolean);
  const exc = exclude.map(clean).filter(Boolean);
  const pick = (rel) => {
    const r = lower(rel);
    if (exc.some((p) => under(r, p))) return false;
    return inc.length === 0 || inc.some((p) => under(r, p));
  };
  const notes = [];
  const files = [];
  const walk = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const full = join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(full, r);
      else if (!e.isFile()) continue;
      else if (/\.md$/i.test(e.name)) {
        if (statSync(full).size > MAX_NOTE_BYTES) continue;
        notes.push({
          path: r,
          body: parseNote(readFileSync(full, "utf8"), r).body,
        });
      } else if (pick(r)) files.push({ path: r, size: statSync(full).size });
    }
  };
  walk(folder, "");
  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return { notes: notes.sort(byPath), files: files.sort(byPath) };
}

// ------------------------------------------------------------------ index

export function fileIndex(files) {
  const byPath = new Map();
  const byName = new Map();
  const extensions = new Set();
  for (const { path } of files) {
    byPath.set(lower(path), path);
    const name = lower(posix.basename(path));
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(path);
    if (ext(path)) extensions.add(ext(path));
  }
  for (const list of byName.values()) list.sort();
  return { byPath, byName, extensions };
}

// ------------------------------------------------------------------ mentions

const WIKI = /!?\[\[([^\]\n]+?)\]\]/g;
const LINK = /!?\[[^\]\n]*\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;

const tidy = (raw) => {
  let t = raw.trim();
  if (t.startsWith("<") && t.endsWith(">")) t = t.slice(1, -1);
  t = t.split("|")[0].split("#")[0].trim();
  try {
    t = decodeURIComponent(t);
  } catch {
    // Not percent-encoded after all; keep it as written.
  }
  return t.replace(/^\.\//, "");
};
const isFileTarget = (t) =>
  t && !/^[a-z][a-z0-9+.-]*:/i.test(t) && ext(t) && ext(t) !== "md";

export function findMentions(body) {
  const out = [];
  for (const m of body.matchAll(WIKI)) {
    const t = tidy(m[1]);
    if (isFileTarget(t)) out.push({ target: t, how: "wiki" });
  }
  for (const m of body.matchAll(LINK)) {
    const t = tidy(m[1]);
    if (isFileTarget(t)) out.push({ target: t, how: "link" });
  }
  return out;
}

// A path written out in the text: find each ".ext" the vault has, then look
// back for the longest run that names a real file, vault-relative or relative
// to the note's folder. Only runs containing "/" count (spec, rule 3).
const STOP = new Set([
  "\n",
  "`",
  '"',
  "(",
  ")",
  "<",
  ">",
  "[",
  "]",
  "|",
  "*",
  "\t",
]);
export function findPathMentions(body, notePath, index) {
  if (index.extensions.size === 0) return [];
  const exts = [...index.extensions].map((e) =>
    e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  const re = new RegExp(`\\.(?:${exts.join("|")})(?![A-Za-z0-9])`, "gi");
  const dir = posix.dirname(notePath) === "." ? "" : posix.dirname(notePath);
  const found = new Set();
  for (const m of body.matchAll(re)) {
    const end = m.index + m[0].length;
    let best = null;
    for (let start = m.index - 1; start >= 0 && end - start <= 400; start--) {
      const ch = body[start];
      if (STOP.has(ch)) break;
      if (start > 0 && !(STOP.has(body[start - 1]) || body[start - 1] === " "))
        continue;
      const cand = body.slice(start, end).replace(/^\.\//, "");
      if (!cand.includes("/")) continue;
      const hit =
        index.byPath.get(lower(cand)) ??
        (dir ? index.byPath.get(lower(`${dir}/${cand}`)) : undefined);
      if (hit) best = hit;
    }
    if (best) found.add(best);
  }
  return [...found];
}

// ------------------------------------------------------------------ resolve

export function resolveTarget(target, notePath, index) {
  const dir = posix.dirname(notePath) === "." ? "" : posix.dirname(notePath);
  if (target.includes("/")) {
    const full = index.byPath.get(lower(target));
    if (full) return { status: "ok", path: full, full: true };
    const rel = dir
      ? index.byPath.get(lower(posix.normalize(`${dir}/${target}`)))
      : null;
    if (rel) return { status: "ok", path: rel, full: false };
  }
  const cands = index.byName.get(lower(posix.basename(target))) ?? [];
  const fitting = target.includes("/")
    ? cands.filter((c) => lower(c).endsWith(`/${lower(target)}`))
    : cands;
  if (fitting.length === 0) return { status: "missing" };
  if (fitting.length === 1)
    return { status: "ok", path: fitting[0], full: false };
  const here = fitting.filter(
    (c) => (posix.dirname(c) === "." ? "" : posix.dirname(c)) === dir,
  );
  if (here.length === 1) return { status: "ok", path: here[0], full: false };
  const depth = (p) => p.split("/").length;
  const min = Math.min(...fitting.map(depth));
  const shortest = fitting.filter((c) => depth(c) === min);
  if (shortest.length === 1)
    return { status: "ok", path: shortest[0], full: false };
  return { status: "ambiguous", candidates: fitting };
}

export function collectMentions(notes, index) {
  const byFile = new Map();
  const ambiguous = [];
  const missing = [];
  for (const n of notes) {
    const hits = new Map(); // file path -> full?
    const add = (path, full) =>
      hits.set(path, (hits.get(path) ?? false) || full);
    for (const m of findMentions(n.body)) {
      const r = resolveTarget(m.target, n.path, index);
      if (r.status === "ok") add(r.path, r.full);
      else if (r.status === "ambiguous")
        ambiguous.push({
          note: n.path,
          target: m.target,
          candidates: r.candidates,
        });
      else missing.push({ note: n.path, target: m.target });
    }
    for (const p of findPathMentions(n.body, n.path, index)) add(p, true);
    for (const [path, full] of hits) {
      if (!byFile.has(path)) byFile.set(path, []);
      byFile.get(path).push({ note: n.path, full });
    }
  }
  return { byFile, ambiguous, missing };
}

// ------------------------------------------------------------------ home

export function chooseHome(mentions, hiveNotes) {
  const inHive = mentions
    .filter((m) => hiveNotes.has(m.note))
    .map((m) => ({ ...m, ...hiveNotes.get(m.note) }))
    .sort((a, b) =>
      a.created_at < b.created_at
        ? -1
        : a.created_at > b.created_at
          ? 1
          : a.note < b.note
            ? -1
            : a.note > b.note
              ? 1
              : 0,
    );
  if (inHive.length === 0) return { home: null, refs: [] };
  const home = inHive.find((m) => m.full) ?? inHive[0];
  return {
    home: { note: home.note, id: home.id },
    refs: inHive
      .filter((m) => m !== home)
      .map((m) => ({ note: m.note, id: m.id })),
  };
}

// ------------------------------------------------------------------ key, mime

const SAFE = /^[A-Za-z0-9_ !\-.*'()&$@=;:+,?]+$/;
const asciiSegment = (seg) => {
  if (SAFE.test(seg)) return seg;
  const hash = createHash("sha256").update(seg).digest("hex").slice(0, 8);
  const dot = seg.lastIndexOf(".");
  const [stem, tail] =
    dot > 0 ? [seg.slice(0, dot), seg.slice(dot)] : [seg, ""];
  const fold = (s) =>
    s
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9_ !\-.*'()&$@=;:+,?]/g, "_");
  return `${fold(stem)}-${hash}${fold(tail)}`;
};
export function storageKey(memberId, workspaceId, relPath) {
  return [memberId, workspaceId, ...relPath.split("/").map(asciiSegment)].join(
    "/",
  );
}

const MIME = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  svg: "image/svg+xml",
  csv: "text/csv",
  txt: "text/plain",
  html: "text/html",
  json: "application/json",
  zip: "application/zip",
  mp4: "video/mp4",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
};
export const mimeFor = (name) => MIME[ext(name)] ?? null;

// ------------------------------------------------------------------ plan

export function planFiles({
  files,
  byFile,
  hiveNotes,
  existing,
  memberId,
  workspaceId,
  maxBytes = MAX_FILE_BYTES,
}) {
  const actions = [];
  for (const f of files) {
    const mentions = byFile.get(f.path);
    if (!mentions) continue;
    const skip = (reason) =>
      actions.push({ do: "skip", path: f.path, reason, size: f.size });
    const { home, refs } = chooseHome(mentions, hiveNotes);
    if (!home) {
      skip("no note in the hive");
      continue;
    }
    if (f.size > maxBytes) {
      skip("too big");
      continue;
    }
    const key = storageKey(memberId, workspaceId, f.path);
    const had = existing.get(key);
    const refIds = refs.map((r) => r.id);
    if (had) {
      if (Number(had.size_bytes) !== f.size) {
        skip("changed on disk");
        continue;
      }
      const missingRefs = refIds.filter(
        (id) => !had.refs.has(id) && id !== home.id,
      );
      if (missingRefs.length)
        actions.push({
          do: "add-refs",
          path: f.path,
          key,
          fileId: had.id,
          refIds: missingRefs,
        });
      else skip("already there");
      continue;
    }
    actions.push({
      do: "upload",
      path: f.path,
      key,
      size: f.size,
      mime: mimeFor(f.path),
      name: posix.basename(f.path),
      homeId: home.id,
      refIds,
    });
  }
  return actions.sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
}
