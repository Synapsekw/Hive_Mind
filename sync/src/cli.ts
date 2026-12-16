#!/usr/bin/env node
// hive-sync: keeps one Hive workspace equal to one vault folder on this Mac.
//
//   node sync/src/cli.ts setup [--url U] [--publishable-key K] [--folder F]
//   node sync/src/cli.ts now [--confirm-deletes]
//   node sync/src/cli.ts --confirm-deletes
//   node sync/src/cli.ts status
//   node sync/src/cli.ts uninstall
//
// The log gets one line per run: the time and the counts, never a path or a note's text.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import {
  loadConfig,
  loadState,
  paths,
  configAt,
  saveConfig,
  saveState,
  type Config,
} from "./config.ts";
import {
  acquireLock,
  installAgent,
  keychainDelete,
  keychainWrite,
  PENDING,
  keychainRead,
  keychainStore,
  notify,
  plist,
  removeAgent,
  type Phrase,
} from "./mac.ts";
import { now, type NowDeps } from "./now.ts";
import { restStore } from "./rest-store.ts";
import {
  issueLabels,
  readInventory,
  reviewChanges,
} from "../../web/src/settings/syncReview.ts";
import { scanFolder, folderId, runOnce, type Report } from "./run.ts";
import { syncSession } from "./session.ts";
import { FolderMissing, KeyRefused, Unreachable } from "./store.ts";

export type Command =
  | { cmd: "now"; confirmDeletes: boolean; scheduled: boolean }
  | { cmd: "setup"; url?: string; anonKey?: string; folder?: string }
  | { cmd: "status" }
  | { cmd: "uninstall" }
  | { cmd: "help" };

export function parseArgs(argv: string[]): Command {
  const flag = (name: string) => argv.includes(name);
  const value = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
  };
  const [first] = argv;
  if (first === "now" || first === "--confirm-deletes") {
    return {
      cmd: "now",
      confirmDeletes: flag("--confirm-deletes"),
      scheduled: flag("--scheduled"),
    };
  }
  if (first === "setup") {
    const out: Command = { cmd: "setup" };
    const url = value("--url");
    const anonKey = value("--publishable-key");
    const folder = value("--folder");
    if (url) out.url = url;
    if (anonKey) out.anonKey = anonKey;
    if (folder) out.folder = folder;
    return out;
  }
  if (first === "status") return { cmd: "status" };
  if (first === "uninstall") return { cmd: "uninstall" };
  return { cmd: "help" };
}

const log = (line: string) => {
  mkdirSync(dirname(paths.log), { recursive: true });
  appendFileSync(paths.log, `${new Date().toISOString()} ${line}\n`);
};

const realNowDeps: NowDeps = {
  loadConfig,
  loadState,
  saveState,
  keychainRead: () => keychainRead(loadConfig()?.account),
  acquireLock: () => acquireLock(paths.lock),
  run: async ({ config, key, confirmDeletes }) => {
    if (!config.sourceId || folderId(config.folder) !== config.sourceId)
      throw new FolderMissing();
    const store = restStore(config, syncSession({ ...config, key }));
    if (config.activating) {
      if ((await store.activate()) !== config.keyId) throw new KeyRefused();
      saveConfig({ ...config, activating: false });
    }
    return runOnce({
      sourceId: config.sourceId,
      scope: config.keyId,
      root: config.folder,
      cachePath: paths.cache,
      store,
      confirmDeletes,
    });
  },
  notify,
  log,
};

export { now, type NowDeps };

/** The Keychain and the sign-in that `replaceKey` leans on; the tests swap them. */
export type KeyDeps = {
  prompt: (account: string) => boolean;
  read: (account: string) => string | null;
  write: (key: string, account: string) => boolean;
  remove: (account: string) => void;
  signIn: (key: string) => Promise<void>;
  account?: string;
  review?: () => Promise<boolean>;
};

export type KeyResult =
  "ok" | "cancelled" | "not-stored" | "bad-format" | "refused" | "unreachable";

/**
 * Takes a pasted key into a separate account only after it has been read back, found well formed
 * and accepted by the hive. Until then it waits under `pending`, so a working key is never
 * overwritten by one that does not work. On any failure `pending` is removed and `default` is
 * as it was.
 */
