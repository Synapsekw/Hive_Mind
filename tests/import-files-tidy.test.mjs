// The tidy modes of the files import against the real migrations, as the person: clutter is
// skipped, unmentioned deliverables come in with a home, files get their source and date,
// previews are made and retried, and prune deletes only after a yes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setupHive } from "./helpers/hive.mjs";
import {
  confirmPrune,
  importFiles,
  parseArgs,
  pruneLines,
} from "../scripts/import-files.mjs";
import { storageKey } from "../scripts/import-files/plan.mjs";

const h = await setupHive();
const dani = () => h.person("dani");
const M = h.members.dani;
const W = h.ws.dani;
const folder = mkdtempSync(join(tmpdir(), "vault-tidy-"));
const put = (rel, data, when) => {
  mkdirSync(dirname(join(folder, rel)), { recursive: true });
  writeFileSync(join(folder, rel), data);
  if (when) utimesSync(join(folder, rel), when, when);
};
const note = async (path, body, created_at) => {
  put(path, body);
  const [r] = await h.as(
    dani(),
    `insert into public.notes (hive_id, member_id, workspace_id, path, title, body, created_at)
     values ($1, $2, $3, $4, $4, $5, $6) returning id`,
    [h.hive, M, W, path, body, created_at],
  );
  await h.db.query("update public.notes set created_at = $2 where id = $1", [
    r.id,
    created_at,
  ]);
  return r.id;
};
const rows = () =>
  h.as(
    dani(),
    `select id, name, kind, source_path, file_date, preview_path, note_id, storage_path
       from public.files where workspace_id = $1 order by name`,
    [W],
  );
const row = async (name) => (await rows()).find((r) => r.name === name);
const objects = async () =>
  (
    await h.as(
      dani(),
      `select name from storage.objects where bucket_id = 'files' and name like $1 order by name`,
      [`${M}/${W}/%`],
    )
  ).map((r) => r.name);

// Fails the next setPreview for a file whose name contains this text, once.
let failSetPreviewFor = null;

