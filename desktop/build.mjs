// Bundles the main process and the preload. The site origin, project address and publishable
// key are fixed here from the environment; nothing secret is read.
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { checkRelease, checkSiteOrigin } from "./src/origin.ts";

const need = (k) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is not set`);
  return v;
};
if (process.argv.includes("--release"))
  checkRelease({
    site: need("HIVE_SITE_URL"),
    supabaseUrl: need("HIVE_SUPABASE_URL"),
    key: need("HIVE_PUBLISHABLE_KEY"),
  });
const define = {
  __HIVE_SITE_ORIGIN__: JSON.stringify(checkSiteOrigin(need("HIVE_SITE_URL"))),
  __HIVE_SUPABASE_URL__: JSON.stringify(need("HIVE_SUPABASE_URL")),
  __HIVE_PUBLISHABLE_KEY__: JSON.stringify(need("HIVE_PUBLISHABLE_KEY")),
};
const common = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  define,
  external: ["electron"],
  logLevel: "warning",
};
await build({
  ...common,
  entryPoints: ["src/main.ts"],
  outfile: "dist/main.cjs",
  external: ["electron", "electron-updater"],
});
await build({
  ...common,
  entryPoints: ["src/preload.ts"],
  outfile: "dist/preload.cjs",
});
// The menu-bar icon travels next to the bundles, so the app finds it the same way when packaged.
mkdirSync("dist", { recursive: true });
for (const f of ["trayTemplate.png", "trayTemplate@2x.png"])
  copyFileSync(`build/${f}`, `dist/${f}`);
