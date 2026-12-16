// The converter: LibreOffice turns an Office file into a PDF with images at 150 dpi, in a
// temporary folder, and gives up after five minutes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  CONVERT_TIMEOUT_MS,
  convertToPdf,
  IMAGE_DPI,
  runProcess,
  sofficeArgs,
} from "../scripts/import-files/convert.mjs";

const OPTIONS =
  '{"ReduceImageResolution":{"type":"boolean","value":"true"},"MaxImageResolution":{"type":"long","value":"150"}}';

test("five minutes, 150 dpi", () => {
  assert.equal(CONVERT_TIMEOUT_MS, 5 * 60 * 1000);
  assert.equal(IMAGE_DPI, 150);
});

test("the command line: headless, its own profile, the right PDF filter, images at 150 dpi", () => {
  assert.deepEqual(
    sofficeArgs("/v/decks/Aldar deck.pptx", {
      outDir: "/t/out",
      profileDir: "/t/profile",
    }),
    [
      `-env:UserInstallation=${pathToFileURL("/t/profile").href}`,
      "--headless",
      "--norestore",
      "--convert-to",
      `pdf:impress_pdf_Export:${OPTIONS}`,
      "--outdir",
      "/t/out",
      "/v/decks/Aldar deck.pptx",
    ],
  );
  for (const [name, filter] of [
    ["a.ppt", "impress_pdf_Export"],
    ["a.DOCX", "writer_pdf_Export"],
    ["a.doc", "writer_pdf_Export"],
    ["a.xlsx", "calc_pdf_Export"],
    ["a.xls", "calc_pdf_Export"],
  ])
    assert.equal(
      sofficeArgs(`/v/${name}`, { outDir: "o", profileDir: "/p" })[4],
      `pdf:${filter}:${OPTIONS}`,
    );
  assert.throws(
    () => sofficeArgs("/v/a.pdf", { outDir: "o", profileDir: "/p" }),
    /not an Office file/,
  );
});

test("a conversion that writes its PDF answers its path; cleanup removes the temporary folder", async () => {
  let seen;
  const run = async (cmd, args, opts) => {
    seen = { cmd, args, opts };
    const outDir = args[args.indexOf("--outdir") + 1];
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "Aldar deck.pdf"), "%PDF-1.4");
    return { code: 0, timedOut: false, stderr: "" };
  };
  const out = await convertToPdf("/v/Aldar deck.pptx", {
    run,
    soffice: "soffice-test",
  });
  assert.equal(seen.cmd, "soffice-test");
  assert.equal(seen.opts.timeoutMs, 300000);
  assert.ok(out.pdf.endsWith("/out/Aldar deck.pdf"));
  assert.ok(existsSync(out.pdf));
  out.cleanup();
  assert.equal(existsSync(out.pdf), false);
});

test("a conversion that times out or fails rejects with the reason and leaves nothing behind", async () => {
  let outDir;
  const slow = async (_c, args) => {
    outDir = args[args.indexOf("--outdir") + 1];
    return { code: null, timedOut: true, stderr: "" };
  };
  await assert.rejects(
    convertToPdf("/v/a.pptx", { run: slow }),
    /conversion timed out after 5 minutes/,
  );
  assert.equal(existsSync(join(outDir, "..")), false);
  const broken = async () => ({
    code: 1,
    timedOut: false,
    stderr: "Error: source file could not be loaded\n",
  });
  await assert.rejects(
    convertToPdf("/v/a.docx", { run: broken }),
    /conversion failed \(exit 1\): Error: source file could not be loaded/,
  );
  const silent = async () => ({ code: 0, timedOut: false, stderr: "" });
  await assert.rejects(
    convertToPdf("/v/a.xlsx", { run: silent }),
    /no PDF made/,
  );
});

test("runProcess kills a process that outlives its timeout", async () => {
  const started = Date.now();
  const r = await runProcess(
    process.execPath,
    ["-e", "setTimeout(() => {}, 30000)"],
    {
      timeoutMs: 300,
    },
  );
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - started < 5000);
  const ok = await runProcess(process.execPath, ["-e", "process.exit(0)"], {
    timeoutMs: 5000,
  });
  assert.deepEqual([ok.code, ok.timedOut], [0, false]);
});
