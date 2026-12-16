#!/usr/bin/env node
// Put the files a vault's notes mention into the hive's gallery.
//
//   node --env-file=.env scripts/import-files.mjs <folder> <workspace>
//        [--include <path>]... [--exclude <path>]... [--dry-run] [--json]
//        [--concurrency <n>] [--hive <name>]
//        [--deliverables <folder>]      also import the documents no note mentions under it
//        [--prune [--yes-delete]]       delete your clutter files (asks for the word "delete")
//        [--prune --under <folder>]...  instead delete every vault file under these folders
//        [--backfill]                   give imported files their vault path and date on disk
//
// Each file a note mentions is uploaded once, under the note that first named
// its full path (else the oldest note that mentions it), and referenced from
// every other note that mentions it. Running it again uploads only what is new
// and adds references from notes written since. It never overwrites a file,
// deletes one only under --prune after a yes, and never sets sharing: a file is
// seen by whoever may read its home note (a deliverable's is the oldest note in its
// folder or the nearest folder above, else the private Uploads note), and by no one
// else. It signs in as a person, like scripts/import-vault.mjs. Spec:
// docs/superpowers/specs/2026-11-26-vault-files-import-design.md
//
// Clutter (scripts, build files, archives, configs) is never imported. Every run also makes a
// preview copy where one is missing: a PDF of an Office file (LibreOffice), one self-contained
// page of a web page whose parts sit beside it. Spec of these modes:
// docs/superpowers/specs/2026-12-15-gallery-tidy-design.md
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { bundleHtml } from "./import-files/bundle.mjs";
import { convertToPdf } from "./import-files/convert.mjs";
import {
  collectMentions,
  fileIndex,
  MAX_FILE_BYTES,
  planBackfill,
  planDeliverables,
  planFiles,
  planPrune,
  previewFor,
  previewKey,
  storageKey,
  UPLOADS_PATH,
  walkVault,
} from "./import-files/plan.mjs";
import { restFileStore, sessionKeeper } from "./import-files/store.mjs";
import {
  ownMembership,
  personCredentials,
  personSession,
  terminalPrompts,
} from "./import-vault.mjs";

// The gallery shows a PDF up to this size (web/src/gallery/kind.ts PDF_VIEW_MAX); a bigger
// copy could never be shown, so it is reported instead of uploaded.
export const PDF_PREVIEW_MAX = 25 * 1024 * 1024;

const message = (e) => (e instanceof Error ? e.message : String(e));
const byPath = (x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0);

const emptyReport = () => ({
  uploaded: [],
  refsAdded: [],
  skipped: [],
  ambiguous: [],
  missing: [],
  failed: [],
  bytes: 0,
  prune: null,
  pruned: [],
  backfilled: [],
  previewsMade: [],
  previewsFailed: [],
});

// A file the person uploaded by hand in the gallery: <member>/<workspace>/uploads/<batch uuid>/…
// (web/src/app/gallery/upload.ts).
const HAND_UPLOAD =
  /^[^/]+\/[^/]+\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i;

/**
 * Lists the person's clutter files the vault import recorded (source_path set), asks, then
 * deletes each one's objects and row. A file with no recorded vault path is never offered: it
 * may be a hand upload, an agent's saved file (hive_save_file) or an import from before
 * --backfill. The last two look alike by key, so they are counted for a "run --backfill" hint.
 */
async function pruneFiles({ store, ws, dryRun, confirm, report, under = [] }) {
  const all = await store.listFiles(ws);
  // --under: every file the vault import recorded under one of these folders, whatever its kind.
  const inside = (p) =>
    under.some((d) => p === d || p.startsWith(`${d.replace(/\/+$/, "")}/`));
  const clutter = under.length
    ? all.filter((r) => r.source_path != null && inside(r.source_path))
    : planPrune(all);
  const doomed = clutter
    .filter((r) => r.source_path != null)
    .sort((a, b) =>
      a.source_path < b.source_path
        ? -1
        : a.source_path > b.source_path
          ? 1
          : 0,
    );
  const unrecorded = clutter.filter(
    (r) => r.source_path == null && !HAND_UPLOAD.test(r.storage_path ?? ""),
  ).length;
  const paths = new Map((await store.listNotes(ws)).map((n) => [n.id, n.path]));
  const noteIds = new Set(
    doomed.flatMap((r) => [r.note_id, ...(r.refs ?? [])]).filter(Boolean),
  );
  report.prune = {
    count: doomed.length,
    bytes: doomed.reduce((t, r) => t + (Number(r.size_bytes) || 0), 0),
    notes: [...noteIds].map((id) => paths.get(id) ?? id).sort(),
    files: doomed.map((r) => ({
      name: r.name,
      path: r.source_path,
      size: Number(r.size_bytes) || 0,
    })),
    unrecorded: under.length ? 0 : unrecorded,
    under,
    cancelled: false,
  };
  if (dryRun || doomed.length === 0) return;
  if (!(await confirm(report))) {
    report.prune.cancelled = true;
    return;
  }
  for (const r of doomed) {
    try {
      // The objects (original, then preview) go first, then the row: a failed removal leaves
      // the row, so a re-run still finds and deletes it.
      await store.deleteFileWithObjects(r);
      report.pruned.push({ name: r.name, size: Number(r.size_bytes) || 0 });
    } catch (e) {
      report.failed.push({ path: r.storage_path, error: message(e) });
    }
  }
}