const pgStore = {
  findWorkspace: async () => W,
  listNotes: (ws) =>
    h.as(
      dani(),
      `select id, path, created_at::text from public.notes where workspace_id = $1`,
      [ws],
    ),
  async listFiles(ws) {
    const r = await h.as(
      dani(),
      `select f.id, f.storage_path, f.name, f.size_bytes, f.note_id, f.source_path,
              to_char(f.file_date at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as file_date,
              f.preview_path,
              coalesce(array_agg(r.note_id) filter (where r.note_id is not null), '{}') as refs
         from public.files f left join public.file_references r on r.file_id = f.id
        where f.workspace_id = $1 group by f.id`,
      [ws],
    );
    return r.map((x) => ({ ...x, refs: x.refs.map(String) }));
  },
  // As the TUS store does on a 409: an object no row points at (as its file or its preview) is
  // an earlier run's leftover and is replaced; one a row points at is never touched.
  async upload({ key }) {
    const [there] = await h.as(
      dani(),
      `select name from storage.objects where bucket_id = 'files' and name = $1`,
      [key],
    );
    if (there) {
      const owned = await h.as(
        dani(),
        `select id from public.files where storage_path = $1 or preview_path = $1`,
        [key],
      );
      if (owned.length)
        throw new Error(`Already stored by another run: ${key}`);
      await pgStore.removeObject(key);
    }
    await h.as(
      dani(),
      `insert into storage.objects (bucket_id, name) values ('files', $1)`,
      [key],
    );
  },
  async findFileByKey(key) {
    const [r] = await h.as(
      dani(),
      `select id, note_id from public.files where storage_path = $1`,
      [key],
    );
    return r ?? null;
  },
  removeObject: (key) =>
    h.as(
      dani(),
      `delete from storage.objects where bucket_id = 'files' and name = $1`,
      [key],
    ),
  async insertFile({
    workspaceId,
    key,
    name,
    mime,
    size,
    homeId,
    sourcePath = null,
    fileDate = null,
  }) {
    const [r] = await h.as(
      dani(),
      `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, mime, size_bytes, source_path, file_date)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [
        h.hive,
        M,
        workspaceId,
        homeId,
        key,
        name,
        mime,
        size,
        sourcePath,
        fileDate,
      ],
    );
    return r.id;
  },
  async insertReferences(fileId, noteIds) {
    for (const id of noteIds)
      await h.as(
        dani(),
        `insert into public.file_references (file_id, note_id) values ($1, $2)`,
        [fileId, id],
      );
  },
  async deleteFile(id) {
    const r = await h.as(
      dani(),
      `delete from public.files where id = $1 returning id`,
      [id],
    );
    if (!r.length) throw new Error(`File row not deleted: ${id}`);
  },
  async deleteFileWithObjects(r) {
    await pgStore.removeObject(r.storage_path);
    if (r.preview_path) await pgStore.removeObject(r.preview_path);
    await pgStore.deleteFile(r.id);
  },
  setSource: (id, p, d) =>
    h.as(dani(), `select public.file_set_source($1, $2, $3)`, [id, p, d]),
  async setPreview(id, key) {
    if (failSetPreviewFor) {
      const [f] = await h.as(
        dani(),
        `select name from public.files where id = $1`,
        [id],
      );
      if (f?.name.includes(failSetPreviewFor)) {
        failSetPreviewFor = null;
        throw new Error("503 the database is busy");
      }
    }
    await h.as(dani(), `select public.file_set_preview($1, $2)`, [id, key]);
  },
  async ensureUploadsNote(ws) {
    const [found] = await h.as(
      dani(),
      `select id from public.notes where workspace_id = $1 and path = 'Uploads.md'`,
      [ws],
    );
    if (found) return found.id;
    const [made] = await h.as(
      dani(),
      `insert into public.notes (hive_id, member_id, workspace_id, path, title, body, visibility)
       values ($1, $2, $3, 'Uploads.md', 'Uploads', 'Files you uploaded in the gallery.', 'private') returning id`,
      [h.hive, M, ws],
    );
    return made.id;
  },
};

const converted = [];
let made = 0;
let cleaned = 0;
const fakeConvert = async (input) => {
  converted.push(input);
  if (input.includes("broken"))
    throw new Error("conversion failed (exit 1): bad file");
  const dir = mkdtempSync(join(tmpdir(), "fake-pdf-"));
  writeFileSync(join(dir, "x.pdf"), "%PDF-1.4 fake");
  made++;
  return { pdf: join(dir, "x.pdf"), cleanup: () => cleaned++ };
};
const run = (extra = {}) =>
  importFiles({
    folder,
    workspace: "Main",
    store: pgStore,
    memberId: M,
    concurrency: 1,
    convert: fakeConvert,
    ...extra,
  });

const MAY = new Date(Date.UTC(2024, 4, 1, 10));
let aldar, proposals;
test("setup", async () => {
  aldar = await note(
    "outputs/decks/Aldar/Aldar.md",
    "![[pitch.html]] ![[build.py]] ![[Aldar deck.pptx]]",
    "2024-01-01",
  );
  await note("outputs/decks/Aldar/later.md", "nothing", "2025-01-01");
  proposals = await note(
    "outputs/proposals/Proposals.md",
    "nothing",
    "2024-02-01",
  );
  put("outputs/decks/Aldar/pitch.html", "<h1>pitch</h1>", MAY);
  put("outputs/decks/Aldar/build.py", "print(1)");
  put("outputs/decks/Aldar/Aldar deck.pptx", "pptx");
  put("outputs/decks/Aldar/multi/index.html", `<img src="img/a.png">`);
  put("outputs/decks/Aldar/multi/img/a.png", "PNG");
  put("outputs/decks/Aldar/broken.pptx", "pptx");
  put("outputs/decks/Aldar/_source/raw.pdf", "%PDF");
  put("outputs/decks/Aldar/assets/logo.pdf", "%PDF");
  put("outputs/proposals/sub/Offer.pdf", "%PDF");
  put("outputs/loose.docx", "docx");
  put("outputs/data.json", "{}");
  put("sources/x.pdf", "%PDF");
});

test("a dry run of the import with deliverables writes nothing and says what it would do", async () => {
  const r = await run({ dryRun: true, deliverables: "outputs" });
  assert.deepEqual(
    r.uploaded.map((u) => u.path),
    [
      "outputs/decks/Aldar/Aldar deck.pptx",
      "outputs/decks/Aldar/broken.pptx",
      "outputs/decks/Aldar/multi/index.html",
      "outputs/decks/Aldar/pitch.html",
      "outputs/loose.docx",
      "outputs/proposals/sub/Offer.pdf",
    ],
  );
  assert.deepEqual(r.uploaded.filter((u) => u.deliverable).length, 4);
  assert.deepEqual(
    r.skipped.filter((s) => s.reason === "clutter").map((s) => s.path),
    ["outputs/decks/Aldar/build.py"],
  );
  assert.deepEqual(
    r.previewsMade.map((p) => [p.path, p.kind]),
    [
      ["outputs/decks/Aldar/Aldar deck.pptx", "pdf"],
      ["outputs/decks/Aldar/broken.pptx", "pdf"],
      ["outputs/decks/Aldar/multi/index.html", "html"],
      ["outputs/loose.docx", "pdf"],
    ],
  );
  assert.equal((await rows()).length, 0);
  assert.equal((await objects()).length, 0);
  assert.equal(converted.length, 0);
  // No Uploads note is made on a dry run.
  assert.equal(
    (
      await h.as(
        dani(),
        `select id from public.notes where path = 'Uploads.md' and workspace_id = $1`,
        [W],
      )
    ).length,
    0,
  );
});

test("the run brings in mentioned and unmentioned documents with source, date, kind and home", async () => {
  const r = await run({ deliverables: "outputs" });
  assert.deepEqual(r.failed, []);
  const all = await rows();
  assert.deepEqual(all.map((x) => x.name).sort(), [
    "Aldar deck.pptx",
    "Offer.pdf",
    "broken.pptx",
    "index.html",
    "loose.docx",
    "pitch.html",
  ]);
  const pitch = await row("pitch.html");
  assert.equal(pitch.kind, "web");
  assert.equal(pitch.source_path, "outputs/decks/Aldar/pitch.html");
  assert.equal(new Date(pitch.file_date).toISOString(), MAY.toISOString());
  assert.equal(pitch.note_id, aldar);
  assert.equal((await row("index.html")).note_id, aldar); // nearest folder with a note
  assert.equal((await row("Offer.pdf")).note_id, proposals); // an ancestor folder's note
  const [uploads] = await h.as(
    dani(),
    `select id, visibility from public.notes where path = 'Uploads.md' and workspace_id = $1`,
    [W],
  );
  assert.equal((await row("loose.docx")).note_id, uploads.id); // no note above it in outputs
});

test("previews: Office files get a PDF copy, a multi-file page a bundled copy, a self-contained page none", async () => {
  const deck = await row("Aldar deck.pptx");
  assert.equal(deck.preview_path, `${M}/${W}/.previews/${deck.id}.pdf`);
  const multi = await row("index.html");
  assert.equal(multi.preview_path, `${M}/${W}/.previews/${multi.id}.html`);
  assert.equal((await row("pitch.html")).preview_path, null);
  assert.equal((await row("broken.pptx")).preview_path, null);
  const objs = await objects();
  assert.ok(objs.includes(deck.preview_path));
  assert.ok(objs.includes(multi.preview_path));
  // Every converter's temporary folder was cleaned up after its upload.
  assert.equal(made, 2);
  assert.equal(cleaned, made);
});

test("a failed preview is reported and tried again on the next run; made ones are not", async () => {
  const before = converted.length;
  const r = await run({ deliverables: "outputs" });
  assert.deepEqual(r.uploaded, []);
  assert.deepEqual(r.previewsMade, []);
  assert.deepEqual(r.previewsFailed, [
    {
      path: "outputs/decks/Aldar/broken.pptx",
      reason: "conversion failed (exit 1): bad file",
    },
  ]);
  assert.deepEqual(
    converted.slice(before).map((p) => p.split("/").pop()),
    ["broken.pptx"],
  );
});

test("a preview whose record failed is uploaded again on the next run, and cleaned up both times", async () => {
  put("outputs/again.docx", "docx");
  failSetPreviewFor = "again";
  const first = await run({ deliverables: "outputs" });
  assert.deepEqual(
    first.previewsFailed.map((p) => [p.path, p.reason]),
    [
      ["outputs/again.docx", "503 the database is busy"],
      [
        "outputs/decks/Aldar/broken.pptx",
        "conversion failed (exit 1): bad file",
      ],
    ],
  );
  const again = await row("again.docx");
  assert.equal(again.preview_path, null);
  const copy = `${M}/${W}/.previews/${again.id}.pdf`;
  assert.ok((await objects()).includes(copy)); // the copy went up; only its record failed
  const second = await run({ deliverables: "outputs" });
  assert.deepEqual(second.previewsMade, [
    { path: "outputs/again.docx", kind: "pdf" },
  ]);
  assert.equal((await row("again.docx")).preview_path, copy);
  assert.equal((await objects()).filter((o) => o === copy).length, 1);
  assert.equal(cleaned, made);
});

test("--backfill gives files imported before this change their source and date, once", async () => {
  put("outputs/old.pdf", "%PDF", MAY);
  const key = storageKey(M, W, "outputs/old.pdf");
  await pgStore.upload({ key });
  await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, mime, size_bytes)
     values ($1, $2, $3, $4, $5, 'old.pdf', 'application/pdf', 4)`,
    [h.hive, M, W, aldar, key],
  );
  const dry = await run({ mode: "backfill", dryRun: true });
  assert.deepEqual(
    dry.backfilled.map((b) => b.path),
    ["outputs/old.pdf"],
  );
  assert.equal((await row("old.pdf")).source_path, null);
  const real = await run({ mode: "backfill" });
  assert.deepEqual(
    real.backfilled.map((b) => b.path),
    ["outputs/old.pdf"],
  );
  const old = await row("old.pdf");
  assert.equal(old.source_path, "outputs/old.pdf");
  assert.equal(new Date(old.file_date).toISOString(), MAY.toISOString());
  const again = await run({ mode: "backfill" });
  assert.deepEqual(again.backfilled, []);
});

