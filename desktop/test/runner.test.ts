import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configAt } from "../../sync/src/config.ts";
import type { Report } from "../../sync/src/run.ts";
import { Unreachable } from "../../sync/src/store.ts";
import { stoppable, syncOnce, type RunnerDeps } from "../src/runner.ts";

const KEY = `hsync_${"b2".repeat(32)}`;
const okReport: Report = {
  counts: {
    added: 1,
    changed: 0,
    moved: 0,
    deleted: 0,
    skipped: 0,
    too_big: 0,
  },
  tooBig: [],
  refusedDeletes: 0,
  failed: [],
  deferred: 0,
};
const deps = (
  over: Partial<RunnerDeps> = {},
): RunnerDeps & { lines: string[] } => {
  const config = configAt(mkdtempSync(join(tmpdir(), "run-")));
  config.saveConfig({
    url: "https://p.supabase.co",
    anonKey: "pk",
    folder: "/v",
  });
  const lines: string[] = [];
  return {
    config,
    keys: { read: () => KEY },
    run: async () => okReport,
    log: (l) => lines.push(l),
    lines,
    ...over,
  };
};

test("not set up without a key or a config", async () => {
  assert.deepEqual(
    await syncOnce(deps({ keys: { read: () => null } }), false, () => {}),
    { kind: "not-set-up" },
  );
});

test("a run passes confirm and progress through and answers its report", async () => {
  let seen: { confirmDeletes: boolean } | null = null;
  const d = deps({
    run: async (o) => {
      seen = o;
      o.progress(1, 1);
      return okReport;
    },
  });
  const ticks: number[] = [];
  const out = await syncOnce(d, true, (done) => ticks.push(done));
  assert.equal(out.kind, "ok");
  assert.equal(seen!.confirmDeletes, true);
  assert.deepEqual(ticks, [1]);
  assert.equal(d.config.loadState().last?.ok, true);
});

test("an error is answered, logged without a path, and counted", async () => {
  const d = deps({
    run: async () => {
      throw new Unreachable("sync-session could not be reached");
    },
  });
  const out = await syncOnce(d, false, () => {});
  assert.equal(out.kind, "error");
  assert.ok(out.kind === "error" && out.error instanceof Unreachable);
  assert.equal(d.config.loadState().failuresInRow, 1);
  assert.ok(d.lines.every((l) => !l.includes("/v")));
});

test("a second run while one holds the lock is skipped", async () => {
  const d = deps();
  let release!: () => void;
  const first = syncOnce(
    {
      ...d,
      run: () => new Promise((r) => (release = () => r(okReport))),
    },
    false,
    () => {},
  );
  assert.deepEqual(await syncOnce(d, false, () => {}), { kind: "skipped" });
  release();
  assert.equal((await first).kind, "ok");
});

test("after Stop, no request leaves: the run's fetch refuses", async () => {
  let stopped = false;
  const sent: string[] = [];
  const f = stoppable(() => stopped, (async (u: string | URL | Request) => {
    sent.push(String(u));
    return new Response("{}");
  }) as typeof fetch);
  await f("https://p.supabase.co/a");
  stopped = true;
  await assert.rejects(() => f("https://p.supabase.co/b"));
  assert.deepEqual(sent, ["https://p.supabase.co/a"]);
});
