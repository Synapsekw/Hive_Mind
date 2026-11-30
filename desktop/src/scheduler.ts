// Runs the sync now, on every tick, and on demand, never two at once. A trigger during a run is
// kept and run once after it; a confirm asked for during a run is not lost.
export function createScheduler(o: {
  run: (confirm: boolean) => Promise<void>;
  everyMs: number;
  timers?: {
    set(fn: () => void, ms: number): unknown;
    clear(h: unknown): void;
  };
}) {
  const timers = o.timers ?? {
    set: (fn: () => void, ms: number) => setInterval(fn, ms),
    clear: (h: unknown) => clearInterval(h as NodeJS.Timeout),
  };
  let handle: unknown = null;
  let running: Promise<void> | null = null;
  let again: { confirm: boolean } | null = null;
  let after: Promise<void> | null = null;

  const go = (confirm: boolean): Promise<void> => {
    let p: Promise<void>;
    try {
      p = o.run(confirm);
    } catch (e) {
      p = Promise.reject(e);
    }
    running = p
      .catch(() => {})
      .finally(() => {
        running = null;
      });
    return running;
  };

  function trigger(confirm = false): Promise<void> {
    if (!running) return go(confirm);
    again = { confirm: (again?.confirm ?? false) || confirm };
    after ??= running.then(() => {
      const next = again!;
      again = null;
      after = null;
      return go(next.confirm);
    });
    return after;
  }

  return {
    start() {
      if (handle !== null) return;
      handle = timers.set(() => void trigger(), o.everyMs);
      void trigger();
    },
    stop() {
      if (handle !== null) timers.clear(handle);
      handle = null;
    },
    /** Whether the schedule is on: `start` already runs once, so a caller triggers only then. */
    started: () => handle !== null,
    trigger,
  };
}
