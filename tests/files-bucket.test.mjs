// The files bucket takes files up to 2 GB, and a person (not only an agent)
// can store a file on their own note and reference it from another, which is
// what scripts/import-files.mjs does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupHive } from "./helpers/hive.mjs";

const h = await setupHive();
const dani = () => h.person("dani");

test("the files bucket allows files up to 2 GB", async () => {
  const r = await h.db.query(
    `select file_size_limit from storage.buckets where id = 'files'`,
  );
  assert.equal(Number(r.rows[0].file_size_limit), 2147483648);
});

test("a person stores a file on their own note and references it from another", async () => {
  const home = await h.addNote("dani", "fb home");
  const other = await h.addNote("dani", "fb other");
  const path = `${h.members.dani}/${h.ws.dani}/outputs/decks/Big deck.pptx`;
  await h.as(
    dani(),
    `insert into storage.objects (bucket_id, name) values ('files', $1)`,
    [path],
  );
  const [f] = await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, mime, size_bytes)
     values ($1, $2, $3, $4, $5, 'Big deck.pptx', null, 1500000000) returning id, kind`,
    [h.hive, h.members.dani, h.ws.dani, home.id, path],
  );
  assert.equal(f.kind, "slides");
  await h.as(
    dani(),
    `insert into public.file_references (file_id, note_id) values ($1, $2)`,
    [f.id, other.id],
  );
  const refs = await h.as(
    dani(),
    `select note_id from public.file_references where file_id = $1`,
    [f.id],
  );
  assert.deepEqual(
    refs.map((r) => r.note_id),
    [other.id],
  );
});

test("a person cannot home a file on someone else's note", async () => {
  const theirs = await h.addNote("ahmed", "fb ahmed");
  const path = `${h.members.dani}/${h.ws.dani}/outputs/x/y.pdf`;
  await h.as(
    dani(),
    `insert into storage.objects (bucket_id, name) values ('files', $1)`,
    [path],
  );
  await assert.rejects(
    h.as(
      dani(),
      `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name)
       values ($1, $2, $3, $4, $5, 'y.pdf')`,
      [h.hive, h.members.dani, h.ws.dani, theirs.id, path],
    ),
    /your own note/,
  );
});
