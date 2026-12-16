// The files import, talking to the hive as one signed-in person: REST for
// rows, Storage's resumable (TUS) endpoint for the bytes. It decides nothing
// about permissions; the database refuses what the person may not do.
import { open } from "node:fs/promises";

export const CHUNK_BYTES = 6 * 1024 * 1024; // Supabase's TUS chunk size
const PAGE = 200;
const RETRIES = 5;
const REQUEST_TIMEOUT_MS = 120_000;

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
const q = encodeURIComponent;

async function detail(res) {
  const text = await res.text();
  try {
    return JSON.parse(text).message ?? text;
  } catch {
    return text;
  }
}

export function sessionKeeper({
  url,
  anonKey,
  jwt,
  refreshToken,
  expiresIn,
  now = Date.now,
  fetchFn = fetch,
}) {
  let token = jwt;
  let refresh = refreshToken;
  let expiresAt = expiresIn ? now() + expiresIn * 1000 : Infinity;
  let inflight = null;
  const doRefresh = async () => {
    const res = await fetchFn(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refresh }),
      redirect: "error",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Session refresh failed (${res.status})`);
    const data = await res.json();
    if (typeof data?.access_token !== "string" || !data.access_token)
      throw new Error("Session refresh failed (no token)");
    token = data.access_token;
    refresh = data.refresh_token ?? refresh;
    expiresAt = now() + (data.expires_in ?? 3600) * 1000;
  };
  return {
    async token() {
      if (refresh && expiresAt - now() < 5 * 60_000) {
        inflight ??= doRefresh().finally(() => {
          inflight = null;
        });
        await inflight;
      }
      return token;
    },
  };
}

export async function readFromDisk(localPath, start, end) {
  const fh = await open(localPath, "r");
  try {
    const buf = Buffer.alloc(end - start);
    let got = 0;
    while (got < buf.length) {
      const { bytesRead } = await fh.read(
        buf,
        got,
        buf.length - got,
        start + got,
      );
      if (bytesRead === 0)
        throw new Error(`File changed while uploading: ${localPath}`);
      got += bytesRead;
    }
    return buf;
  } finally {
    await fh.close();
  }
}

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function restFileStore({
  url,
  anonKey,
  session,
  memberId,
  hiveId,
  fetchFn = fetch,
  readChunk = readFromDisk,
  sleep = realSleep,
  timeoutMs = REQUEST_TIMEOUT_MS,
}) {
  // Every request other than an upload chunk: bounded by a timeout and tried once more on a
  // network error. A pooled connection can die silently while LibreOffice works for minutes;
  // without a timeout the next request waits on it forever. Repeating is safe: reads and
  // set_* calls are idempotent, inserts hit unique keys, and a re-created upload meets the
  // 409 path.
  const send = async (target, init) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fetchFn(target, {
          ...init,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        if (attempt >= 2) throw e;
      }
    }
  };
  const headers = async (extra = {}) => ({
    apikey: anonKey,
    Authorization: `Bearer ${await session.token()}`,
    ...extra,
  });
  const rest = async (path, { method = "GET", body, prefer } = {}) => {
    const res = await send(`${url}/rest/v1/${path}`, {
      method,
      headers: await headers({
        "Content-Type": "application/json",
        ...(prefer ? { Prefer: prefer } : {}),
      }),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${res.status} ${await detail(res)}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };
  const all = async (path, order) => {
    const rows = [];
    for (let offset = 0; ; offset += PAGE) {
      const page = await rest(
        `${path}&order=${order}&limit=${PAGE}&offset=${offset}`,
      );
      rows.push(...page);
      if (page.length < PAGE) return rows;
    }
  };

  const removeObject = async (key) => {
    const res = await send(`${url}/storage/v1/object/files`, {
      method: "DELETE",
      headers: await headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ prefixes: [key] }),
    });
    // Storage's bulk delete answers 200 for a key that is already gone; a 404 counts as gone too.
    if (!res.ok && res.status !== 404)
      throw new Error(
        `Could not remove ${key}: ${res.status} ${await detail(res)}`,
      );
  };

  const deleteFile = async (id) => {
    const rows = await rest(`files?id=eq.${q(id)}`, {
      method: "DELETE",
      prefer: "return=representation",
    });
    if (!rows?.length) throw new Error(`File row not deleted: ${id}`);
  };

  const findFileByKey = async (key) => {
    const rows = await rest(
      `files?select=id,note_id&storage_path=eq.${q(key)}&limit=1`,
    );
    return rows?.[0] ?? null;
  };

  // A preview copy (<member>/<workspace>/.previews/<file id>.pdf|html) is pointed at by its
  // file's preview_path, never by a storage_path.
  const isPreviewKey = (key) => key.split("/")[2] === ".previews";
  const findFileByPreview = async (key) => {
    const rows = await rest(
      `files?select=id&preview_path=eq.${q(key)}&limit=1`,
    );
    return rows?.[0] ?? null;
  };

  const create = async ({ key, size, mime }) =>
    send(`${url}/storage/v1/upload/resumable`, {
      method: "POST",
      headers: await headers({
        "Tus-Resumable": "1.0.0",
        "Upload-Length": String(size),
        "x-upsert": "false",
        "Upload-Metadata": [
          `bucketName ${b64("files")}`,
          `objectName ${b64(key)}`,
          `contentType ${b64(mime ?? "application/octet-stream")}`,
          `cacheControl ${b64("3600")}`,
        ].join(","),
      }),
    });

  async function upload({ key, localPath, size, mime }) {
    let res = await create({ key, size, mime });
    if (res.status === 409) {
      // An object with no row is an earlier run that stopped between the two:
      // ours to replace. With a row it belongs to a finished (or concurrent)
      // import; never delete it. A preview copy is a row's when its preview_path names it (or,
      // should a row from before the database refused it, its storage_path).
      const owner = isPreviewKey(key)
        ? ((await findFileByPreview(key)) ?? (await findFileByKey(key)))
        : await findFileByKey(key);
      if (owner) throw new Error(`Already stored by another run: ${key}`);
      await removeObject(key);
      res = await create({ key, size, mime });
    }
    if (res.status !== 201)
      throw new Error(
        `Upload of ${key} refused: ${res.status} ${await detail(res)}`,
      );
    const raw = res.headers.get("Location");
    if (!raw) throw new Error(`Upload of ${key}: no Location returned`);
    // The bearer token only ever goes to the site it came from.
    let location;
    try {
      const target = new URL(raw, url);
      if (target.origin !== new URL(url).origin) throw new Error("origin");
      location = target.href;
    } catch {
      throw new Error(`Upload of ${key}: Location is not on the hive's origin`);
    }
    const valid = (h, from) => {
      const n = Number(h);
      return h !== null &&
        h !== "" &&
        Number.isInteger(n) &&
        n >= from &&
        n <= size
        ? n
        : null;
    };
    let offset = 0;
    let failures = 0;
    while (offset < size) {
      const end = Math.min(offset + CHUNK_BYTES, size);
      const chunk = await readChunk(localPath, offset, end);
      let why;
      try {
        const patch = await fetchFn(location, {
          method: "PATCH",
          headers: await headers({
            "Tus-Resumable": "1.0.0",
            "Upload-Offset": String(offset),
            "Content-Type": "application/offset+octet-stream",
          }),
          body: chunk,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (patch.status === 204) {
          const next = valid(patch.headers.get("Upload-Offset"), offset + 1);
          if (next !== null) {
            offset = next;
            failures = 0;
            continue;
          }
          why =
            valid(patch.headers.get("Upload-Offset"), 0) === null
              ? "204 with a missing or invalid Upload-Offset"
              : "204 without progress";
        } else why = `${patch.status} ${await detail(patch)}`;
      } catch (e) {
        why = e?.message ?? "network error";
      }
      if (++failures > RETRIES)
        throw new Error(`Upload of ${key} failed at byte ${offset}: ${why}`);
      await sleep(Math.min(500 * 2 ** (failures - 1), 10_000));
      try {
        const head = await fetchFn(location, {
          method: "HEAD",
          headers: await headers({ "Tus-Resumable": "1.0.0" }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (head.ok) {
          const at = valid(head.headers.get("Upload-Offset"), 0);
          if (at !== null) offset = at;
        }
      } catch {
        // counted as part of this failure; the next chunk attempt decides
      }
    }
    if (offset !== size)
      throw new Error(`Upload of ${key} ended at byte ${offset} of ${size}`);
  }

  return {
    async findWorkspace(name) {
      const rows = await rest(
        `workspaces?select=id&member_id=eq.${memberId}&name=eq.${q(name)}`,
      );
      return rows[0]?.id ?? null;
    },
    listNotes: (ws) =>
      all(`notes?select=id,path,created_at&workspace_id=eq.${ws}`, "path"),
    async listFiles(ws) {
      const rows = await all(
        `files?select=id,storage_path,name,size_bytes,note_id,source_path,file_date,preview_path,file_references(note_id)&workspace_id=eq.${ws}&member_id=eq.${memberId}`,
        "storage_path",
      );
      return rows.map(({ file_references, ...r }) => ({
        ...r,
        refs: (file_references ?? []).map((x) => x.note_id),
      }));
    },
    upload,
    removeObject,
    findFileByKey,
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
      const rows = await rest("files?select=id", {
        method: "POST",
        prefer: "return=representation",
        body: {
          hive_id: hiveId,
          member_id: memberId,
          workspace_id: workspaceId,
          note_id: homeId,
          storage_path: key,
          name,
          mime,
          size_bytes: size,
          source_path: sourcePath,
          file_date: fileDate,
        },
      });
      if (!rows?.[0]?.id) throw new Error(`File row not returned for ${key}`);
      return rows[0].id;
    },
    async insertReferences(fileId, noteIds) {
      if (!noteIds.length) return;
      await rest("file_references", {
        method: "POST",
        prefer: "return=minimal,resolution=ignore-duplicates",
        body: noteIds.map((note_id) => ({ file_id: fileId, note_id })),
      });
    },
    deleteFile,
    // Objects first, then the row: a failed removal leaves the row so a re-run still finds the
    // object; a removal that finds nothing is fine.
    async deleteFileWithObjects(row) {
      await removeObject(row.storage_path);
      if (row.preview_path) await removeObject(row.preview_path);
      await deleteFile(row.id);
    },
    async setSource(id, sourcePath, fileDate) {
      await rest("rpc/file_set_source", {
        method: "POST",
        body: { p_file: id, p_source: sourcePath, p_date: fileDate },
      });
    },
    async setPreview(id, key) {
      await rest("rpc/file_set_preview", {
        method: "POST",
        body: { p_file: id, p_path: key },
      });
    },
    // The private note a file without a better home lives in; the gallery's upload makes the
    // same one (web/src/app/gallery/upload.ts).
    async ensureUploadsNote(ws) {
      const found = await rest(
        `notes?select=id&workspace_id=eq.${ws}&path=eq.Uploads.md&limit=1`,
      );
      if (found?.[0]?.id) return found[0].id;
      let made;
      try {
        made = await rest("notes?select=id", {
          method: "POST",
          prefer: "return=representation",
          body: {
            hive_id: hiveId,
            member_id: memberId,
            workspace_id: ws,
            path: "Uploads.md",
            title: "Uploads",
            visibility: "private",
            body: "Files you uploaded in the gallery.",
          },
        });
      } catch (err) {
        // A concurrent run made it first: the unique path refuses ours, so read theirs.
        if (!/^409 |23505|duplicate key/.test(String(err?.message))) throw err;
        const again = await rest(
          `notes?select=id&workspace_id=eq.${ws}&path=eq.Uploads.md&limit=1`,
        );
        if (!again?.[0]?.id) throw err;
        return again[0].id;
      }
      if (!made?.[0]?.id) throw new Error("Uploads note not returned");
      return made[0].id;
    },
  };
}
