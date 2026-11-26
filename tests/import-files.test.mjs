import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setupHive } from "./helpers/hive.mjs";
import { importFiles } from "../scripts/import-files.mjs";

const h = await setupHive();
const dani = () => h.person("dani");
const folder = mkdtempSync(join(tmpdir(), "vault-files-"));
const put = (rel, data) => {
  mkdirSync(dirname(join(folder, rel)), { recursive: true });
  writeFileSync(join(folder, rel), data);
};

// The note rows the import expects to find, written as dani at the given dates.
const note = async (path, body, created_at) => {
  put(path, body);
  const [r] = await h.as(
    dani(),
    `insert into public.notes (hive_id, member_id, workspace_id, path, title, body, created_at)
     values ($1, $2, $3, $4, $4, $5, $6) returning id`,
    [h.hive, h.members.dani, h.ws.dani, path, body, created_at],
  );
  await h.db.query("update public.notes set created_at = $2 where id = $1", [
    r.id,
    created_at,
  ]);
  return r.id;
};

const uploads = [];
const pgStore = {
  findWorkspace: async () => h.ws.dani,
  listNotes: (ws) =>
    h.as(
      dani(),
      `select id, path, created_at::text from public.notes where workspace_id = $1`,
      [ws],
    ),
  async listFiles(ws) {
    const rows = await h.as(
      dani(),
      `select f.id, f.storage_path, f.size_bytes, f.note_id,
              coalesce(array_agg(r.note_id) filter (where r.note_id is not null), '{}') as refs
         from public.files f left join public.file_references r on r.file_id = f.id
        where f.workspace_id = $1 group by f.id, f.note_id`,
      [ws],
    );
    return rows.map((r) => ({ ...r, refs: r.refs.map(String) }));
  },
  async upload({ key }) {
    if (key.includes("fail-upload")) throw new Error("network down");
    uploads.push(key);
    await h.as(
      dani(),
      `insert into storage.objects (bucket_id, name) values ('files', $1)`,
      [key],
    );
  },
  removeObject: (key) =>
    h.as(
      dani(),
      `delete from storage.objects where bucket_id = 'files' and name = $1`,
      [key],
    ),
  async insertFile({ workspaceId, key, name, mime, size, homeId }) {
    const [r] = await h.as(
      dani(),
      `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, mime, size_bytes)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [h.hive, h.members.dani, workspaceId, homeId, key, name, mime, size],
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
};

const run = (extra = {}) =>
  importFiles({
    folder,
    workspace: "Main",
    store: pgStore,
    memberId: h.members.dani,
    concurrency: 2,
    ...extra,
  });

let older, newer;
test("setup", async () => {
  put("out/deck.pptx", "pptx-bytes");
  put("out/fail-upload.pdf", "x");
  put("unmentioned.pdf", "x");
  older = await note(
    "a-old.md",
    "![[deck.pptx]] ![[fail-upload.pdf]] ![[gone.pdf]]",
    "2020-01-01",
  );
  newer = await note("b-new.md", "made `out/deck.pptx`", "2024-01-01");
});

test("a dry run writes nothing and reports what it would do", async () => {
  const r = await run({ dryRun: true });
  assert.deepEqual(
    r.uploaded.map((u) => u.path),
    ["out/deck.pptx", "out/fail-upload.pdf"],
  );
  assert.deepEqual(r.missing, [{ note: "a-old.md", target: "gone.pdf" }]);
  assert.equal(uploads.length, 0);
  const rows = await h.as(
    dani(),
    `select id from public.files where workspace_id = $1`,
    [h.ws.dani],
  );
  assert.equal(rows.length, 0);
});

test("the run uploads, homes on the full-path note, references the other", async () => {
  const r = await run();
  assert.deepEqual(
    r.uploaded.map((u) => u.path),
    ["out/deck.pptx"],
  );
  assert.deepEqual(
    r.failed.map((f) => f.path),
    ["out/fail-upload.pdf"],
  );
  assert.equal(r.bytes, 10);
  const [f] = await h.as(
    dani(),
    `select id, note_id, name, kind, size_bytes from public.files where name = 'deck.pptx'`,
  );
  assert.equal(f.note_id, newer); // full path named, though newer
  assert.equal(Number(f.size_bytes), 10);
  const refs = await h.as(
    dani(),
    `select note_id from public.file_references where file_id = $1`,
    [f.id],
  );
  assert.deepEqual(
    refs.map((x) => x.note_id),
    [older],
  );
  const failedRows = await h.as(
    dani(),
    `select id from public.files where name = 'fail-upload.pdf'`,
  );
  assert.equal(failedRows.length, 0); // a failed upload leaves no row
});

test("a second run uploads nothing new and adds a reference from a new note", async () => {
  await note("c-later.md", "also ![[deck.pptx]]", "2025-01-01");
  uploads.length = 0;
  const r = await run();
  assert.deepEqual(uploads, []); // fail-upload.pdf fails again, deck is already there
  assert.deepEqual(r.refsAdded, [{ path: "out/deck.pptx", count: 1 }]);
});

test("a row insert that fails removes the uploaded object again", async () => {
  put("out/other.pdf", "x");
  await note("d.md", "![[other.pdf]]", "2025-02-01");
  const broken = {
    ...pgStore,
    insertFile: async () => {
      throw new Error("refused");
    },
  };
  const r = await run({ store: broken });
  assert.deepEqual(r.failed.map((f) => f.path).sort(), [
    "out/fail-upload.pdf",
    "out/other.pdf",
  ]);
  const objs = await h.as(
    dani(),
    `select name from storage.objects where name like '%other.pdf'`,
  );
  assert.equal(objs.length, 0);
});