async function backfillFiles({ store, ws, files, memberId, dryRun, report }) {
  const existing = new Map(
    (await store.listFiles(ws)).map((f) => [f.storage_path, f]),
  );
  const todo = planBackfill({ files, existing, memberId, workspaceId: ws });
  for (const t of todo) {
    if (dryRun) {
      report.backfilled.push({ path: t.path });
      continue;
    }
    try {
      await store.setSource(t.fileId, t.sourcePath, t.fileDate);
      report.backfilled.push({ path: t.path });
    } catch (e) {
      report.failed.push({ path: t.path, error: message(e) });
    }
  }
}

/**
 * A preview copy for every Office file and every web page with parts beside it that has none
 * yet. One at a time: LibreOffice is heavy. A failure is reported and tried again next run.
 */
async function makePreviews({
  store,
  ws,
  memberId,
  folder,
  files,
  dryRun,
  planned,
  report,
  convert,
  bundle,
  pdfMax = PDF_PREVIEW_MAX,
}) {
  const local = new Map(
    files.map((f) => [storageKey(memberId, ws, f.path), f.path]),
  );
  const todo = (await store.listFiles(ws))
    .filter(
      (r) =>
        !r.preview_path &&
        previewFor(r.name ?? "") &&
        local.has(r.storage_path),
    )
    .map((r) => ({ id: r.id, path: local.get(r.storage_path) }));
  for (const a of planned)
    if (previewFor(a.path)) todo.push({ id: null, path: a.path });
  todo.sort(byPath);
  for (const { id, path } of todo) {
    const kind = previewFor(path);
    const full = join(folder, path);
    let made = null;
    try {
      if (kind === "html") {
        const b = await bundle(full, { root: folder });
        if (b.status === "self-contained") continue;
        if (b.status !== "bundled") {
          report.previewsFailed.push({ path, reason: b.reason ?? b.status });
          continue;
        }
        if (dryRun) {
          report.previewsMade.push({ path, kind });
          continue;
        }
        const dir = mkdtempSync(join(tmpdir(), "hive-bundle-"));
        made = {
          file: join(dir, "page.html"),
          cleanup: () => rmSync(dir, { recursive: true, force: true }),
        };
        writeFileSync(made.file, b.html);
      } else {
        if (dryRun) {
          report.previewsMade.push({ path, kind });
          continue;
        }
        const c = await convert(full);
        made = { file: c.pdf, cleanup: c.cleanup };
        const bytes = statSync(made.file).size;
        if (bytes > pdfMax) {
          report.previewsFailed.push({
            path,
            reason: `PDF copy too big to preview (${mb(bytes)})`,
          });
          continue;
        }
      }
      const key = previewKey(memberId, ws, id, kind);
      // A copy left by a run whose setPreview failed has no row pointing at it: the store
      // replaces it. One a row's preview_path names is never deleted (store.upload's 409 path).
      await store.upload({
        key,
        localPath: made.file,
        size: statSync(made.file).size,
        mime: kind === "pdf" ? "application/pdf" : "text/html",
      });
      await store.setPreview(id, key);
      report.previewsMade.push({ path, kind });
    } catch (e) {
      report.previewsFailed.push({ path, reason: message(e) });
    } finally {
      made?.cleanup();
    }
  }
}

// Stands in for the Uploads note's id until a real run needs (and makes) it.
const UPLOADS_LATER = "(the Uploads note, made by the real run)";

