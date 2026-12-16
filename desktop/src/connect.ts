// A staged key is encrypted in its own slot. Config selects the slot atomically. Until the
// local writes succeed, the previous key remains active on the server and untouched on disk.
import type { ConfigStore } from "../../sync/src/config.ts";
import { KeyRefused } from "../../sync/src/store.ts";
import type { SaveResult } from "../../web/src/settings/desktop.ts";

const KEY = /^hsync_[0-9a-f]{64}$/;

export async function connect(d: {
  folder: string | null;
  sourceId: string;
  key: string;
  keyId: string;
  workspaceId: string;
  url: string;
  anonKey: string;
  isDirectory(p: string): boolean;
  signIn(key: string): Promise<void>;
  keys: { write(k: string): boolean };
  config: ConfigStore;
  activate(): Promise<void>;
}): Promise<SaveResult> {
  if (!d.folder || !d.isDirectory(d.folder)) return "no-folder";
  if (!KEY.test(d.key)) return "bad-key";
  for (let attempt = 1; ; attempt++) {
    try {
      await d.signIn(d.key);
      break;
    } catch (e) {
      if (e instanceof KeyRefused) return "refused";
      if (attempt >= 2) return "unreachable";
    }
  }
  const was = d.config.loadConfig();
  const state = d.config.loadState();
  const next = {
    url: d.url,
    anonKey: d.anonKey,
    folder: d.folder,
    keyId: d.keyId,
    sourceId: d.sourceId,
    workspaceId: d.workspaceId,
  };
  const restore = () => {
    if (was) {
      d.config.saveConfig(was);
      d.config.saveState(state);
    } else d.config.clearConfig();
  };
  try {
    if (!d.keys.write(d.key)) return "not-stored";
    d.config.saveConfig({ ...next, activating: true });
    d.config.saveState({ failuresInRow: 0, notified: [] });
  } catch {
    restore();
    return "not-stored";
  }
  try {
    await d.activate();
  } catch (e) {
    if (e instanceof KeyRefused) {
      restore();
      return "refused";
    }
    // An acknowledgement could have been lost. Keep the durable setup for a safe retry.
    return "pending";
  }
  try {
    d.config.saveConfig(next);
  } catch {
    // The durable configuration already exists. Repeating activation is idempotent.
    return "pending";
  }
  return "ok";
}
