// One run of the engine for the app: `now` with the app's own config folder, key store, lock and
// log. The app shows state in its window and menu bar, so `now`'s notifications are dropped.
import { acquireLock } from "../../sync/src/lock.ts";
import { now } from "../../sync/src/now.ts";
import type { Config, ConfigStore } from "../../sync/src/config.ts";
import { restStore } from "../../sync/src/rest-store.ts";
import { folderId, runOnce, type Report } from "../../sync/src/run.ts";
import { FolderMissing, KeyRefused } from "../../sync/src/store.ts";
import { syncSession } from "../../sync/src/session.ts";
import type { Outcome } from "./status.ts";

export type RunnerDeps = {
  config: ConfigStore;
  keys: { read(): string | null };
  run: (o: {
    config: Config;
    key: string;
    confirmDeletes: boolean;
    cachePath: string;
    progress: (done: number, total: number) => void;
  }) => Promise<Report>;
  log: (line: string) => void;
};

/** A fetch that refuses once `stopped()` is true, so nothing more leaves after Stop. */
export function stoppable(
  stopped: () => boolean,
  fetchFn: typeof fetch = fetch,
): typeof fetch {
  return (input, init) =>
    stopped() ? Promise.reject(new Error("stopped")) : fetchFn(input, init);
}

/** The engine's run, cut off at the network once `stopped()` is true. */
export const realRunUntil =
  (stopped: () => boolean): RunnerDeps["run"] =>
  async ({ config, key, confirmDeletes, cachePath, progress }) => {
    // Existing installations without a recorded source must review the folder once.
    if (!config.sourceId || folderId(config.folder) !== config.sourceId)
      throw new FolderMissing();
    const f = stoppable(stopped);
    const store = restStore(config, syncSession({ ...config, key }, f), f);
    if (config.activating && (await store.activate()) !== config.keyId)
      throw new KeyRefused();
    return runOnce({
      sourceId: config.sourceId,
      scope: config.keyId,
      root: config.folder,
      cachePath,
      store,
      confirmDeletes,
      progress,
    });
  };

export const realRun: RunnerDeps["run"] = realRunUntil(() => false);

export async function syncOnce(
  d: RunnerDeps,
  confirmDeletes: boolean,
  progress: (done: number, total: number) => void,
): Promise<Outcome> {
  let ran: Outcome | null = null;
  const code = await now(confirmDeletes, {
    loadConfig: d.config.loadConfig,
    loadState: d.config.loadState,
    saveState: d.config.saveState,
    keychainRead: () => d.keys.read(),
    acquireLock: () => acquireLock(d.config.paths.lock),
    run: async (o) => {
      try {
        const report = await d.run({
          ...o,
          cachePath: d.config.paths.cache,
          progress,
        });
        ran = { kind: "ok", report };
        return report;
      } catch (error) {
        ran = { kind: "error", error };
        throw error;
      }
    },
    notify: () => {},
    log: d.log,
  });
  if (ran) return ran;
  return code === 2 ? { kind: "not-set-up" } : { kind: "skipped" };
}
