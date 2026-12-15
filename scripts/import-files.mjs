#!/usr/bin/env node
// Put the files a vault's notes mention into the hive's gallery.
//
//   node --env-file=.env scripts/import-files.mjs <folder> <workspace>
//        [--include <path>]... [--exclude <path>]... [--dry-run] [--json]
//        [--concurrency <n>]
//
// Each file a note mentions is uploaded once, under the note that first named
// its full path (else the oldest note that mentions it), and referenced from
// every other note that mentions it. Running it again uploads only what is new
// and adds references from notes written since. It never overwrites a file,
// never deletes one, and never sets sharing: everything arrives private.
// It signs in as a person, like scripts/import-vault.mjs. Spec:
// docs/superpowers/specs/2026-11-26-vault-files-import-design.md
import { statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  collectMentions,
  fileIndex,
  MAX_FILE_BYTES,
  planFiles,
  walkVault,
} from "./import-files/plan.mjs";
import { restFileStore, sessionKeeper } from "./import-files/store.mjs";
import {
  ownMembership,
  personCredentials,
  personSession,
  terminalPrompts,
} from "./import-vault.mjs";

const message = (e) => (e instanceof Error ? e.message : String(e));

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
}) {
  const { notes, files } = walkVault(folder, { include, exclude });
  const { byFile, ambiguous, missing } = collectMentions(
    notes,
    fileIndex(files),
    { root: resolve(folder) },
  );

  const ws = await store.findWorkspace(workspace);
  if (!ws) throw new Error(`No workspace "${workspace}" of yours in this hive`);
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

  const report = {
    uploaded: [],
    refsAdded: [],
    skipped: actions
      .filter((a) => a.do === "skip")
      .map(({ path, reason, size }) => ({ path, reason, size })),
    ambiguous,
    missing,
    failed: [],
    bytes: 0,
  };
  const work = actions.filter((a) => a.do !== "skip");
  if (dryRun) {
    for (const a of work)
      if (a.do === "upload") {
        report.uploaded.push({ path: a.path, size: a.size });
        report.bytes += a.size;
      } else report.refsAdded.push({ path: a.path, count: a.refIds.length });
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
    report.uploaded.push({ path: a.path, size: a.size });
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
  for (const k of ["uploaded", "refsAdded", "failed"])
    report[k].sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
  return report;
}

// ------------------------------------------------------------------ CLI

const USAGE =
  "usage: import-files.mjs <folder> <workspace> [--include p]... [--exclude p]... [--dry-run] [--json] [--concurrency n] [--hive name]";

export function parseArgs(argv) {
  const opts = {
    include: [],
    exclude: [],
    dryRun: false,
    json: false,
    concurrency: 3,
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
    else opts.rest.push(a);
  }
  if (opts.rest.length !== 2 || !(opts.concurrency >= 1))
    throw new Error(USAGE);
  return opts;
}

const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;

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
    onProgress: (i, n, p) =>
      process.stderr.write(`\r${i}/${n} ${p.slice(-60).padEnd(60)}`),
  });
  process.stderr.write("\n");

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const by = (r) => report.skipped.filter((s) => s.reason === r);
    console.log(
      `${opts.dryRun ? "Dry run, nothing written. Would have: " : ""}` +
        `${report.uploaded.length} uploaded (${mb(report.bytes)}), ` +
        `${report.refsAdded.length} given new references, ` +
        `${by("already there").length} already there, ${by("changed on disk").length} changed on disk, ` +
        `${by("too big").length} too big, ${by("no note in the hive").length} with no note in the hive, ` +
        `${report.ambiguous.length} ambiguous mentions, ${report.missing.length} missing, ` +
        `${report.failed.length} failed.`,
    );
    for (const s of report.skipped.filter((x) => x.reason !== "already there"))
      console.log(`  ${s.reason}: ${s.path} (${mb(s.size)})`);
    for (const a of report.ambiguous)
      console.log(
        `  ambiguous in ${a.note}: ${a.target} -> ${a.candidates.join(" | ")}`,
      );
    for (const m of report.missing)
      console.log(`  missing in ${m.note}: ${m.target}`);
    for (const f of report.failed)
      console.log(`  FAILED ${f.path}: ${f.error}`);
  }
  if (report.failed.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    await main(process.argv.slice(2));
  } catch (e) {
    console.error(message(e));
    process.exit(1);
  }
