import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("..", import.meta.url));
execFileSync(process.execPath, ["build.mjs"], {
  cwd: dir,
  env: {
    ...process.env,
    HIVE_SITE_URL: "https://hive-mind-synapse.netlify.app",
    HIVE_SUPABASE_URL: "https://p.supabase.co",
    HIVE_PUBLISHABLE_KEY: "sb_publishable_test",
  },
});
const main = readFileSync(`${dir}/dist/main.cjs`, "utf8");
const preload = readFileSync(`${dir}/dist/preload.cjs`, "utf8");

test("the window is isolated and sandboxed", () => {
  assert.match(main, /contextIsolation:\s*!0|contextIsolation:\s*true/);
  assert.match(main, /sandbox:\s*!0|sandbox:\s*true/);
  assert.match(main, /nodeIntegration:\s*!1|nodeIntegration:\s*false/);
});

test("the release config signs, notarizes and publishes to this repo", () => {
  const yml = readFileSync(`${dir}/electron-builder.yml`, "utf8");
  assert.match(yml, /appId:\s*ai\.synapse\.hive-mind/);
  assert.match(yml, /hardenedRuntime:\s*true/);
  assert.match(yml, /notarize:\s*true/);
  assert.match(yml, /provider:\s*github/);
  assert.match(yml, /owner:\s*Synapsekw/);
  assert.match(yml, /repo:\s*Hive_Mind/);
  assert.match(yml, /target:[\s\S]*dmg[\s\S]*zip/);
});

test("the preload only exposes the bridge, only on the site", () => {
  assert.ok(preload.includes("https://hive-mind-synapse.netlify.app"));
  assert.ok(preload.includes("hiveDesktop"));
  assert.ok(!/require\(["']node:/.test(preload));
});

test("no secret names are in the app", () => {
  for (const f of [main, preload]) {
    assert.ok(!/service_role|SUPABASE_SERVICE|JWT_SECRET/i.test(f));
  }
});