test("--prune lists the clutter, asks, and deletes rows, objects and previews only on yes", async () => {
  const key = storageKey(M, W, "outputs/tool.py");
  await pgStore.upload({ key });
  const [tool] = await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, size_bytes, source_path)
     values ($1, $2, $3, $4, $5, 'tool.py', 7, 'outputs/tool.py') returning id`,
    [h.hive, M, W, aldar, key],
  );
  const later = (
    await h.as(
      dani(),
      `select id from public.notes where path = 'outputs/decks/Aldar/later.md'`,
    )
  )[0].id;
  await pgStore.insertReferences(tool.id, [later]);
  const copy = `${M}/${W}/.previews/${tool.id}.html`;
  await pgStore.upload({ key: copy });
  await pgStore.setPreview(tool.id, copy);
  // A script the person uploaded by hand in the gallery is theirs to keep: prune never offers it.
  const hand = `${M}/${W}/uploads/7d0c3a52-8f1e-4c1b-9a51-2f3e4d5c6b7a/helper.py`;
  await pgStore.upload({ key: hand });
  await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, size_bytes)
     values ($1, $2, $3, $4, $5, 'helper.py', 9)`,
    [h.hive, M, W, aldar, hand],
  );
  // A file an agent saved with hive_save_file (<m>/<w>/outputs/<type>/<customer>/<name>, no
  // source_path) is not the vault's clutter: never offered.
  const agent = `${M}/${W}/outputs/report/acme/data.json`;
  await pgStore.upload({ key: agent });
  await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, size_bytes)
     values ($1, $2, $3, $4, $5, 'data.json', 2)`,
    [h.hive, M, W, aldar, agent],
  );
  // A vault import from before --backfill (vault key, no source_path): not offered either, but
  // counted so the person is told to backfill first.
  const unrecorded = storageKey(M, W, "outputs/old.sh");
  await pgStore.upload({ key: unrecorded });
  await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, size_bytes)
     values ($1, $2, $3, $4, $5, 'old.sh', 3)`,
    [h.hive, M, W, aldar, unrecorded],
  );
  const keep = await objects();

  let asked = 0;
  const dry = await run({
    mode: "prune",
    dryRun: true,
    confirm: async () => (asked++, true),
  });
  assert.equal(asked, 0);
  assert.deepEqual(
    {
      count: dry.prune.count,
      bytes: dry.prune.bytes,
      notes: dry.prune.notes,
      files: dry.prune.files,
      unrecorded: dry.prune.unrecorded,
    },
    {
      count: 1,
      bytes: 7,
      notes: ["outputs/decks/Aldar/Aldar.md", "outputs/decks/Aldar/later.md"],
      files: [{ name: "tool.py", path: "outputs/tool.py", size: 7 }],
      unrecorded: 2,
    },
  );
  const listing = pruneLines(dry, true);
  assert.ok(listing.includes("  outputs/tool.py (0.0 MB)"), listing.join("\n"));
  assert.ok(
    listing.some((l) =>
      /^2 more clutter files have no recorded vault path.*--backfill/.test(l),
    ),
    listing.join("\n"),
  );
  assert.ok(await row("tool.py"));
  const no = await run({ mode: "prune", confirm: async () => false });
  assert.equal(no.prune.cancelled, true);
  assert.deepEqual(no.pruned, []);
  assert.ok(await row("tool.py"));
  assert.deepEqual(await objects(), keep);
  let seen;
  const yes = await run({
    mode: "prune",
    confirm: async (s) => ((seen = s.prune), true),
  });
  assert.equal(seen.count, 1);
  assert.deepEqual(yes.pruned, [{ name: "tool.py", size: 7 }]);
  assert.equal(await row("tool.py"), undefined);
  assert.ok(await row("helper.py"));
  assert.ok(await row("data.json"));
  assert.ok(await row("old.sh"));
  const left = await objects();
  assert.equal(left.includes(key), false);
  assert.equal(left.includes(copy), false);
  assert.ok(left.includes(hand));
  assert.ok(left.includes(agent));
  assert.ok(left.includes(unrecorded));
  assert.deepEqual(
    left,
    keep.filter((o) => o !== key && o !== copy),
  );
});

