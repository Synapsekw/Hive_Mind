// The bundler makes one self-contained copy of a page whose parts sit beside it, reading only
// inside the page's own folder. Spec: docs/superpowers/specs/2026-12-15-gallery-tidy-design.md
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  bundleHtml,
  isLocalRef,
  MAX_BUNDLE_BYTES,
} from "../scripts/import-files/bundle.mjs";

const vault = () => {
  const root = mkdtempSync(join(tmpdir(), "bundle-"));
  const put = (rel, data) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), data);
    return join(root, rel);
  };
  return { root, put };
};
const b64 = (s) => Buffer.from(s).toString("base64");

test("the cap is 60 MB; local references are paths, not schemes, //hosts or #ids", () => {
  assert.equal(MAX_BUNDLE_BYTES, 60 * 1024 * 1024);
  for (const r of ["a.js", "./a.js", "img/a b.png", "../x.css"])
    assert.equal(isLocalRef(r), true, r);
  for (const r of [
    "https://cdn.example/a.js",
    "//cdn/a.js",
    "data:image/png;base64,AA",
    "#top",
    "blob:x",
    "mailto:a@b",
    "",
  ])
    assert.equal(isLocalRef(r), false, r);
});

test("a page with nothing beside it needs no copy", () => {
  const { put } = vault();
  const page = put(
    "deck/a.html",
    `<html><head><script src="https://cdn.example/x.js"></script><link rel="stylesheet" href="//cdn/x.css"></head>
     <body><img src="data:image/png;base64,AAAA"><a href="#s2">next</a><script>let x = 1</script></body></html>`,
  );
  assert.deepEqual(bundleHtml(page), { status: "self-contained" });
});

