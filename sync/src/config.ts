// Where the sync keeps its own things on this Mac. The project address and the publishable key
// are not secrets; the sync key is never here (it is in the Keychain).
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type { SyncIssue } from "../../web/src/settings/syncReview.ts";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type Config = {
  url: string;
  anonKey: string;
  folder: string;
  sourceId?: string;
  keyId?: string;
  workspaceId?: string;
  activating?: boolean;
  account?: "default" | "alternate";
};
export type State = {
  failuresInRow: number;
  /** Phrases already shown, so each is shown once until things change. */
  notified: string[];
  last?: {
    at: string;
    ok: boolean;
    added: number;
    changed: number;
    moved: number;
    deleted: number;
    tooBig: number;
    refused: number;
    /** Items that failed on their own and are tried again next run. */
    failed?: number;
    deferred?: number;
    issues?: SyncIssue[];
    stopped?: "offline" | "signed-out" | "folder-missing" | "error";
    successAt?: string;
  };
};

const read = <T>(file: string): T | null => {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
};
const write = (file: string, value: unknown) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
};

export type ConfigStore = {
  paths: {
    dir: string;
    config: string;
    state: string;
    cache: string;
    lock: string;
  };
  loadConfig(): Config | null;
  saveConfig(c: Config): void;
  clearConfig(): void;
  loadState(): State;
  saveState(s: State): void;
};

export function configAt(dir: string): ConfigStore {
  const p = {
    dir,
    config: join(dir, "config.json"),
    state: join(dir, "state.json"),
    cache: join(dir, "cache.json"),
    lock: join(dir, "run.lock"),
  };
  return {
    paths: p,
    loadConfig: () => read<Config>(p.config),
    saveConfig: (c) => write(p.config, c),
    clearConfig: () => {
      rmSync(p.config, { force: true });
      rmSync(p.state, { force: true });
    },
    loadState: () => read<State>(p.state) ?? { failuresInRow: 0, notified: [] },
    saveState: (s) => write(p.state, s),
  };
}

const mac = configAt(
  join(homedir(), "Library", "Application Support", "hive-sync"),
);
export const paths = {
  ...mac.paths,
  log: join(homedir(), "Library", "Logs", "hive-sync.log"),
  agent: join(homedir(), "Library", "LaunchAgents", "ai.hive-mind.sync.plist"),
};
export const loadConfig = mac.loadConfig;
export const saveConfig = mac.saveConfig;
export const loadState = mac.loadState;
export const saveState = mac.saveState;
