// One self-contained copy of a web page whose scripts, styles, images and fonts sit in files
// beside it: each is inlined as text or a data link. Only files inside the vault are read
// (a page may use shared files in a sibling or parent folder); nothing outside it, nothing over
// the network. A page that refers to nothing beside
// it needs no copy. Spec: docs/superpowers/specs/2026-12-15-gallery-tidy-design.md
import { readFileSync, realpathSync, statSync } from "node:fs";
import {
  dirname,
  extname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from "node:path";

export const MAX_BUNDLE_BYTES = 60 * 1024 * 1024;

const TYPES = {
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  wasm: "application/wasm",
};
const typeOf = (p) =>
  TYPES[extname(p).slice(1).toLowerCase()] ?? "application/octet-stream";

/** A reference to a file beside the page: not a scheme (https:, data:, blob:), not //host,
 * not #id. */
export function isLocalRef(ref) {
  const r = ref.trim();
  return (
    r !== "" &&
    !r.startsWith("#") &&
    !r.startsWith("//") &&
    !/^[a-z][a-z0-9+.-]*:/i.test(r)
  );
}

class Refused extends Error {}

// A module that loads files of its own: import … from "./x.js", import "./x.js", import("./x").
// A specifier with a scheme or //host is the web's, not the folder's.
const LOCAL = String.raw`["'](?![a-z][a-z0-9+.-]*:|\/\/)[^"']+["']`;
const LOCAL_IMPORT = new RegExp(
  String.raw`\b(?:import|export)\b[^"'\x60;]*?\bfrom\s*${LOCAL}|\bimport\s*${LOCAL}|\bimport\s*\(\s*${LOCAL}`,
  "i",
);
const isModule = (attrs) => /\btype\s*=\s*["']?module\b/i.test(attrs);

const ATTR = (name) =>
  new RegExp(
    String.raw`(\s${name}\s*=\s*)(?:"([^"]*)"|'([^']*)'|([^\s>]+))`,
    "i",
  );
const getAttr = (tag, name) => {
  const m = ATTR(name).exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4]) : null;
};
const setAttr = (tag, name, value) =>
  tag.replace(ATTR(name), (_m, head) => `${head}"${value}"`);
const dropAttr = (tag, name) => tag.replace(ATTR(name), "");

// Tag attributes: a quote is special only right after "=" (as in a browser); a stray quote in
// an unquoted value is plain text, and the tag ends at the first ">" outside a quoted value.
// Every position has exactly one way to match, so there is no backtracking blow-up.
const ATTRS = String.raw`(?:[^>"'=]|=\s*(?:"[^"]*"|'[^']*'|(?=[^"'\s>]))|["'])*`;
const TOKEN = new RegExp(
  String.raw`<!--[\s\S]*?-->|<script\b(${ATTRS})>([\s\S]*?)<\/script\s*>|<style\b(${ATTRS})>([\s\S]*?)<\/style\s*>|<[a-zA-Z]${ATTRS}>`,
  "gi",
);

// One CSS url(): quoted (may hold ')' or the other quote) or bare.
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi;

