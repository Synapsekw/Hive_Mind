import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configAt } from "../src/config.ts";

test("configAt keeps config and state under the given folder, private", () => {
  const dir = join(mkdtempSync(join(tmpdir(), "cfg-")), "app");
  const c = configAt(dir);
  assert.equal(c.paths.config, join(dir, "config.json"));
  assert.equal(c.paths.cache, join(dir, "cache.json"));
  assert.equal(c.paths.lock, join(dir, "run.lock"));
  assert.equal(c.loadConfig(), null);
  assert.deepEqual(c.loadState(), { failuresInRow: 0, notified: [] });
  c.saveConfig({ url: "https://p.supabase.co", anonKey: "pk", folder: "/v" });
  assert.deepEqual(c.loadConfig(), {
    url: "https://p.supabase.co",
    anonKey: "pk",
    folder: "/v",
  });
  assert.equal(statSync(c.paths.config).mode & 0o777, 0o600);
  c.clearConfig();
  assert.equal(c.loadConfig(), null);
  assert.deepEqual(c.loadState(), { failuresInRow: 0, notified: [] });
});
