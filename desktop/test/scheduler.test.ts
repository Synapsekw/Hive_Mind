import { test } from "node:test";
import assert from "node:assert/strict";
import { createScheduler } from "../src/scheduler.ts";

const fakeTimers = () => {
  const fns: (() => void)[] = [];
  return {
    fns,
    set: (fn: () => void) => (fns.push(fn), fns.length),
    clear: () => {
      fns.length = 0;
    },
  };
};

test("start runs once now and then on every tick", async () => {
  const calls: boolean[] = [];
  const t = fakeTimers();
  const s = createScheduler({
    run: async (c) => {
      calls.push(c);
    },
    everyMs: 900_000,
    timers: t,
  });
  s.start();
  await new Promise((r) => setImmediate(r));
  t.fns[0]();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, [false, false]);
  s.stop();
  assert.equal(t.fns.length, 0);
});

test("a trigger during a run waits and runs once more; a confirm is not lost", async () => {
  const calls: boolean[] = [];
  let finish!: () => void;
  const s = createScheduler({
    run: (c) => {
      calls.push(c);
      return calls.length === 1
        ? new Promise<void>((r) => (finish = r))
        : Promise.resolve();
    },
    everyMs: 900_000,
    timers: fakeTimers(),
  });
  const a = s.trigger();
  const b = s.trigger(true);
  const c = s.trigger();
  finish();
  await Promise.all([a, b, c]);
  assert.deepEqual(calls, [false, true]);
});

test("a failing run does not reject trigger or stop later runs", async () => {
  let n = 0;
  const s = createScheduler({
    run: async () => {
      n++;
      throw new Error("boom");
    },
    everyMs: 900_000,
    timers: fakeTimers(),
  });
  await s.trigger();
  await s.trigger();
  assert.equal(n, 2);
});

test("started says whether the schedule is on", () => {
  const s = createScheduler({
    run: async () => {},
    everyMs: 1,
    timers: fakeTimers(),
  });
  assert.equal(s.started(), false);
  s.start();
  assert.equal(s.started(), true);
  s.stop();
  assert.equal(s.started(), false);
});
