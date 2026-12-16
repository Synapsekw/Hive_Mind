// Office file to PDF with LibreOffice, for the gallery's preview copy: headless, with a profile
// of its own in a temporary folder (so an open LibreOffice window does not get in the way),
// images reduced to 150 dpi, and killed after five minutes. Spec:
// docs/superpowers/specs/2026-12-15-gallery-tidy-design.md
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { pathToFileURL } from "node:url";

export const CONVERT_TIMEOUT_MS = 5 * 60 * 1000;
export const IMAGE_DPI = 150;
export const SOFFICE =
  process.env.SOFFICE ??
  (existsSync("/opt/homebrew/bin/soffice")
    ? "/opt/homebrew/bin/soffice"
    : "soffice");

const FILTERS = {
  pptx: "impress_pdf_Export",
  ppt: "impress_pdf_Export",
  docx: "writer_pdf_Export",
  doc: "writer_pdf_Export",
  xlsx: "calc_pdf_Export",
  xls: "calc_pdf_Export",
};

export function sofficeArgs(input, { outDir, profileDir }) {
  const filter = FILTERS[extname(input).slice(1).toLowerCase()];
  if (!filter) throw new Error(`not an Office file: ${basename(input)}`);
  const options = JSON.stringify({
    ReduceImageResolution: { type: "boolean", value: "true" },
    MaxImageResolution: { type: "long", value: String(IMAGE_DPI) },
  });
  return [
    `-env:UserInstallation=${pathToFileURL(profileDir).href}`,
    "--headless",
    "--norestore",
    "--convert-to",
    `pdf:${filter}:${options}`,
    "--outdir",
    outDir,
    input,
  ];
}

/** Runs a command (no shell) and kills its whole process group after `timeoutMs`. */
export function runProcess(cmd, args, { timeoutMs }) {
  return new Promise((resolve) => {
    let stderr = "";
    let timedOut = false;
    let done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, timedOut, stderr });
    };
    const child = spawn(cmd, args, {
      detached: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    child.stderr.on("data", (d) => {
      if (stderr.length < 4000) stderr += d;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, timeoutMs);
    child.on("error", (e) => {
      stderr += e.message;
      finish(null);
    });
    child.on("close", (code) => finish(code));
  });
}

export async function convertToPdf(
  input,
  {
    run = runProcess,
    soffice = SOFFICE,
    timeoutMs = CONVERT_TIMEOUT_MS,
    tmp = tmpdir(),
  } = {},
) {
  const work = mkdtempSync(join(tmp, "hive-convert-"));
  const cleanup = () => rmSync(work, { recursive: true, force: true });
  const outDir = join(work, "out");
  try {
    const r = await run(
      soffice,
      sofficeArgs(input, { outDir, profileDir: join(work, "profile") }),
      { timeoutMs },
    );
    if (r.timedOut)
      throw new Error(
        `conversion timed out after ${Math.round(timeoutMs / 60000)} minutes`,
      );
    const pdf = join(outDir, `${basename(input, extname(input))}.pdf`);
    if (r.code !== 0 || !existsSync(pdf))
      throw new Error(
        `conversion failed (exit ${r.code}): ${r.stderr.trim().slice(0, 200) || "no PDF made"}`,
      );
    return { pdf, cleanup };
  } catch (e) {
    cleanup();
    throw e;
  }
}