export async function replaceKey(d: KeyDeps): Promise<KeyResult> {
  d.remove(PENDING);
  try {
    if (!d.prompt(PENDING)) return "not-stored";
    const key = d.read(PENDING);
    if (!key) return "bad-format";
    try {
      await d.signIn(key);
      if (d.review && !(await d.review())) return "cancelled";
    } catch (e) {
      return e instanceof KeyRefused ? "refused" : "unreachable";
    }
    return d.write(key, d.account ?? "default") ? "ok" : "not-stored";
  } finally {
    d.remove(PENDING);
  }
}

const isDirectory = (p: string) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

async function setup(c: Extract<Command, { cmd: "setup" }>): Promise<number> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (q: string, given?: string, fallback?: string) =>
    given ??
    ((await rl.question(`${q}${fallback ? ` [${fallback}]` : ""}: `)).trim() ||
      fallback ||
      "");
  const was = loadConfig();
  const url = await ask(
    "Hive address (https://….supabase.co)",
    c.url,
    was?.url,
  );
  const anonKey = await ask("Publishable key", c.anonKey, was?.anonKey);
  const folder = resolve(await ask("Vault folder", c.folder, was?.folder));
  rl.close();
  if (!isDirectory(folder)) {
    console.error("That is not a folder that exists.");
    return 2;
  }
  console.log(
    "Paste the sync key from Settings → Sync when asked (it is not shown).",
  );
  const release = acquireLock(paths.lock);
  if (!release) {
    console.error("A sync is running. Try setup when it finishes.");
    return 2;
  }
  const state = loadState();
  const account = was?.account === "alternate" ? "default" : "alternate";
  let store!: ReturnType<typeof restStore>;
  let next!: Config;
  try {
    const result = await replaceKey({
      prompt: keychainStore,
      read: keychainRead,
      write: keychainWrite,
      remove: keychainDelete,
      account,
      signIn: async (key) => {
        const session = syncSession({ url, anonKey, key });
        await session.token();
        store = restStore({ url, anonKey }, session);
      },
      review: async () => {
        const [scan, cloud] = await Promise.all([
          scanFolder(folder),
          readInventory(store.inventory),
        ]);
        if (!cloud.keyId) throw new KeyRefused();
        const preview = reviewChanges(scan.manifest, cloud.items, [
          ...scan.unreadable,
        ]);
        console.log(
          "Source",
          JSON.stringify(folder),
          "→",
          JSON.stringify(cloud.name),
          cloud.workspaceId,
        );
        if (cloud.activeId)
          console.log(
            "This replaces connection",
            cloud.activeId,
            "after setup succeeds.",
          );
        for (const [label, paths] of [
          ["Add", preview.additions],
          ["Replace or reconnect", preview.replacements],
          ["Move", preview.moves],
          [
            "Unrelated cloud notes kept unchanged",
            preview.adopt.map((a) => a.path),
          ],
          ["Missing locally, kept in the cloud", preview.removals],
          ["Too large or unreadable", preview.excluded],
        ] as const) {
          console.log(label, paths.length);
          for (const path of paths) console.log("  ", JSON.stringify(path));
        }
        if (preview.adopt.length)
          console.log(
            "Rename colliding paths or use the Mac app to review adoption.",
          );
        const confirm = createInterface({
          input: process.stdin,
          output: process.stdout,
        });
        try {
          if (
            (
              await confirm.question(
                "Type SYNC to connect this folder, or press return to cancel. ",
              )
            ).trim() !== "SYNC"
          )
            return false;
        } finally {
          confirm.close();
        }
        const check = await scanFolder(folder, undefined, scan.sourceId);
        if (JSON.stringify(scan.manifest) !== JSON.stringify(check.manifest)) {
          console.error("The folder changed. Review it again.");
          return false;
        }
        next = {
          url,
          anonKey,
          folder,
          account,
          keyId: cloud.keyId,
          workspaceId: cloud.workspaceId,
          sourceId: scan.sourceId,
        };
        return true;
      },
    });
    if (result !== "ok") {
      console.error(
        {
          cancelled: "Cancelled. The current connection is unchanged.",
          "not-stored": "The key was not stored in the Keychain.",
          "bad-format": "That is not a sync key.",
          refused: "The hive refused that setup key.",
          unreachable:
            "Could not compare the folder. Check the drive and connection.",
        }[result],
      );
      return 2;
    }
    const restore = () => {
      if (was) {
        saveConfig(was);
        saveState(state);
      } else configAt(paths.dir).clearConfig();
      keychainDelete(account);
    };
    try {
      saveConfig({ ...next, activating: true });
      saveState({ failuresInRow: 0, notified: [] });
      installAgent(
        plist({
          node: process.execPath,
          cli: fileURLToPath(import.meta.url),
          log: paths.log,
        }),
      );
    } catch {
      restore();
      console.error(
        "Local setup failed. The previous cloud connection is unchanged.",
      );
      return 2;
    }
    try {
      if ((await store.activate()) !== next.keyId) throw new KeyRefused();
    } catch (e) {
      if (e instanceof KeyRefused) {
        restore();
        if (!was) removeAgent();
        console.error("The connection changed. Start setup again.");
        return 2;
      }
      console.error(
        "Waiting for the hive to confirm setup. The next run will retry.",
      );
      return 1;
    }
    saveConfig(next);
    if (was) keychainDelete(was.account);
  } finally {
    release();
  }
  console.log(
    "Hive sync is set up. It runs now, every 15 minutes and at login.",
  );
  return now(false, realNowDeps);
}

