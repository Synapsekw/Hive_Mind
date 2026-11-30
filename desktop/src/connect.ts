// Sets this Mac up for one workspace: the folder must exist, the key must be well formed and
// accepted by the hive, and only then is anything stored. A failure leaves the old setup as it was.
import type { ConfigStore } from "../../sync/src/config.ts";
import { KeyRefused } from "../../sync/src/store.ts";
import type { SaveResult } from "../../web/src/settings/desktop.ts";

const KEY = /^hsync_[0-9a-f]{64}$/;

export async function connect(d: {
  folder: string | null;
  key: string;
  workspaceId: string;
  url: string;
  anonKey: string;
  isDirectory(p: string): boolean;
  signIn(key: string): Promise<void>;
  keys: { write(k: string): boolean };
  config: ConfigStore;
  saveWorkspace(id: string): void;
}): Promise<SaveResult> {
  if (!d.folder || !d.isDirectory(d.folder)) return "no-folder";
  if (!KEY.test(d.key)) return "bad-key";
  try {
    await d.signIn(d.key);
  } catch (e) {
    return e instanceof KeyRefused ? "refused" : "unreachable";
  }
  let stored = false;
  try {
    stored = d.keys.write(d.key);
  } catch {
    // A disk error while storing the key is the same answer as "could not store it".
  }
  if (!stored) return "not-stored";
  d.config.saveConfig({ url: d.url, anonKey: d.anonKey, folder: d.folder });
  d.config.saveState({ failuresInRow: 0, notified: [] });
  d.saveWorkspace(d.workspaceId);
  return "ok";
}
