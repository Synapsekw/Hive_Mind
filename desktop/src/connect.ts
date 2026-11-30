// Sets this Mac up for one workspace: the folder must exist, the key must be well formed and
// accepted by the hive, and only then is anything stored. A failure leaves the old local setup
// untouched, but the page made the new key first, and making it already replaced the workspace's
// key on the server: a Mac that was syncing keeps a key that no longer works. So a sign-in that
// could not reach the hive is tried once more before giving up (a refused key is not).
// The folder is only ever the one just picked in the Mac's picker; null answers "no-folder".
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
  for (let attempt = 1; ; attempt++) {
    try {
      await d.signIn(d.key);
      break;
    } catch (e) {
      if (e instanceof KeyRefused) return "refused";
      if (attempt >= 2) return "unreachable";
    }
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