test("the prune question takes only the exact word delete, or --yes-delete", async () => {
  const report = {
    prune: {
      count: 1,
      bytes: 7,
      notes: ["a.md"],
      files: [{ name: "tool.py", path: "outputs/x/tool.py", size: 7 }],
      unrecorded: 3,
    },
  };
  const lines = [];
  const log = (s) => lines.push(s);
  const answer = (a) => ({ ask: async () => a, close() {} });
  for (const a of ["delete", " delete\n"])
    assert.equal(
      await confirmPrune({
        report,
        isTTY: true,
        prompts: () => answer(a),
        log,
      }),
      true,
      JSON.stringify(a),
    );
  for (const a of ["Delete", "yes", "y", "", "delete it"])
    assert.equal(
      await confirmPrune({
        report,
        isTTY: true,
        prompts: () => answer(a),
        log,
      }),
      false,
      JSON.stringify(a),
    );
  let asked = false;
  assert.equal(
    await confirmPrune({
      report,
      yesDelete: true,
      isTTY: false,
      prompts: () => ((asked = true), answer("no")),
      log,
    }),
    true,
  );
  assert.equal(asked, false);
  await assert.rejects(
    confirmPrune({
      report,
      isTTY: false,
      prompts: () => answer("delete"),
      log,
    }),
    /--yes-delete/,
  );
  assert.ok(lines.some((l) => /1 files? on the skip list/.test(l)));
  assert.ok(lines.some((l) => l.includes("a.md")));
  assert.ok(lines.includes("  outputs/x/tool.py (0.0 MB)"));
  assert.ok(lines.some((l) => /^3 more clutter files.*--backfill/.test(l)));
});

