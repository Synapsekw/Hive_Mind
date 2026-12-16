// Gallery tidy: where an imported file came from, its date on disk, its preview copy, the new
// kinds and the vault's folder counts. Spec:
// docs/superpowers/specs/2026-12-15-gallery-tidy-design.md
import { test } from "node:test";
import assert from "node:assert/strict";
import { setupHive } from "./helpers/hive.mjs";

const h = await setupHive();
const dani = () => h.person("dani");
const home = (who) => `${h.members[who]}/${h.ws[who]}`;
let made = 0;

/** A stored object and its files row, inserted as a person: the import's way. */
async function put(
  name,
  { note = null, mime = null, source = null, date = null } = {},
) {
  const path = `${home("dani")}/tidy/${++made}/${name}`;
  await h.as(
    dani(),
    `insert into storage.objects (bucket_id, name) values ('files', $1)`,
    [path],
  );
  const [f] = await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, note_id, storage_path, name, mime, size_bytes, source_path, file_date)
     values ($1, $2, $3, $4, $5, $6, $7, 10, $8, $9) returning id, kind`,
    [h.hive, h.members.dani, h.ws.dani, note, path, name, mime, source, date],
  );
  return f;
}
/** One value of dani's file, worked out by SQL (dates compared in the database). */
const value = async (id, expr) =>
  (
    await h.as(dani(), `select ${expr} as v from public.files where id = $1`, [
      id,
    ])
  )[0]?.v;

test("a web page needs text/html; video, audio and the older Office names go by extension", async () => {
  for (const [name, mime, kind] of [
    ["deck.html", "text/html", "web"],
    ["deck.htm", "text/html", "web"],
    ["page.html", "application/octet-stream", "other"],
    ["walk.mp4", null, "video"],
    ["clip.MOV", null, "video"],
    ["call.m4a", null, "audio"],
    ["memo.wav", null, "audio"],
    ["old.ppt", null, "slides"],
    ["old.xls", null, "sheet"],
    ["old.doc", null, "doc"],
    ["notes.rtf", null, "doc"],
  ])
    assert.equal((await put(name, { mime })).kind, kind, name);
});

test("a person's insert keeps where the file came from; dated_at is its date on disk, else its upload", async () => {
  const dated = await put("a.pdf", {
    mime: "application/pdf",
    source: "misc/a.pdf",
    date: "2024-03-01T10:00:00Z",
  });
  assert.equal(await value(dated.id, "source_path"), "misc/a.pdf");
  assert.equal(
    await value(dated.id, "dated_at = '2024-03-01T10:00:00Z'::timestamptz"),
    true,
  );
  const plain = await put("b.pdf", { mime: "application/pdf" });
  assert.equal(await value(plain.id, "dated_at = created_at"), true);
  assert.equal(await value(plain.id, "source_path"), null);
});

test("a source path is relative, has no '..' segment and is at most 1,024 characters", async () => {
  for (const bad of [
    "/abs/a.pdf",
    "a/../b.pdf",
    "../a.pdf",
    "a/..",
    "",
    "x".repeat(1025),
  ])
    await assert.rejects(
      put("bad.pdf", { source: bad }),
      /files_source_path_check/,
      JSON.stringify(bad.slice(0, 20)),
    );
  assert.ok(await put("ok.pdf", { source: "misc/a..b/c..d.pdf" }));
});

test("only the owner, as a person, sets source and date; an agent and a colleague are refused", async () => {
  const f = await put("c.pdf", { mime: "application/pdf" });
  const agent = await h.agentFor("dani");
  const call = (who, src, d) =>
    h.as(who, `select public.file_set_source($1, $2, $3)`, [f.id, src, d]);
  await assert.rejects(
    call(agent, "misc/c.pdf", "2023-01-01T00:00:00Z"),
    /only a person/,
  );
  await assert.rejects(
    call(h.person("ahmed"), "misc/c.pdf", "2023-01-01T00:00:00Z"),
    /no such file/,
  );
  await assert.rejects(
    call(dani(), "../c.pdf", null),
    /files_source_path_check/,
  );
  await call(dani(), "misc/c.pdf", "2023-01-01T00:00:00Z");
  assert.equal(await value(f.id, "source_path"), "misc/c.pdf");
  assert.equal(
    await value(f.id, "dated_at = '2023-01-01T00:00:00Z'::timestamptz"),
    true,
  );
  await call(dani(), "misc/c.pdf", "2023-01-01T00:00:00Z"); // the same again: no change
  await call(dani(), "misc/c.pdf", null);
  assert.equal(await value(f.id, "dated_at = created_at"), true);
});

test("a preview is the file's own .previews/<id>.pdf or .html; only the owner sets or clears it", async () => {
  const f = await put("deck.pptx");
  const other = await put("other.pptx");
  const agent = await h.agentFor("dani");
  const set = (who, p) =>
    h.as(who, `select public.file_set_preview($1, $2)`, [f.id, p]);
  const own = `${home("dani")}/.previews/${f.id}.pdf`;
  await assert.rejects(set(agent, own), /only a person/);
  await assert.rejects(set(h.person("ahmed"), own), /no such file/);
  for (const bad of [
    `${home("dani")}/.previews/${other.id}.pdf`,
    `${home("ahmed")}/.previews/${f.id}.pdf`,
    `${home("dani")}/previews/${f.id}.pdf`,
    `${home("dani")}/.previews/${f.id}.exe`,
    `${home("dani")}/.previews/x/../${f.id}.pdf`,
  ])
    await assert.rejects(set(dani(), bad), /own \.previews folder/, bad);
  await set(dani(), own);
  assert.equal(await value(f.id, "preview_path"), own);
  await set(dani(), null);
  assert.equal(await value(f.id, "preview_path"), null);
  const html = `${home("dani")}/.previews/${f.id}.html`;
  await set(dani(), html);
  assert.equal(await value(f.id, "preview_path"), html);
});

test("an insert cannot point preview_path anywhere but the file's own copy", async () => {
  const path = `${home("dani")}/tidy/forged.pptx`;
  await h.as(
    dani(),
    `insert into storage.objects (bucket_id, name) values ('files', $1)`,
    [path],
  );
  await assert.rejects(
    h.as(
      dani(),
      `insert into public.files (hive_id, member_id, workspace_id, storage_path, name, preview_path)
       values ($1, $2, $3, $4, 'forged.pptx', $5)`,
      [
        h.hive,
        h.members.dani,
        h.ws.dani,
        path,
        `${home("dani")}/.previews/00000000-0000-4000-8000-000000000000.pdf`,
      ],
    ),
    /files_preview_path_check/,
  );
});

test("no row stores its original under .previews/, so a preview copy cannot be claimed", async () => {
  for (const path of [
    `${home("dani")}/.previews/00000000-0000-4000-8000-000000000000.pdf`,
    `${home("dani")}/.previews/notes.html`,
  ]) {
    await h.as(
      dani(),
      `insert into storage.objects (bucket_id, name) values ('files', $1)`,
      [path],
    );
    await assert.rejects(
      h.as(
        dani(),
        `insert into public.files (hive_id, member_id, workspace_id, storage_path, name)
         values ($1, $2, $3, $4, 'claimed.pdf')`,
        [h.hive, h.members.dani, h.ws.dani, path],
      ),
      /files_storage_path_not_preview_check/,
      path,
    );
  }
  // Only the workspace's own .previews folder is closed; a deeper folder of that name is not.
  const deeper = `${home("dani")}/vault/.previews/kept.pdf`;
  await h.as(
    dani(),
    `insert into storage.objects (bucket_id, name) values ('files', $1)`,
    [deeper],
  );
  const [row] = await h.as(
    dani(),
    `insert into public.files (hive_id, member_id, workspace_id, storage_path, name)
     values ($1, $2, $3, $4, 'kept.pdf') returning id`,
    [h.hive, h.members.dani, h.ws.dani, deeper],
  );
  assert.ok(row.id);
});

test("vault folder counts: every folder of the files the caller may read, counted", async () => {
  const shared = await h.addNote("dani", "vf shared", { visibility: "group" });
  const priv = await h.addNote("dani", "vf private");
  await put("a.html", {
    mime: "text/html",
    note: priv.id,
    source: "vf/outputs/decks/a.html",
  });
  await put("b.pdf", { note: priv.id, source: "vf/outputs/decks/Aldar/b.pdf" });
  await put("c.pdf", { note: priv.id, source: "vf/sources/zain/c.pdf" });
  await put("p.pdf", { note: shared.id, source: "vf/outputs/proposals/p.pdf" });
  await put("top.pdf", { note: shared.id, source: "top.pdf" }); // the vault's top: no folder
  const counts = async (who) =>
    Object.fromEntries(
      (
        await h.as(
          who,
          `select folder, n from public.gallery_vault_folders($1)`,
          [h.hive],
        )
      )
        .filter((r) => r.folder === "vf" || r.folder.startsWith("vf/"))
        .map((r) => [r.folder, Number(r.n)]),
    );
  assert.deepEqual(await counts(dani()), {
    vf: 4,
    "vf/outputs": 3,
    "vf/outputs/decks": 2,
    "vf/outputs/decks/Aldar": 1,
    "vf/outputs/proposals": 1,
    "vf/sources": 1,
    "vf/sources/zain": 1,
  });
  assert.deepEqual(await counts(h.person("ahmed")), {
    vf: 1,
    "vf/outputs": 1,
    "vf/outputs/proposals": 1,
  });
  assert.deepEqual(await counts(h.person("outsider")), {});
  const all = await h.as(
    dani(),
    `select folder from public.gallery_vault_folders($1)`,
    [h.hive],
  );
  assert.ok(all.every((r) => r.folder !== "" && r.folder !== "top.pdf"));
});

test("an insert by an agent, an app pass or a self-hosted claim keeps no source, date or preview", async () => {
  const claims = {
    agent: await h.agentFor("dani"),
    "self-hosted": await h.agentFor("dani", "self_hosted"),
    "app pass": { ...dani(), client_id: "some-app" },
  };
  const inserted = [];
  for (const [label, who] of Object.entries(claims)) {
    const path = `${home("dani")}/tidy/strip-${label.replace(" ", "-")}.html`;
    const id = crypto.randomUUID();
    await h.as(
      dani(),
      `insert into storage.objects (bucket_id, name) values ('files', $1)`,
      [path],
    );
    const [f] = await h
      .as(
        who,
        `insert into public.files (id, hive_id, member_id, workspace_id, storage_path, name, mime, size_bytes, source_path, file_date, preview_path)
         values ($1, $2, $3, $4, $5, 'x.html', 'text/html', 10, 'a/x.html', '2020-01-01T00:00:00Z', $6)
         returning id`,
        [
          id,
          h.hive,
          h.members.dani,
          h.ws.dani,
          path,
          `${home("dani")}/.previews/${id}.html`,
        ],
      )
      .catch((e) => {
        // An app pass or a self-hosted agent may be refused outright by the insert policy: nothing is kept either way.
        if (label !== "agent") return [];
        throw e;
      });
    if (!f) continue;
    inserted.push(label);
    const [row] = await h.as(
      dani(),
      `select source_path, file_date, preview_path, dated_at = created_at as undated from public.files where id = $1`,
      [id],
    );
    assert.deepEqual(
      { ...row },
      {
        source_path: null,
        file_date: null,
        preview_path: null,
        undated: true,
      },
      label,
    );
  }
  assert.ok(inserted.includes("agent"));
});