test("inlines scripts, stylesheets with their fonts, images, srcset, sources and CSS url()", () => {
  const { put } = vault();
  put("deck/js/app.js", "document.title = '</script> ok';");
  put(
    "deck/css/site.css",
    "@font-face{src:url(../fonts/f.woff2)} body{background:url('bg.png')}",
  );
  put("deck/fonts/f.woff2", "FONT");
  put("deck/css/bg.png", "BG");
  put("deck/img/a.png", "A");
  put("deck/img/a2.png", "A2");
  put("deck/media/v.mp4", "V");
  put("deck/img/hero.jpg", "H");
  const page = put(
    "deck/index.html",
    `<html><head><link rel="stylesheet" href="css/site.css"><style>.h{background:url(img/hero.jpg)}</style></head>
<body><img src="img/a.png" srcset="img/a.png 1x, img/a2.png 2x" alt="a">
<video><source src="media/v.mp4" type="video/mp4"></video>
<div style="background:url(img/hero.jpg)"></div>
<script src="js/app.js"></script></body></html>`,
  );
  const out = bundleHtml(page);
  assert.equal(out.status, "bundled");
  const html = out.html;
  for (const ref of [
    "css/site.css",
    "img/a.png",
    "img/a2.png",
    "media/v.mp4",
    "img/hero.jpg",
    "js/app.js",
    "fonts/f.woff2",
    "bg.png",
  ])
    assert.ok(!html.includes(ref), `still refers to ${ref}`);
  assert.match(html, /<style>@font-face\{src:url\("data:font\/woff2;base64,/);
  assert.ok(html.includes(`data:image/png;base64,${b64("BG")}`));
  assert.ok(html.includes(`src="data:image/png;base64,${b64("A")}"`));
  assert.ok(html.includes(`data:image/png;base64,${b64("A2")} 2x`));
  assert.ok(html.includes(`src="data:video/mp4;base64,${b64("V")}"`));
  assert.ok(
    html.includes(
      `style="background:url('data:image/jpeg;base64,${b64("H")}')"`,
    ),
  );
  assert.ok(
    html.includes("<script>document.title = '<\\/script> ok';</script>"),
  );
});

test("refuses anything outside the vault, even when it exists", () => {
  const { put } = vault();
  put("secret.png", "S");
  put("deck/sub/x.css", "a{background:url(../../secret.png)}");
  const up = put("deck/a.html", `<img src="../secret.png">`);
  assert.deepEqual(bundleHtml(up), {
    status: "refused",
    reason: "outside the vault: ../secret.png",
  });
  const viaCss = put("deck/b.html", `<link rel="stylesheet" href="sub/x.css">`);
  assert.match(
    bundleHtml(viaCss).reason,
    /outside the vault: \.\.\/\.\.\/secret\.png/,
  );
  const abs = put("deck/c.html", `<img src="/etc/hosts">`);
  assert.match(bundleHtml(abs).reason, /not a path beside the page/);
});

test("refuses a module that imports others, inlines one that does not", () => {
  const { put } = vault();
  put("d/app.js", "import { x } from './lib.js';\nconsole.log(x);");
  put("d/lib.js", "export const x = 1;");
  put("d/solo.js", "console.log(1);");
  const imports = put(
    "d/a.html",
    `<script type="module" src="app.js"></script>`,
  );
  assert.match(
    bundleHtml(imports).reason,
    /a module that imports others: app\.js/,
  );
  const inline = put(
    "d/b.html",
    `<img src="lib.js"><script type="module">import "./lib.js";</script>`,
  );
  assert.match(bundleHtml(inline).reason, /a module that imports others/);
  const solo = put("d/c.html", `<script type="module" src="solo.js"></script>`);
  const out = bundleHtml(solo);
  assert.equal(out.status, "bundled");
  assert.ok(
    out.html.includes(`<script type="module">console.log(1);</script>`),
  );
  // A module that imports only from the web needs nothing beside it.
  const web = put(
    "d/e.html",
    `<script type="module">import x from "https://cdn.example/x.js";</script>`,
  );
  assert.deepEqual(bundleHtml(web), { status: "self-contained" });
});

test("refuses a missing asset and a result over the cap", () => {
  const { put } = vault();
  const missing = put("d/a.html", `<img src="img/gone.png">`);
  assert.deepEqual(bundleHtml(missing), {
    status: "refused",
    reason: "missing: img/gone.png",
  });
  put("d/big.png", "x".repeat(4000));
  const big = put("d/b.html", `<img src="big.png">`);
  assert.match(bundleHtml(big, { maxBytes: 1000 }).reason, /too big/);
});

test("a percent-encoded name and a query or fragment still find the file", () => {
  const { put } = vault();
  put("d/img/a b.png", "AB");
  const page = put("d/a.html", `<img src="img/a%20b.png?v=2#x">`);
  assert.ok(
    bundleHtml(page).html.includes(`data:image/png;base64,${b64("AB")}`),
  );
});

test("refuses a symlink that points outside the vault", () => {
  const { root, put } = vault();
  put("secret.png", "S");
  put("deck/ok.txt", "x");
  symlinkSync(join(root, "secret.png"), join(root, "deck", "l.png"));
  const page = put("deck/a.html", `<img src="l.png">`);
  assert.match(bundleHtml(page).reason, /outside the vault: l\.png/);
});

test("uppercase tags are handled and script text is left alone", () => {
  const { put } = vault();
  put("d/a.js", "1");
  put("d/s.css", "a{background:url(p.png)}");
  put("d/p.png", "P");
  const up = put(
    "d/a.html",
    `<SCRIPT SRC="a.js"></SCRIPT><STYLE>b{background:url(p.png)}</STYLE>`,
  );
  const out = bundleHtml(up);
  assert.equal(out.status, "bundled");
  assert.ok(!out.html.includes("a.js") && !out.html.includes("(p.png)"));
  const txt = put("d/b.html", `<SCRIPT>var s='<img src="p.png">'</SCRIPT>`);
  assert.deepEqual(bundleHtml(txt), { status: "self-contained" });
});

test("video and audio sources and posters, icons and @import are inlined", () => {
  const { put } = vault();
  put("d/v.mp4", "V");
  put("d/p.png", "P");
  put("d/s.mp3", "S");
  put("d/f.ico", "I");
  put("d/f.woff2", "F");
  put("d/sub/x.css", "@import 'y.css'; a{color:red}");
  put("d/sub/y.css", "@font-face{src:url(../f.woff2)}");
  put("d/z.css", "b{color:blue}");
  const page = put(
    "d/a.html",
    `<link rel="icon" href="f.ico"><video src="v.mp4" poster="p.png"></video><audio src="s.mp3"></audio>
<style>@import url(sub/x.css); @import "z.css" screen;</style>`,
  );
  const out = bundleHtml(page);
  assert.equal(out.status, "bundled");
  for (const r of [
    "v.mp4",
    "p.png",
    "s.mp3",
    "f.ico",
    "x.css",
    "y.css",
    "z.css",
    "f.woff2",
  ])
    assert.ok(!out.html.includes(r), r);
  assert.ok(out.html.includes("@media screen{b{color:blue}}"));
  assert.ok(out.html.includes("data:font/woff2;base64,"));
});

test("an import cycle is refused; leftover local references are refused", () => {
  const { put } = vault();
  put("d/a.css", "@import 'b.css';");
  put("d/b.css", "@import 'a.css';");
  assert.match(
    bundleHtml(put("d/c.html", `<link rel="stylesheet" href="a.css">`)).reason,
    /too deep/,
  );
  for (const tag of [
    `<iframe src="x.html"></iframe>`,
    `<embed src="x.swf">`,
    `<object data="x.swf"></object>`,
  ]) {
    put("d/x.html", "x");
    put("d/x.swf", "x");
    assert.match(
      bundleHtml(put("d/e.html", tag)).reason,
      /unsupported reference: x\.(html|swf)/,
    );
  }
});

test("shared files anywhere inside the vault are bundled; leaving the vault is refused", () => {
  const { root, put } = vault();
  put("a/_shared/kit.css", "k{background:url(img.png)}");
  put("a/_shared/img.png", "IMG");
  const page = put(
    "a/b/page.html",
    `<link rel="stylesheet" href="../_shared/kit.css">`,
  );
  const out = bundleHtml(page, { root });
  assert.equal(out.status, "bundled");
  assert.ok(!out.html.includes("kit.css") && !out.html.includes("(img.png)"));
  assert.ok(out.html.includes(`data:image/png;base64,${b64("IMG")}`));

  put("../outside.css", "x{}");
  const esc = put(
    "a/b/esc.html",
    `<link rel="stylesheet" href="../../../outside.css">`,
  );
  assert.equal(bundleHtml(esc, { root }).status, "refused");
  assert.match(bundleHtml(esc, { root }).reason, /outside the vault/);

  put("../outside-secret.png", "S");
  symlinkSync(join(root, "..", "outside-secret.png"), join(root, "a", "l.png"));
  const sym = put("a/b/sym.html", `<img src="../l.png">`);
  assert.match(
    bundleHtml(sym, { root }).reason,
    /outside the vault: \.\.\/l\.png/,
  );
});

test("data: URIs in url() are left alone, quoted or not, even with brackets and quotes", () => {
  const { root, put } = vault();
  const svg = `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0'/></svg>")`;
  assert.deepEqual(
    bundleHtml(put("d/a.html", `<style>.a{background:${svg}}</style>`), {
      root,
    }),
    { status: "self-contained" },
  );
  put(
    "d/s.css",
    `.a{background:${svg}} .b{background:url(data:image/png;base64,AA)}`,
  );
  assert.deepEqual(
    bundleHtml(put("d/b.html", `<link rel="stylesheet" href="s.css">`), {
      root,
    }).status,
    "bundled",
  );
  const mixed = bundleHtml(
    put(
      "d/c.html",
      `<style>.a{background:url('data:image/svg+xml,<svg a="(1)"/>')}</style>`,
    ),
    { root },
  );
  assert.deepEqual(mixed, { status: "self-contained" });
});

test("a quoted url holding a bracket finds the local file", () => {
  const { root, put } = vault();
  put("d/a (1).png", "P1");
  const out = bundleHtml(
    put("d/a.html", `<style>.a{background:url("a (1).png")}</style>`),
    { root },
  );
  assert.equal(out.status, "bundled");
  assert.ok(out.html.includes(`data:image/png;base64,${b64("P1")}`));
});

test("a data: URI holding < and > in a quoted attribute is left alone", () => {
  const { root, put } = vault();
  const svg = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'><text y='9'>x</text></svg>`;
  for (const html of [
    `<link rel="icon" href="${svg}">`,
    `<img src="${svg}" alt="a">`,
  ])
    assert.deepEqual(bundleHtml(put("d/a.html", html), { root }), {
      status: "self-contained",
    });
});

test("hidden files and folders in the vault are never inlined", () => {
  const { root, put } = vault();
  put(".env", "KEY=1");
  put("d/.cache/x.png", "X");
  put("d/.hid.png", "H");
  for (const [name, html] of [
    ["a", `<img src="../.env">`],
    ["b", `<img src=".cache/x.png">`],
    ["c", `<img src=".hid.png">`],
  ]) {
    const out = bundleHtml(put(`d/${name}.html`, html), { root });
    assert.equal(out.status, "refused", name);
    assert.match(out.reason, /^hidden file: /);
  }
});

test("a stray quote in an unquoted attribute does not swallow the next tags", () => {
  const { root, put } = vault();
  const page = put(
    "d/a.html",
    `<div title=it's><link rel="stylesheet" href="missing.css"><p>don't</p>`,
  );
  assert.equal(bundleHtml(page, { root }).reason, "missing: missing.css");
  const ok = put("d/b.html", `<div title=it's><p>don't</p></div>`);
  assert.deepEqual(bundleHtml(ok, { root }), { status: "self-contained" });
});

test("a > inside a quoted script or style attribute does not end the tag", () => {
  const { root, put } = vault();
  const page = put(
    "d/a.html",
    `<script data-x="a>b" src="missing.js"></script>`,
  );
  assert.equal(bundleHtml(page, { root }).reason, "missing: missing.js");
  put("d/ok.js", "1");
  const ok = put("d/b.html", `<script data-x="a>b" src="ok.js"></script>`);
  assert.equal(bundleHtml(ok, { root }).status, "bundled");
});