export async function importFiles({
  folder,
  workspace,
  include = [],
  exclude = [],
  dryRun = false,
  concurrency = 3,
  store,
  memberId,
  maxBytes = MAX_FILE_BYTES,
  onProgress = () => {},
  mode = "import",
  deliverables = null,
  previews = true,
  confirm = async () => false,
  under = [],
  convert = convertToPdf,
  bundle = bundleHtml,
  pdfMax = PDF_PREVIEW_MAX,
}) {
  if (!["import", "prune", "backfill"].includes(mode))
    throw new Error(`Unknown mode "${mode}"`);
  const ws = await store.findWorkspace(workspace);
  if (!ws) throw new Error(`No workspace "${workspace}" of yours in this hive`);
  const report = emptyReport();
  if (mode === "prune") {
    await pruneFiles({ store, ws, dryRun, confirm, report, under });
    return report;
  }
  const { notes, files } = walkVault(folder, { include, exclude });
  if (mode === "backfill") {
    await backfillFiles({ store, ws, files, memberId, dryRun, report });
    return report;
  }

  const { byFile, ambiguous, missing } = collectMentions(
    notes,
    fileIndex(files),
    { root: resolve(folder) },
  );
  report.ambiguous = ambiguous;
  report.missing = missing;
  const hiveNotes = new Map(
    (await store.listNotes(ws)).map((n) => [
      n.path,
      { id: n.id, created_at: n.created_at },
    ]),
  );
  const existing = new Map(
    (await store.listFiles(ws)).map((f) => [
      f.storage_path,
      { ...f, refs: new Set(f.refs) },
    ]),
  );
  const actions = planFiles({
    files,
    byFile,
    hiveNotes,
    existing,
    memberId,
    workspaceId: ws,
    maxBytes,
  });
  if (deliverables) {
    const more = planDeliverables({
      files,
      byFile,
      hiveNotes,
      existing,
      memberId,
      workspaceId: ws,
      folder: deliverables,
      uploadsId: hiveNotes.get(UPLOADS_PATH)?.id ?? UPLOADS_LATER,
      maxBytes,
    });
    // The Uploads note is made only when a file is going to live in it.
    const homeless = more.filter((a) => a.homeId === UPLOADS_LATER);
    if (homeless.length && !dryRun) {
      const uploadsId = await store.ensureUploadsNote(ws);
      for (const a of homeless) a.homeId = uploadsId;
    }
    actions.push(...more);
    actions.sort(byPath);
  }
  report.skipped = actions
    .filter((a) => a.do === "skip")
    .map(({ path, reason, size }) => ({ path, reason, size }));
  const work = actions.filter((a) => a.do !== "skip");
  const uploadedEntry = (a) => ({
    path: a.path,
    size: a.size,
    ...(a.deliverable ? { deliverable: true } : {}),
  });

  if (dryRun) {
    for (const a of work)
      if (a.do === "upload") {
        report.uploaded.push(uploadedEntry(a));
        report.bytes += a.size;
      } else report.refsAdded.push({ path: a.path, count: a.refIds.length });
    if (previews)
      await makePreviews({
        store,
        ws,
        memberId,
        folder,
        files,
        dryRun: true,
        planned: work.filter((a) => a.do === "upload"),
        report,
        convert,
        bundle,
      });
    for (const k of ["previewsMade", "previewsFailed"]) report[k].sort(byPath);
    return report;
  }

  const one = async (a) => {
    if (a.do === "add-refs") {
      await store.insertReferences(a.fileId, a.refIds);
      report.refsAdded.push({ path: a.path, count: a.refIds.length });
      return;
    }
    const local = join(folder, a.path);
    const stamp = () => {
      const st = statSync(local);
      return `${st.size}:${st.mtimeMs}`;
    };
    // Delete an object only when no files row points at it.
    const removeIfNoRow = async () => {
      if (await store.findFileByKey(a.key)) return;
      await store.removeObject(a.key);
    };
    const before = stamp();
    await store.upload({
      key: a.key,
      localPath: local,
      size: a.size,
      mime: a.mime,
    });
    if (stamp() !== before) {
      await removeIfNoRow().catch(() => {});
      throw new Error("changed during upload");
    }
    let id;
    try {
      id = await store.insertFile({
        workspaceId: ws,
        key: a.key,
        name: a.name,
        mime: a.mime,
        size: a.size,
        homeId: a.homeId,
        sourcePath: a.sourcePath,
        fileDate: a.fileDate,
      });
    } catch (e) {
      // The row may have been committed with only the response lost: then the
      // object belongs to it. When we cannot tell, keep the object.
      let row;
      try {
        row = await store.findFileByKey(a.key);
      } catch {
        throw e;
      }
      if (!row) {
        await store.removeObject(a.key).catch(() => {});
        throw e;
      }
      id = row.id;
    }
    try {
      await store.insertReferences(id, a.refIds);
    } catch (e) {
      throw new Error(
        `uploaded; references not added (re-run to add them): ${message(e)}`,
      );
    }
    report.uploaded.push(uploadedEntry(a));
    report.bytes += a.size;
  };

  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < work.length) {
      const a = work[next++];
      try {
        await one(a);
      } catch (e) {
        report.failed.push({ path: a.path, error: message(e) });
      }
      onProgress(++done, work.length, a.path);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  for (const k of ["uploaded", "refsAdded", "failed"]) report[k].sort(byPath);
  if (previews)
    await makePreviews({
      store,
      ws,
      memberId,
      folder,
      files,
      dryRun: false,
      planned: [],
      report,
      convert,
      bundle,
      pdfMax,
    });
  for (const k of ["previewsMade", "previewsFailed"]) report[k].sort(byPath);
  return report;
}