/** launchd's StartInterval in the agent's plist. */
const EVERY_MS = 900_000;

/** The status line for the next run: the last run's time plus 15 minutes, when one is known. */
export function nextRun(lastAt: string | undefined): string {
  const t = lastAt ? Date.parse(lastAt) : NaN;
  return Number.isFinite(t)
    ? `Next run: ${new Date(t + EVERY_MS).toISOString()}`
    : "Next run: at the next login or within 15 minutes";
}

function status(): number {
  const config = loadConfig();
  const state = loadState();
  console.log(
    config ? `Folder: ${config.folder}\nHive: ${config.url}` : "Not set up.",
  );
  console.log(
    `Key in Keychain: ${keychainRead(config?.account) ? "yes" : "no"}`,
  );
  if (state.last) {
    const l = state.last;
    console.log(
      `Last run: ${l.at} ${l.ok ? "ok" : (l.stopped ?? "partial")} (added ${l.added}, changed ${l.changed}, moved ${l.moved}, deleted ${l.deleted}, too big ${l.tooBig}, held back ${l.refused})`,
    );
    if (l.successAt) console.log("Last fully successful run", l.successAt);
    if (l.deferred) console.log(l.deferred, "waiting for the next run");
    for (const issue of l.issues ?? [])
      console.log(JSON.stringify(issue.path), issueLabels[issue.reason]);
    if (l.failed) console.log(`${l.failed} items failed on the last run`);
  }
  console.log("Runs every 15 minutes and at login.");
  console.log(nextRun(state.last?.at));
  if (existsSync(paths.log)) {
    const lines = readFileSync(paths.log, "utf8")
      .trimEnd()
      .split("\n")
      .slice(-5);
    console.log(`Log (${paths.log}):\n${lines.join("\n")}`);
  }
  return 0;
}

function uninstall(): number {
  removeAgent();
  keychainDelete();
  keychainDelete("alternate");
  rmSync(paths.dir, { recursive: true, force: true });
  console.log(
    "Hive sync is removed from this Mac. Revoke its key in Settings → Sync.",
  );
  return 0;
}

export async function main(argv: string[]): Promise<number> {
  const c = parseArgs(argv);
  if (c.cmd === "now") return now(c.confirmDeletes, realNowDeps);
  if (c.cmd === "setup") return setup(c);
  if (c.cmd === "status") return status();
  if (c.cmd === "uninstall") return uninstall();
  console.log(
    "Usage: hive-sync setup | now [--confirm-deletes] | --confirm-deletes | status | uninstall",
  );
  return c.cmd === "help" ? 0 : 2;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