export function bundleHtml(
  htmlPath,
  { maxBytes = MAX_BUNDLE_BYTES, root: vaultRoot } = {},
) {
  const root = realpathSync(dirname(htmlPath));
  const vault = vaultRoot ? realpathSync(vaultRoot) : root;
  const inside = (full) => {
    const rel = relative(vault, full);
    return (
      rel !== "" &&
      rel !== ".." &&
      !rel.startsWith(`..${sep}`) &&
      !isAbsolute(rel)
    );
  };
  let inlined = 0;
  let bytes = 0;
  const tooBig = () =>
    new Refused(`too big (over ${+(maxBytes / 1048576).toFixed(4)} MB)`);

  const locate = (ref, fromDir) => {
    let p = ref.trim().split(/[?#]/)[0];
    try {
      p = decodeURIComponent(p);
    } catch {
      // Not percent-encoded after all; keep it as written.
    }
    if (p === "" || isAbsolute(p))
      throw new Refused(`not a path beside the page: ${ref}`);
    const full = resolve(fromDir, p);
    if (!inside(full)) throw new Refused(`outside the vault: ${ref}`);
    const hidden = (path) =>
      relative(vault, path)
        .split(sep)
        .some((seg) => seg.startsWith("."));
    if (hidden(full)) throw new Refused(`hidden file: ${ref}`);
    let real;
    try {
      real = realpathSync(full);
    } catch {
      throw new Refused(`missing: ${ref}`);
    }
    if (!inside(real)) throw new Refused(`outside the vault: ${ref}`);
    if (hidden(real)) throw new Refused(`hidden file: ${ref}`);
    const st = statSync(real);
    if (!st.isFile()) throw new Refused(`missing: ${ref}`);
    bytes += st.size;
    if (bytes > maxBytes) throw tooBig();
    inlined += 1;
    return real;
  };
  const dataUri = (path) =>
    `data:${typeOf(path)};base64,${readFileSync(path).toString("base64")}`;
  const IMPORT =
    /@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)|"([^"]*)"|'([^']*)')([^;]*);/gi;
  const css = (text, fromDir, depth = 0) =>
    text
      .replace(IMPORT, (m, a, b, c, d, e, media) => {
        const ref = a ?? b ?? c ?? d ?? e ?? "";
        if (!isLocalRef(ref)) return m;
        if (depth >= 8) throw new Refused(`imports nested too deep: ${ref}`);
        const file = locate(ref, fromDir);
        const body = css(readFileSync(file, "utf8"), dirname(file), depth + 1);
        const q = media.trim();
        return q ? `@media ${q}{${body}}` : body;
      })
      .replace(CSS_URL, (m, a, b, c) => {
        const ref = a ?? b ?? c ?? "";
        return isLocalRef(ref) ? `url("${dataUri(locate(ref, fromDir))}")` : m;
      });
  const srcset = (value) =>
    value
      .split(",")
      .map((part) => {
        const [url, ...rest] = part.trim().split(/\s+/);
        return url && isLocalRef(url)
          ? [dataUri(locate(url, root)), ...rest].join(" ")
          : part.trim();
      })
      .join(", ");

  const startTag = (tag) => {
    const name = /^<([a-zA-Z][\w-]*)/.exec(tag)[1].toLowerCase();
    let t = tag;
    if (name === "link") {
      const rel = (getAttr(t, "rel") ?? "").toLowerCase();
      const href = getAttr(t, "href");
      if (/\bstylesheet\b/.test(rel) && href !== null && isLocalRef(href)) {
        const file = locate(href, root);
        const body = css(readFileSync(file, "utf8"), dirname(file));
        return `<style>${body.replace(/<\/style/gi, "<\\/style")}</style>`;
      }
      if (/\bicon\b/.test(rel) && href !== null && isLocalRef(href))
        t = setAttr(t, "href", dataUri(locate(href, root)));
      return t;
    }
    if (["img", "source", "video", "audio"].includes(name)) {
      for (const attr of ["src", "poster"]) {
        const v = getAttr(t, attr);
        if (v !== null && isLocalRef(v))
          t = setAttr(t, attr, dataUri(locate(v, root)));
      }
      const set = getAttr(t, "srcset");
      if (set !== null) t = setAttr(t, "srcset", srcset(set));
    }
    const style = getAttr(t, "style");
    if (style !== null && /url\(/i.test(style))
      t = setAttr(t, "style", css(style, root).replace(/"/g, "'"));
    return t;
  };

  let out;
  try {
    out = readFileSync(htmlPath, "utf8").replace(
      TOKEN,
      (tag, sAttrs, sBody, stAttrs, stBody) => {
        if (tag.startsWith("<!--")) return tag;
        if (sAttrs !== undefined) {
          const src = getAttr(`<script${sAttrs}>`, "src");
          if (src !== null && isLocalRef(src)) {
            const js = readFileSync(locate(src, root), "utf8");
            if (isModule(sAttrs) && LOCAL_IMPORT.test(js))
              throw new Refused(`a module that imports others: ${src}`);
            return `<script${dropAttr(sAttrs, "src")}>${js.replace(/<\/script/gi, "<\\/script")}</script>`;
          }
          if (src === null && isModule(sAttrs) && LOCAL_IMPORT.test(sBody))
            throw new Refused("a module that imports others");
          return tag;
        }
        if (stAttrs !== undefined)
          return `<style${stAttrs}>${css(stBody, root)}</style>`;
        return startTag(tag);
      },
    );
  } catch (e) {
    if (e instanceof Refused) return { status: "refused", reason: e.message };
    throw e;
  }
  // Safety net: nothing local may be left dangling in the copy.
  const left = [];
  const dangling = (v) => v !== null && isLocalRef(v) && left.push(v);
  const urlsIn = (text) => {
    for (const m of text.matchAll(CSS_URL)) dangling(m[1] ?? m[2] ?? m[3]);
  };
  out.replace(TOKEN, (tag, sAttrs, _sBody, stAttrs, stBody) => {
    if (tag.startsWith("<!--")) return tag;
    if (sAttrs !== undefined)
      return (dangling(getAttr(`<script${sAttrs}>`, "src")), tag);
    if (stAttrs !== undefined) return (urlsIn(stBody), tag);
    const name = /^<([a-zA-Z][\w-]*)/.exec(tag)[1].toLowerCase();
    for (const attr of ["src", "poster", "data"]) dangling(getAttr(tag, attr));
    if (name === "link") dangling(getAttr(tag, "href"));
    const set = getAttr(tag, "srcset");
    if (set !== null)
      for (const part of set.split(/,\s+/))
        dangling(part.trim().split(/\s+/)[0]);
    const style = getAttr(tag, "style");
    if (style !== null) urlsIn(style);
    return tag;
  });
  if (left.length)
    return {
      status: "refused",
      reason: `unsupported reference: ${left[0]}`,
    };
  if (inlined === 0) return { status: "self-contained" };
  if (Buffer.byteLength(out) > maxBytes)
    return { status: "refused", reason: tooBig().message };
  return { status: "bundled", html: out };
}
