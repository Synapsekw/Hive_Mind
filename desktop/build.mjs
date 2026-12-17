// Bundles the main process and the preload. The site origin, project address and publishable
// key are fixed here from the environment; nothing secret is read.
import { build } from "esbuild";
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { checkRelease, checkSiteOrigin } from "./src/origin.ts";

const need = (k) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not set`);
  return v;
};
if (process.argv.includes("--release") || process.argv.includes("--preview"))
  checkRelease({
    site: need("HIVE_SITE_URL"),
    supabaseUrl: need("HIVE_SUPABASE_URL"),
    key: need("HIVE_PUBLISHABLE_KEY"),
  });
const preview = process.argv.includes("--preview");
const define = {
  __PRIVATE_PREVIEW__: JSON.stringify(process.argv.includes("--preview")),
  __HIVE_SITE_ORIGIN__: JSON.stringify(checkSiteOrigin(need("HIVE_SITE_URL"))),
  __HIVE_SUPABASE_URL__: JSON.stringify(need("HIVE_SUPABASE_URL")),
  __HIVE_PUBLISHABLE_KEY__: JSON.stringify(need("HIVE_PUBLISHABLE_KEY")),
};
const common = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  minifySyntax: true,
  define,
  external: ["electron"],
  logLevel: "warning",
};
await build({
  ...common,
  entryPoints: ["src/main.ts"],
  define: { ...define, "import.meta.url": '"file:///hook-unused-in-desktop"' },
  outfile: "dist/main.cjs",
  external: ["electron", "electron-updater"],
});
await build({
  ...common,
  entryPoints: [preview ? "src/capture-preload.ts" : "src/preload.ts"],
  loader: { ".html": "text", ".css": "text" },
  outfile: "dist/preload.cjs",
});
// The menu-bar icon travels next to the bundles, so the app finds it the same way when packaged.
mkdirSync("dist", { recursive: true });
for (const f of ["trayTemplate.png", "trayTemplate@2x.png"])
  copyFileSync(`build/${f}`, `dist/${f}`);
// Remove stale standalone panel assets when switching build variants.
for (const file of [
  "hook.py",
  "capture-preload.cjs",
  "capture.html",
  "capture.css",
  "capture-view.js",
  "capture.png",
])
  rmSync("dist/" + file, { force: true });
if (preview) copyFileSync("src/project-hook.py", "dist/project-hook.py");
else rmSync("dist/project-hook.py", { force: true });
