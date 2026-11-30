import type * as ConfigMod from "./config.ts";
import type { Config } from "./config.ts";
import type { Phrase } from "./mac.ts";
import type { Report } from "./run.ts";
import { FolderMissing, KeyRefused, Unreachable } from "./store.ts";

/** What `now` touches outside itself; the tests swap these for in-memory ones. */
export type NowDeps = {
  loadConfig: typeof ConfigMod.loadConfig;
  loadState: typeof ConfigMod.loadState;
  saveState: typeof ConfigMod.saveState;
  keychainRead: () => string | null;
  acquireLock: () => (() => void) | null;
  run: (o: {
    config: Config;
    key: string;
    confirmDeletes: boolean;
  }) => Promise<Report>;
  notify: (phrase: Phrase) => void;
  log: (line: string) => void;
};

export async function now(
  confirmDeletes: boolean,
  d: NowDeps,
): Promise<number> {
  const config = d.loadConfig();
  const key = d.keychainRead();
  if (!config || !key) {
    d.log("not set up: run hive-sync setup");
    return 2;
  }
  const release = d.acquireLock();
  if (!release) {
    d.log("another run is still going; this one is skipped");
    return 0;
  }
  const state = d.loadState();
  const once = (phrase: Phrase) => {
    if (state.notified.includes(phrase)) return;
    d.notify(phrase);
    state.notified.push(phrase);
  };
  try {
    const r = await d.run({ config, key, confirmDeletes });
    const c = r.counts;
    // A run that completes is a success. A file that keeps failing is counted and shown, but it
    // is not a reason to say the sync is down; faults that hit every file throw instead.
    d.log(
      `ok added ${c.added} changed ${c.changed} moved ${c.moved} deleted ${c.deleted} skipped ${c.skipped} too-big ${c.too_big} held-back ${r.refusedDeletes} failed ${r.failed.length} deferred ${r.deferred}`,
    );
    state.failuresInRow = 0;
    // A good run clears what was told, so a fault that comes back is told again; held-back
    // deletes are the exception: the same count is told once, a new count again, and a run
    // with none clears it.
    const held: Phrase | null =
      r.refusedDeletes > 0
        ? `Hive sync held back ${Math.trunc(Number(r.refusedDeletes))} deletions. Run hive-sync --confirm-deletes to let them through.`
        : null;
    const told = held !== null && state.notified.includes(held);
    state.notified = [];
    if (held !== null) {
      if (!told) d.notify(held);
      state.notified.push(held);
    }
    state.last = {
      at: new Date().toISOString(),
      ok: true,
      added: c.added,
      changed: c.changed,
      moved: c.moved,
      deleted: c.deleted,
      tooBig: c.too_big,
      refused: r.refusedDeletes,
      failed: r.failed.length,
    };
    return 0;
  } catch (e) {
    if (e instanceof KeyRefused) {
      d.log("stopped: the sync key was refused");
      once("Your sync key was refused. Run hive-sync setup.");
    } else if (e instanceof FolderMissing) {
      d.log("stopped: the vault folder is missing or unreadable");
      once("Your vault folder is missing. Nothing was synced.");
    } else {
      state.failuresInRow++;
      // Only the hive's own errors have words fit for the log; a file-system error names a path.
      d.log(`stopped: ${e instanceof Unreachable ? e.message : "an error"}`);
      if (state.failuresInRow === 3)
        d.notify("Hive sync has failed 3 times in a row. See the log.");
    }
    if (state.last) state.last.ok = false;
    return 1;
  } finally {
    d.saveState(state);
    release();
  }
}
