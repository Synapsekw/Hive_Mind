#!/usr/bin/env node
import { readFileSync, existsSync, writeFileSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import {
  createPilot,
  loadPilot,
  scan,
  flush,
  status,
  verify,
  checkIdentity,
} from "./queue.mjs";
import { prepare, runExec, coworkPrompt } from "./client.mjs";
import { connect } from "./hive.mjs";

process.umask(0o077);
const root = join(homedir(), "HivePilot");
const [action, param, expected] = process.argv.slice(2);
const login = () =>
  connect(
    parseEnv(readFileSync(new URL("../../.env", import.meta.url), "utf8")),
  );
const report = (s) => console.log(JSON.stringify(s, null, 2));

// Hold this lock across the snapshot, Hive delivery and receipt write. A stopped
// worker can leave its pid here. Only reclaim the lock if that process is gone.
async function locked(id, work) {
  const lock = join(loadPilot(root, id).state, "lock");
  if (existsSync(lock)) {
    const pid = Number(readFileSync(lock, "utf8"));
    if (Number.isSafeInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 0);
        throw Error("Already syncing");
      } catch (e) {
        if (e.code !== "ESRCH") throw e;
      }
      unlinkSync(lock);
    }
  }
  writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  try {
    return await work(loadPilot(root, id));
  } finally {
    unlinkSync(lock);
  }
}
async function sync(p) {
  if (scan(p).pending) await flush(p, await login());
  return status(p);
}
async function watch(id) {
  loadPilot(root, id);
  console.log(
    "Monitoring one pilot only. Ctrl-C stops capture. Counts cover observed events only.",
  );
  let last;
  for (;;) {
    try {
      const result = await locked(id, sync);
      const next = JSON.stringify(result);
      if (next !== last) report(result);
      last = next;
    } catch (e) {
      console.error("Unconfirmed delivery. Retrying.", e.code || e.message);
      last = undefined;
    }
    await delay(4000);
  }
}
async function main() {
  if (action === "new" || action === "cowork") {
    const client = action === "cowork" ? "cowork" : param;
    if (!["cowork", "codex"].includes(client))
      throw Error("Use the desktop app for shared capture");
    const { me } = await login();
    const p = createPilot(root, client, me);
    prepare(p);
    report(status(p));
    if (client === "cowork") {
      console.log("Plugin ZIP", join(p.state, "hive-mac-pilot.zip"));
      console.log(
        "For assisted capture, paste this once into a fresh Cowork conversation:\n\n" +
          coworkPrompt(p) +
          "\n",
      );
    }
    if (action === "cowork") return watch(p.id);
    return;
  }
  if (action === "exec") {
    const prompt = readFileSync(0, "utf8");
    if (!prompt.trim() || Buffer.byteLength(prompt) > 256 * 1024)
      throw Error(
        "Pass a nonempty synthetic test prompt of at most 256 KiB on stdin",
      );
    const sink = await login();
    const id = param || createPilot(root, "exec", sink.me).id;
    return locked(id, async (p) => {
      checkIdentity(p, sink);
      if (p.client !== "exec") throw Error("Expected a Codex exec pilot");
      report(scan(p));
      try {
        console.log(await runExec(p, prompt));
      } finally {
        report(await sync(p));
      }
    });
  }
  if (action === "verify")
    return locked(param, async (p) => {
      scan(p);
      report(
        await verify(
          p,
          await login(),
          expected === undefined ? undefined : Number(expected),
        ),
      );
    });
  if (action === "status") return report(status(loadPilot(root, param)));
  if (action === "sync") return report(await locked(param, sync));
  if (action === "watch") return watch(param);
  throw Error(
    "Use cowork, new codex|cowork, exec [ID] (stdin), watch ID, sync ID, verify ID [turn count] or status ID",
  );
}
main().catch((e) => {
  console.error(e.code || e.message);
  process.exitCode = 1;
});