// ------------------------------------------------------------------ CLI

const USAGE =
  "usage: import-files.mjs <folder> <workspace> [--include p]... [--exclude p]... [--dry-run] [--json] [--concurrency n] [--hive name] [--deliverables folder | --prune [--under folder]... [--yes-delete] | --backfill]";

export function parseArgs(argv) {
  const opts = {
    include: [],
    exclude: [],
    dryRun: false,
    json: false,
    concurrency: 3,
    prune: false,
    backfill: false,
    deliverables: null,
    yesDelete: false,
    under: [],
    rest: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(USAGE);
      return v;
    };
    if (a === "--include") opts.include.push(value());
    else if (a === "--exclude") opts.exclude.push(value());
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--hive") opts.hive = value();
    else if (a === "--concurrency") opts.concurrency = Number(value());
    else if (a === "--deliverables") opts.deliverables = value();
    else if (a === "--prune") opts.prune = true;
    else if (a === "--backfill") opts.backfill = true;
    else if (a === "--yes-delete") opts.yesDelete = true;
    else if (a === "--under") opts.under.push(value());
    else opts.rest.push(a);
  }
  const modes = [opts.prune, opts.backfill, opts.deliverables !== null].filter(
    Boolean,
  );
  if (
    opts.rest.length !== 2 ||
    !(opts.concurrency >= 1) ||
    modes.length > 1 ||
    (opts.yesDelete && !opts.prune) ||
    (opts.under.length > 0 && !opts.prune)
  )
    throw new Error(USAGE);
  return opts;
}

const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;

const backfillHint = (n) =>
  `${n} more clutter files have no recorded vault path and are not offered. If they came from the vault, run --backfill first, then --prune again.`;

/** The printed result of --prune: what was (or would be) deleted, and the backfill hint. */
export function pruneLines(report, dryRun) {
  const p = report.prune;
  const deleted = report.pruned.reduce((t, f) => t + f.size, 0);
  const what = p.under?.length ? "files" : "clutter files";
  const lines = [
    p.cancelled
      ? "Prune cancelled: nothing deleted."
      : dryRun
        ? `Dry run, nothing written. Would have: ${p.count} ${what} deleted (${mb(p.bytes)}).`
        : `${report.pruned.length} ${what} deleted (${mb(deleted)}), ${report.failed.length} failed.`,
  ];
  if (dryRun) {
    lines.push(`  Notes that lose a file: ${p.notes.join(", ") || "none"}`);
    for (const f of p.files) lines.push(`  ${f.path} (${mb(f.size)})`);
  }
  if (p.unrecorded) lines.push(backfillHint(p.unrecorded));
  return lines;
}

/**
 * Shows what --prune would delete and asks for the exact word "delete"; anything else is a no.
 * --yes-delete answers for a run without a terminal.
 */
export async function confirmPrune({
  report,
  yesDelete = false,
  isTTY,
  prompts = terminalPrompts,
  log = console.error,
}) {
  const p = report.prune;
  log(
    `Prune: ${p.count} files ${p.under?.length ? `under ${p.under.join(", ")}` : "on the skip list"} (${mb(p.bytes)}). Notes that lose a file: ${p.notes.join(", ") || "none"}.`,
  );
  for (const f of p.files) log(`  ${f.path} (${mb(f.size)})`);
  if (p.unrecorded) log(backfillHint(p.unrecorded));
  if (yesDelete) return true;
  if (!isTTY)
    throw new Error("--prune needs a terminal to confirm, or --yes-delete");
  const ask = prompts();
  try {
    return (
      (await ask.ask('Type "delete" to delete them: ')).trim() === "delete"
    );
  } finally {
    ask.close();
  }
}

