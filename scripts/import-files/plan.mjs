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

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const dirOf = (p) => (posix.dirname(p) === "." ? "" : posix.dirname(p));
const isoOf = (mtime) =>
  mtime === undefined ? null : new Date(mtime).toISOString();

// ------------------------------------------------------------------ lists

/** Never in the gallery: scripts, build files, archives, configs. */
export const SKIP_EXTENSIONS = new Set(
  "py sh bat command service conf yaml yml json js mjs css wasm map ttf otf woff woff2 tgz gz zip rar 7z skill canvas".split(
    " ",
  ),
);
/** What --deliverables imports when no note mentions it. */
export const DELIVERABLE_EXTENSIONS = new Set(
  "html htm pdf pptx ppt docx doc xlsx xls csv".split(" "),
);
/** A path through one of these folders is never a deliverable. */
export const SKIP_SEGMENTS = new Set([
  "_source",
  "_superseded",
  "node_modules",
  "dist",
  "build",
  "assets",
]);
/** Office files: their preview is a PDF made by LibreOffice. */
export const OFFICE_EXTENSIONS = new Set(
  "pptx ppt docx doc xlsx xls".split(" "),
);
/** The private note a gallery upload lives in (web/src/app/gallery/upload.ts). */
export const UPLOADS_PATH = "Uploads.md";

export const isClutter = (path) => SKIP_EXTENSIONS.has(ext(path));

// The database accepts a source path that is relative, has no ".." segment and
// is at most 1,024 characters (files_source_path check). Walked paths are
// relative and never ".." by construction; only the length can break it.
const MAX_SOURCE_CHARS = 1024;
const sourceOk = (p) =>
  p.length <= MAX_SOURCE_CHARS &&
  !p.startsWith("/") &&
  !p.split("/").includes("..");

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
      } else if (pick(r)) {
        const st = statSync(full);
        files.push({ path: r, size: st.size, mtime: st.mtimeMs });
      }
    }
  };
  walk(folder, "");
  return { notes: notes.sort(byPath), files: files.sort(byPath) };
}

// ------------------------------------------------------------------ index

export function fileIndex(files) {
  const byPath = new Map(); // lowercase path -> every path with that spelling
  const byName = new Map();
  const extensions = new Set();
  for (const { path } of files) {
    const lp = lower(path);
    if (!byPath.has(lp)) byPath.set(lp, []);
    byPath.get(lp).push(path);
    const name = lower(posix.basename(path));
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(path);
    if (ext(path)) extensions.add(ext(path));
  }
  for (const list of byPath.values()) list.sort();
  for (const list of byName.values()) list.sort();
  return { byPath, byName, extensions };
}

// Exact-case match first, then a single case-insensitive one; several
// case-insensitive matches and no exact one are ambiguous.
function lookupPath(index, p) {
  const list = index.byPath.get(lower(p));
  if (!list) return null;
  const exact = list.find((x) => x === p);
  if (exact) return { path: exact };
  if (list.length === 1) return { path: list[0] };
  return { candidates: list };
}

// ------------------------------------------------------------------ mentions

