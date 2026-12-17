// Private Mac preview. Only public app configuration goes into the bundle.
// No publishing targets, updater feed, login registration or notarization secrets.
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { parseEnv } from "node:util";
import { parse } from "yaml";
import { build, Platform, Arch } from "electron-builder";
const { SUPABASE_ANON_KEY, SUPABASE_URL, HIVE_SITE_URL } = parseEnv(
  readFileSync("../.env", "utf8"),
);
if (!SUPABASE_ANON_KEY?.startsWith("sb_publishable_"))
  throw Error("Use a public project key");
execFileSync(process.execPath, ["build.mjs", "--preview"], {
  stdio: "inherit",
  env: {
    ...process.env,
    HIVE_SITE_URL,
    HIVE_SUPABASE_URL: SUPABASE_URL,
    HIVE_PUBLISHABLE_KEY: SUPABASE_ANON_KEY,
  },
});
const config = parse(readFileSync("electron-builder.yml", "utf8"));
// Use the shared product name while retaining the private installation's identity.
config.appId = "ai.synapse.hive-mind.preview";
config.directories.output = "release/private";
config.electronLanguages = ["en", "en-US"];
config.publish = null;
config.forceCodeSigning = true;
config.electronDist = realpathSync("node_modules/electron/dist");
config.mac.notarize = false; // Submit the tested, signed bundle with notarytool separately.
config.mac.target = ["dir"];
await build({
  targets: Platform.MAC.createTarget(
    "dir",
    process.arch === "arm64" ? Arch.arm64 : Arch.x64,
  ),
  publish: "never",
  config,
});