test("--prune --under deletes every vault file under a folder, and only there", async () => {
  // A sibling whose name only starts like the folder must stay.
  const near = storageKey(M, W, "outputs/decks/Aldar/multiple.pdf");
  await pgStore.upload({ key: near });
  await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, size_bytes, source_path)
     values ($1, $2, $3, $4, $5, 'multiple.pdf', 4, 'outputs/decks/Aldar/multiple.pdf')`,
    [h.hive, M, W, aldar, near],
  );
  const page = await row("index.html");
  assert.equal(page.source_path, "outputs/decks/Aldar/multi/index.html");
  assert.ok(page.preview_path);
  const before = await rows();
  const dry = await run({
    mode: "prune",
    under: ["outputs/decks/Aldar/multi/"],
    dryRun: true,
  });
  assert.deepEqual(
    dry.prune.files.map((f) => f.path),
    ["outputs/decks/Aldar/multi/index.html"],
  );
  assert.equal(dry.prune.unrecorded, 0);
  assert.ok(
    pruneLines(dry, true)[0].includes("1 files deleted"),
    pruneLines(dry, true)[0],
  );
  assert.deepEqual(await rows(), before);
  const yes = await run({
    mode: "prune",
    under: ["outputs/decks/Aldar/multi"],
    confirm: async () => true,
  });
  assert.deepEqual(
    yes.pruned.map((f) => f.name),
    ["index.html"],
  );
  assert.equal(await row("index.html"), undefined);
  assert.ok(await row("multiple.pdf"));
  const left = await objects();
  assert.equal(left.includes(page.storage_path), false);
  assert.equal(left.includes(page.preview_path), false);
  assert.ok(left.includes(near));
  assert.equal((await rows()).length, before.length - 1);
});

test("a PDF copy bigger than the gallery can show is reported, not uploaded, and tried again", async () => {
  put("outputs/huge.docx", "docx");
  const tidied = cleaned;
  const r = await run({ deliverables: "outputs", pdfMax: 5 });
  const failed = r.previewsFailed.find((p) => p.path === "outputs/huge.docx");
  assert.match(
    failed?.reason ?? "",
    /^PDF copy too big to preview \(0\.0 MB\)$/,
  );
  const huge = await row("huge.docx");
  assert.equal(huge.preview_path, null);
  assert.deepEqual(
    (await objects()).filter((o) => o.endsWith(`/.previews/${huge.id}.pdf`)),
    [],
  );
  assert.ok(cleaned > tidied);
  const again = await run({ deliverables: "outputs" });
  assert.ok(again.previewsMade.some((p) => p.path === "outputs/huge.docx"));
  assert.ok((await row("huge.docx")).preview_path);
});

test("parseArgs reads the tidy flags and refuses mixed modes", () => {
  assert.deepEqual(
    (({ prune, backfill, deliverables, yesDelete }) => ({
      prune,
      backfill,
      deliverables,
      yesDelete,
    }))(parseArgs(["/v", "Main", "--prune", "--yes-delete"])),
    { prune: true, backfill: false, deliverables: null, yesDelete: true },
  );
  assert.equal(
    parseArgs(["/v", "Main", "--deliverables", "outputs"]).deliverables,
    "outputs",
  );
  assert.equal(
    parseArgs(["/v", "Main", "--backfill", "--dry-run"]).backfill,
    true,
  );
  assert.deepEqual(
    parseArgs(["/v", "Main", "--prune", "--under", "a b", "--under", "c"])
      .under,
    ["a b", "c"],
  );
  for (const bad of [
    ["/v", "Main", "--prune", "--backfill"],
    ["/v", "Main", "--prune", "--deliverables", "outputs"],
    ["/v", "Main", "--backfill", "--deliverables", "outputs"],
    ["/v", "Main", "--yes-delete"],
    ["/v", "Main", "--deliverables"],
    ["/v", "Main", "--under", "outputs/x"],
    ["/v", "Main", "--prune", "--under"],
  ])
    assert.throws(() => parseArgs(bad), /usage/, bad.join(" "));
});