const WIKI = /!?\[\[([^\]\n]+?)\]\]/g;
const LINK = /!?\[[^\]\n]*\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g;
const TICKS = /`([^`\n/]+)`/g;
const ABS = /^(?:computer|file):\/\//i;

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
const isFileTarget = (t, extensions) =>
  t &&
  !/^[a-z][a-z0-9+.-]*:/i.test(t) &&
  ext(t) &&
  ext(t) !== "md" &&
  !/[*?]/.test(t) &&
  !posix.basename(t).startsWith(".") &&
  (!extensions || extensions.has(ext(t)));

// extensions: Set of lowercase extensions the vault's files have. When given,
// only targets with such an extension count and backticked bare file names are
// read too; when omitted, every non-.md target with an extension counts.
export function findMentions(body, extensions, { byName } = {}) {
  const out = [];
  for (const m of body.matchAll(WIKI)) {
    const t = tidy(m[1]);
    if (isFileTarget(t, extensions)) out.push({ target: t, how: "wiki" });
  }
  for (const m of body.matchAll(LINK)) {
    const t = tidy(m[1]);
    if (ABS.test(t)) {
      const abs = `/${t.replace(ABS, "").replace(/^\/+/, "")}`;
      if (isFileTarget(abs, extensions)) out.push({ target: abs, how: "abs" });
    } else if (isFileTarget(t, extensions))
      out.push({ target: t, how: "link" });
  }
  if (extensions) {
    for (const m of body.matchAll(TICKS)) {
      const t = m[1].trim();
      // `python3 extract.py` is a command, not a file name: a lowercase first
      // word without an extension followed by more words.
      // Unless the vault has a file with exactly that (lowercased) name.
      const command = /^[a-z0-9_-]+\s+\S/.test(t) && !byName?.has(lower(t));
      if (!command && isFileTarget(t, extensions))
        out.push({ target: t, how: "name" });
    }
  }
  return out;
}

// A path written out in the text: find each ".ext" the vault has, then look
// back for the longest run that names a real file, vault-relative or relative
// to the note's folder. Only runs containing "/" count (spec, rule 3).
const BOUNDARY = new Set(" \t\n'\"‘’“”:,;=()[]<>{}`*".split(""));
export function findPathMentions(body, notePath, index) {
  if (index.extensions.size === 0) return [];
  const exts = [...index.extensions].map((e) =>
    e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
  );
  const re = new RegExp(`\\.(?:${exts.join("|")})(?![A-Za-z0-9])`, "gi");
  const dir = posix.dirname(notePath) === "." ? "" : posix.dirname(notePath);
  const found = new Map(); // path -> full?
  for (const m of body.matchAll(re)) {
    const end = m.index + m[0].length;
    let best = null;
    for (let start = m.index - 1; start >= 0 && end - start <= 400; start--) {
      const ch = body[start];
      if (ch === "\n" || ch === "`") break;
      if (start > 0 && !BOUNDARY.has(body[start - 1])) continue;
      if (ch === " " || ch === "\t") continue;
      const cand = body.slice(start, end).replace(/^\.\//, "");
      if (!cand.includes("/")) continue;
      let hit = lookupPath(index, cand);
      let full = true;
      if (!hit && dir) {
        hit = lookupPath(index, posix.normalize(`${dir}/${cand}`));
        full = false;
      }
      if (hit?.path) best = { path: hit.path, full };
    }
    if (best)
      found.set(best.path, (found.get(best.path) ?? false) || best.full);
  }
  return [...found].map(([path, full]) => ({ path, full }));
}

// ------------------------------------------------------------------ resolve

export function resolveTarget(target, notePath, index) {
  const dir = posix.dirname(notePath) === "." ? "" : posix.dirname(notePath);
  if (target.includes("/")) {
    const tries = [[target, true]];
    if (dir) tries.push([posix.normalize(`${dir}/${target}`), false]);
    for (const [p, full] of tries) {
      const hit = lookupPath(index, p);
      if (hit?.path) return { status: "ok", path: hit.path, full };
      if (hit) return { status: "ambiguous", candidates: hit.candidates };
    }
    return { status: "missing" };
  }
  const all = index.byName.get(lower(target)) ?? [];
  const exact = all.filter((c) => posix.basename(c) === target);
  const fitting = exact.length > 0 ? exact : all;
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

// root: the vault's absolute path without a trailing slash; used to read
// computer:// and file:// links that point into the vault.
export function collectMentions(notes, index, { root } = {}) {
  const byFile = new Map();
  const ambiguous = [];
  const missing = [];
  for (const n of notes) {
    const hits = new Map(); // file path -> full?
    const add = (path, full) =>
      hits.set(path, (hits.get(path) ?? false) || full);
    for (const m of findMentions(n.body, index.extensions, index)) {
      let target = m.target;
      if (m.how === "abs") {
        if (!root || !target.startsWith(`${root}/`)) continue;
        target = target.slice(root.length + 1);
      }
      const r = resolveTarget(target, n.path, index);
      if (r.status === "ok") add(r.path, m.how === "abs" ? true : r.full);
      else if (r.status === "ambiguous")
        ambiguous.push({ note: n.path, target, candidates: r.candidates });
      else if (m.how !== "name") missing.push({ note: n.path, target });
    }
    for (const p of findPathMentions(n.body, n.path, index))
      add(p.path, p.full);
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

const SAFE = /^[A-Za-z0-9_ !\-.*'()&$@=;:+,]+$/;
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
      .replace(/[^A-Za-z0-9_ !\-.*'()&$@=;:+,]/g, "_");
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
  htm: "text/html",
  doc: "application/msword",
  ppt: "application/vnd.ms-powerpoint",
  xls: "application/vnd.ms-excel",
  rtf: "application/rtf",
  webm: "video/webm",
  m4v: "video/x-m4v",
  wav: "audio/wav",
  ogg: "audio/ogg",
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
    if (isClutter(f.path)) {
      skip("clutter");
      continue;
    }
    const { home, refs } = chooseHome(mentions, hiveNotes);
    if (!home) {
      skip("no note in the hive");
      continue;
    }
    if (f.size > maxBytes) {
      skip("too big");
      continue;
    }
    if (!sourceOk(f.path)) {
      skip("path too long");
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
      // A note is linked when it is the stored home or already a reference;
      // the stored home never changes.
      const missingRefs = [home.id, ...refIds].filter(
        (id) => !had.refs.has(id) && id !== had.note_id,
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
      sourcePath: f.path,
      fileDate: isoOf(f.mtime),
    });
  }
  return actions.sort(byPath);
}

// ------------------------------------------------------------------ deliverables

export function isDeliverable(path, folder) {
  if (!under(lower(path), clean(folder))) return false;
  if (!DELIVERABLE_EXTENSIONS.has(ext(path))) return false;
  return !path.split("/").some((seg) => SKIP_SEGMENTS.has(lower(seg)));
}

/** The hive's notes by the folder they sit in, oldest first (then by path). */
export function notesByFolder(hiveNotes) {
  const out = new Map();
  for (const [path, n] of hiveNotes) {
    const dir = dirOf(path);
    if (!out.has(dir)) out.set(dir, []);
    out.get(dir).push({ path, id: n.id, created_at: n.created_at });
  }
  for (const list of out.values())
    list.sort((a, b) =>
      a.created_at < b.created_at
        ? -1
        : a.created_at > b.created_at
          ? 1
          : byPath(a, b),
    );
  return out;
}

/**
 * The note an unmentioned file lives in: the oldest note in its folder, else in the nearest
 * folder above it, else the Uploads note. The vault's top is never searched: a note there is
 * about the whole vault, not about this file.
 */
export function nearestHome(path, folders, uploadsId) {
  for (let dir = dirOf(path); dir !== ""; dir = dirOf(dir)) {
    const first = folders.get(dir)?.[0];
    if (first) return { id: first.id, note: first.path };
  }
  return uploadsId ? { id: uploadsId, note: UPLOADS_PATH } : null;
}

export function planDeliverables({
  files,
  byFile,
  hiveNotes,
  existing,
  memberId,
  workspaceId,
  folder,
  uploadsId,
  maxBytes = MAX_FILE_BYTES,
}) {
  const folders = notesByFolder(hiveNotes);
  const actions = [];
  for (const f of files) {
    if (byFile.has(f.path) || !isDeliverable(f.path, folder)) continue;
    const skip = (reason) =>
      actions.push({ do: "skip", path: f.path, reason, size: f.size });
    const key = storageKey(memberId, workspaceId, f.path);
    if (existing.has(key)) {
      skip("already there");
      continue;
    }
    if (f.size > maxBytes) {
      skip("too big");
      continue;
    }
    if (!sourceOk(f.path)) {
      skip("path too long");
      continue;
    }
    const home = nearestHome(f.path, folders, uploadsId);
    if (!home) {
      skip("no note in the hive");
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
      refIds: [],
      sourcePath: f.path,
      fileDate: isoOf(f.mtime),
      deliverable: true,
    });
  }
  return actions.sort(byPath);
}

// ------------------------------------------------------------------ backfill, prune

const sameInstant = (a, b) =>
  a == null || b == null ? a == b : Date.parse(a) === Date.parse(b);

export function planBackfill({ files, existing, memberId, workspaceId }) {
  const out = [];
  for (const f of files) {
    const row = existing.get(storageKey(memberId, workspaceId, f.path));
    if (!row || !sourceOk(f.path)) continue;
    const fileDate = isoOf(f.mtime);
    if (row.source_path === f.path && sameInstant(row.file_date, fileDate))
      continue;
    out.push({ fileId: row.id, path: f.path, sourcePath: f.path, fileDate });
  }
  return out;
}

export const planPrune = (rows) => rows.filter((r) => isClutter(r.name ?? ""));

// ------------------------------------------------------------------ previews

export function previewFor(path) {
  const e = ext(path);
  if (OFFICE_EXTENSIONS.has(e)) return "pdf";
  return e === "html" || e === "htm" ? "html" : null;
}

export const previewKey = (memberId, workspaceId, fileId, kind) =>
  `${memberId}/${workspaceId}/.previews/${fileId}.${kind}`;
