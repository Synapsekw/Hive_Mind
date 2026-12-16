import { before, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setupHive } from "./helpers/hive.mjs";
import { importFiles, parseArgs } from "../scripts/import-files.mjs";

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
    previews: false,
    ...extra,
  });

let older, newer;
before(async () => {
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

const inFolder = (dir) => ({ include: [dir] });

test("a row insert that throws after the row was written keeps the object and adds the references", async () => {
  put("t1/a.pdf", "aaaa");
  const home = await note("t1/home.md", "![[a.pdf]] `t1/a.pdf`", "2025-03-01");
  const other = await note("t1/other.md", "![[a.pdf]]", "2025-03-02");
  const lost = {
    ...pgStore,
    async insertFile(args) {
      await pgStore.insertFile(args);
      throw new Error("response lost");
    },
  };
  const r = await run({ store: lost, ...inFolder("t1") });
  assert.deepEqual(r.failed, []);
  assert.deepEqual(
    r.uploaded.map((u) => u.path),
    ["t1/a.pdf"],
  );
  const objs = await h.as(
    dani(),
    `select name from storage.objects where name like '%t1/a.pdf'`,
  );
  assert.equal(objs.length, 1);
  const [f] = await h.as(
    dani(),
    `select id, note_id from public.files where name = 'a.pdf'`,
  );
  assert.equal(f.note_id, home);
  const refs = await h.as(
    dani(),
    `select note_id from public.file_references where file_id = $1`,
    [f.id],
  );
  assert.deepEqual(
    refs.map((x) => x.note_id),
    [other],
  );
});

test("a file that changes during the upload is removed and reported", async () => {
  put("t2/b.pdf", "bbbb");
  await note("t2/n.md", "![[b.pdf]]", "2025-03-03");
  const racing = {
    ...pgStore,
    async upload(args) {
      await pgStore.upload(args);
      appendFileSync(join(folder, "t2/b.pdf"), "more");
    },
  };
  const r = await run({ store: racing, ...inFolder("t2") });
  assert.equal(r.failed.length, 1);
  assert.match(r.failed[0].error, /changed during upload/);
  const objs = await h.as(
    dani(),
    `select name from storage.objects where name like '%t2/b.pdf'`,
  );
  assert.equal(objs.length, 0);
  const rows = await h.as(
    dani(),
    `select id from public.files where name = 'b.pdf'`,
  );
  assert.equal(rows.length, 0);
});

test("references that fail after a good upload are reported as failed with a re-run hint", async () => {
  put("t3/c.pdf", "cccc");
  await note("t3/h.md", "![[c.pdf]] `t3/c.pdf`", "2025-03-04");
  await note("t3/o.md", "![[c.pdf]]", "2025-03-05");
  const broken = {
    ...pgStore,
    insertReferences: async () => {
      throw new Error("boom");
    },
  };
  const r = await run({ store: broken, ...inFolder("t3") });
  assert.deepEqual(r.failed, [
    {
      path: "t3/c.pdf",
      error: "uploaded; references not added (re-run to add them): boom",
    },
  ]);
  const again = await run({ ...inFolder("t3") });
  assert.deepEqual(again.refsAdded, [{ path: "t3/c.pdf", count: 1 }]);
});

test("parseArgs: a flag without a value is a usage error", () => {
  for (const f of ["--include", "--exclude", "--concurrency"])
    assert.throws(() => parseArgs(["a", "b", f]), /usage/);
  assert.throws(() => parseArgs(["a", "b", "--include", "--dry-run"]), /usage/);
  const ok = parseArgs(["a", "b", "--include", "x", "--concurrency", "2"]);
  assert.deepEqual(ok.include, ["x"]);
  assert.equal(ok.concurrency, 2);
});

test("parseArgs: --hive takes a name, and a missing value is a usage error", () => {
  assert.throws(() => parseArgs(["a", "b", "--hive"]), /usage/);
  assert.throws(() => parseArgs(["a", "b", "--hive", "--json"]), /usage/);
  assert.equal(parseArgs(["a", "b", "--hive", "Synapse"]).hive, "Synapse");
  assert.equal(parseArgs(["a", "b"]).hive, undefined);
  assert.match(
    (() => {
      try {
        parseArgs([]);
      } catch (e) {
        return e.message;
      }
    })(),
    /--hive/,
  );
});