async function main(argv) {
  const opts = parseArgs(argv);
  const [folder, workspace] = opts.rest;
  const site = {
    url: process.env.SUPABASE_URL?.replace(/\/+$/, ""),
    anonKey: process.env.SUPABASE_ANON_KEY,
  };
  if (!site.url || !site.anonKey)
    throw new Error("SUPABASE_URL and SUPABASE_ANON_KEY must be set (.env)");

  const isTTY = Boolean(process.stdin.isTTY);
  const fromEnv =
    process.env.HIVE_PERSON_EMAIL && process.env.HIVE_PERSON_PASSWORD;
  const prompts = !fromEnv && isTTY ? terminalPrompts() : {};
  let creds;
  try {
    creds = await personCredentials({
      env: process.env,
      isTTY,
      ...prompts,
    });
  } finally {
    prompts.close?.();
    delete process.env.HIVE_PERSON_PASSWORD;
  }
  const signed = await personSession({ ...site, ...creds });
  creds.password = undefined; // signed in; the password is no longer needed
  const { hiveName, memberId, hiveId } = await ownMembership({
    ...site,
    ...signed,
    hive: opts.hive,
  });
  console.error(`Importing files into hive "${hiveName}" as ${creds.email}`);

  const session = sessionKeeper({
    ...site,
    jwt: signed.jwt,
    refreshToken: signed.refreshToken,
    expiresIn: signed.expiresIn,
  });
  const store = restFileStore({ ...site, session, memberId, hiveId });
  const report = await importFiles({
    folder,
    workspace,
    include: opts.include,
    exclude: opts.exclude,
    dryRun: opts.dryRun,
    concurrency: opts.concurrency,
    store,
    memberId,
    mode: opts.prune ? "prune" : opts.backfill ? "backfill" : "import",
    deliverables: opts.deliverables,
    under: opts.under,
    confirm: (r) =>
      confirmPrune({ report: r, yesDelete: opts.yesDelete, isTTY }),
    onProgress: (i, n, p) =>
      process.stderr.write(`\r${i}/${n} ${p.slice(-60).padEnd(60)}`),
  });
  process.stderr.write("\n");

  const dry = opts.dryRun ? "Dry run, nothing written. Would have: " : "";
  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else if (opts.prune) {
    for (const line of pruneLines(report, opts.dryRun)) console.log(line);
  } else if (opts.backfill) {
    console.log(
      `${dry}${report.backfilled.length} files given their vault path and date, ${report.failed.length} failed.`,
    );
  } else {
    const by = (r) => report.skipped.filter((s) => s.reason === r);
    const unmentioned = report.uploaded.filter((u) => u.deliverable).length;
    console.log(
      `${dry}${report.uploaded.length} uploaded (${mb(report.bytes)}${unmentioned ? `, ${unmentioned} of them unmentioned deliverables` : ""}), ` +
        `${report.refsAdded.length} given new references, ` +
        `${by("already there").length} already there, ${by("changed on disk").length} changed on disk, ` +
        `${by("too big").length} too big, ${by("no note in the hive").length} with no note in the hive, ` +
        `${by("clutter").length} skipped as clutter, ` +
        `${report.ambiguous.length} ambiguous mentions, ${report.missing.length} missing, ` +
        `${report.previewsMade.length} previews ${opts.dryRun ? "to make" : "made"}, ${report.previewsFailed.length} previews failed, ` +
        `${report.failed.length} failed.`,
    );
    for (const s of report.skipped.filter((x) => x.reason !== "already there"))
      console.log(
        `  ${s.reason === "clutter" ? "skipped (clutter)" : s.reason}: ${s.path} (${mb(s.size)})`,
      );
    for (const a of report.ambiguous)
      console.log(
        `  ambiguous in ${a.note}: ${a.target} -> ${a.candidates.join(" | ")}`,
      );
    for (const m of report.missing)
      console.log(`  missing in ${m.note}: ${m.target}`);
    for (const p of report.previewsFailed)
      console.log(`  PREVIEW FAILED ${p.path}: ${p.reason}`);
  }
  for (const f of report.failed) console.log(`  FAILED ${f.path}: ${f.error}`);
  if (report.failed.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    await main(process.argv.slice(2));
  } catch (e) {
    console.error(message(e));
    process.exit(1);
  }
