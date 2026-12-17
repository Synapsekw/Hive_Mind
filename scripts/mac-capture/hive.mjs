import { signIn } from "../../mcp/src/sign-in.ts";
import { hash } from "./queue.mjs";
import { basename, extname } from "node:path";
export function formatEntry(e, bytes) {
  const heading =
    e.kind === "file"
      ? "File · " + e.path + " · SHA-256 " + e.sha
      : e.kind + " " + e.turn;
  const header = "**" + heading + "** · " + e.at + " · " + e.id;
  if (e.kind === "file") return header;
  // Prevent the append RPC's outer trim from discarding trailing spaces.
  const body =
    e.format === 2
      ? bytes.toString() + "\n\n<!-- end " + e.id + " -->"
      : bytes.toString().trim();
  return header + "\n\n" + body;
}
export function privateNote(n, me, pilot, links) {
  return (
    n?.workspace_id === me.workspace_id &&
    n.member_id === me.member_id &&
    n.hive_id === me.hive_id &&
    n.written_by_agent === me.agent_id &&
    n.effective === "private" &&
    n.quarantined === false &&
    n.frontmatter?.pilot === pilot &&
    links.length === 0
  );
}
const types = {
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  html: "text/html",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export async function connect({
  SUPABASE_URL: url,
  SUPABASE_ANON_KEY: anonKey,
  HIVE_AGENT_TOKEN: token,
  signal,
}) {
  if (!url || !anonKey || !token || !url.startsWith("https://"))
    throw Error("Missing Hive pilot configuration");
  const send = (input, init) => {
    if (!signal) return fetch(input, init);
    signal.throwIfAborted();
    return fetch(input, {
      ...init,
      signal: AbortSignal.any([signal, init.signal]),
    });
  };
  const { me, accessToken } = await signIn({ url, anonKey, token }, send);
  if (me.trust_tier !== "vendor")
    throw Error("Pilot needs a file-capable agent");
  const owner = {
    workspace_id: me.workspace_id,
    member_id: me.member_id,
    hive_id: me.hive_id,
  };
  async function deliver(p, e, bytes, readOnly = false) {
    const headers = {
      apikey: anonKey,
      Authorization: "Bearer " + accessToken,
      "x-hive-session": p.id,
    };
    async function request(path, label, body, mime) {
      const res = await send(url + path, {
        headers: {
          ...headers,
          ...(body ? { "Content-Type": mime || "application/json" } : {}),
          ...(mime ? { "x-upsert": "false" } : {}),
        },
        method: body ? "POST" : "GET",
        body: body ? (mime ? body : JSON.stringify(body)) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) throw Error(label + " HTTP " + res.status);
      return res;
    }
    const get = async (table, query) =>
      (
        await request(
          "/rest/v1/" + table + "?" + new URLSearchParams(query),
          table,
        )
      ).json();
    const post = (table, data) => request("/rest/v1/" + table, table, data);
    const path = "Hive pilot/" + p.id + ".md";
    async function check(create = false) {
      let [n] = await get("notes", {
        workspace_id: "eq." + me.workspace_id,
        path: "eq." + path,
        select:
          "id,hive_id,member_id,workspace_id,written_by_agent,body,frontmatter,quarantined,version,effective:note_visibility,session_id",
        limit: "1",
      });
      if (!n && create && !p.events.some((item) => item.receipt)) {
        await post("notes", {
          ...owner,
          path,
          title: "Hive pilot · " + p.source + " · " + p.id.slice(0, 8),
          body: "Mac capture pilot",
          frontmatter: { pilot: p.id, source: p.source },
        });
        return check();
      }
      const pinned = p.events.find((item) => item.receipt)?.receipt.note;
      if (
        !n ||
        (pinned && n.id !== pinned) ||
        !privateNote(
          n,
          me,
          p.id,
          await get("links", {
            select: "id",
            status: "eq.accepted",
            or: "(from_note.eq." + n.id + ",to_note.eq." + n.id + ")",
            limit: "1",
          }),
        )
      )
        throw Error("Missing, shared, held or foreign pilot note");
      return n;
    }
    const n = await check(!readOnly);
    if (readOnly && n.id !== e.receipt.note) throw Error("Unexpected note");
    let file;
    if (e.kind === "file") {
      const name = basename(e.path)
        .replace(/[^A-Za-z0-9._-]+/g, "-")
        .slice(-120);
      const key =
        me.member_id +
        "/" +
        me.workspace_id +
        "/outputs/capture/" +
        p.id +
        "/" +
        e.id +
        "-" +
        name;
      const mime =
        types[extname(e.path).slice(1).toLowerCase()] ||
        "application/octet-stream";
      const read = async () =>
        (
          await get("files", {
            storage_path: "eq." + key,
            select: "id,note_id,size_bytes,member_id,workspace_id",
            limit: "1",
          })
        )[0];
      file = await read();
      if (readOnly && (!file || file.id !== e.receipt.file))
        throw Error("Missing or changed file");
      let upError;
      if (!file) {
        try {
          await request(
            "/storage/v1/object/files/" + key,
            "storage",
            bytes,
            mime,
          );
        } catch (err) {
          upError = err;
        }
      }
      const verify = async () => {
        const res = await request(
          "/storage/v1/object/authenticated/files/" + key,
          "download",
        );
        if (hash(Buffer.from(await res.arrayBuffer())) !== e.sha)
          throw Error("File checksum mismatch");
      };
      if (!file) {
        if (upError) {
          try {
            await verify();
          } catch {
            throw upError;
          }
        }
        await post("files", {
          ...owner,
          note_id: n.id,
          name,
          mime,
          storage_path: key,
          size_bytes: bytes.length,
        });
        file = await read();
      }
      if (
        !file ||
        file.note_id !== n.id ||
        file.member_id !== me.member_id ||
        file.workspace_id !== me.workspace_id ||
        file.size_bytes !== bytes.length
      )
        throw Error("File receipt mismatch");
      await verify();
    }
    const text = formatEntry(e, bytes);
    if (readOnly && !n.body.includes(text)) throw Error("Missing event");
    if (!n.body.includes(text)) {
      const result = await (
        await post("rpc/agent_edit", {
          p_path: path,
          p_operation: e.id,
          p_append: text,
        })
      ).json();
      if (result.held) throw Error("Held for review");
    }
    if (readOnly) return;
    const saved = await check();
    if (saved.id !== n.id || !saved.body.includes(text))
      throw Error("Readback mismatch");
    return {
      note: saved.id,
      session: saved.session_id,
      version: saved.version,
      file: file?.id,
    };
  }
  return { me, deliver, check: (p, e, b) => deliver(p, e, b, true) };
}
