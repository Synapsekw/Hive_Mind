import { test } from "node:test";
import assert from "node:assert/strict";
import { afterRun, stateOf, statusOf, type SetUp } from "../src/status.ts";
import { IDLE, type DesktopStatus } from "../../web/src/settings/desktop.ts";
import type { Report } from "../../sync/src/run.ts";
import {
  FolderMissing,
  KeyRefused,
  Unreachable,
} from "../../sync/src/store.ts";

const report = (held: number): Report => ({
  counts: {
    added: 0,
    changed: 0,
    moved: 0,
    deleted: 0,
    skipped: 0,
    too_big: 0,
  },
  tooBig: [],
  refusedDeletes: held,
  failed: [],
  deferred: 0,
});

test("each outcome has one state", () => {
  assert.equal(stateOf({ kind: "not-set-up" }, "synced"), "idle");
  assert.equal(stateOf({ kind: "skipped" }, "syncing"), "syncing");
  assert.equal(stateOf({ kind: "ok", report: report(0) }, "syncing"), "synced");
  assert.equal(
    stateOf({ kind: "ok", report: report(47) }, "syncing"),
    "needs-you",
  );
  assert.equal(
    stateOf({ kind: "error", error: new KeyRefused("x") }, "synced"),
    "signed-out",
  );
  assert.equal(
    stateOf({ kind: "error", error: new FolderMissing("x") }, "synced"),
    "folder-missing",
  );
  assert.equal(
    stateOf({ kind: "error", error: new Unreachable("x") }, "synced"),
    "offline",
  );
  assert.equal(
    stateOf({ kind: "error", error: new Error("x") }, "synced"),
    "error",
  );
});

const facts = (refused?: number): SetUp => ({
  folder: "~/Notes",
  workspaceId: "w1",
  last:
    refused === undefined
      ? undefined
      : {
          at: "2026-11-30T10:00:00.000Z",
          ok: true,
          added: 1,
          changed: 0,
          moved: 0,
          deleted: 0,
          tooBig: 0,
          refused,
        },
});

test("a Mac that is not set up answers idle, whatever was in memory", () => {
  const mem: DesktopStatus = {
    state: "synced",
    folder: "~/Old",
    workspaceId: "w0",
    lastAt: "2026-11-29T10:00:00.000Z",
    held: 3,
    progress: { done: 1, total: 2 },
  };
  assert.deepEqual(statusOf(mem, null), IDLE);
});

test("a set-up Mac answers its facts over the in-memory state", () => {
  const mem: DesktopStatus = { ...IDLE, state: "syncing", progress: null };
  assert.deepEqual(statusOf(mem, facts(0)), {
    state: "syncing",
    folder: "~/Notes",
    workspaceId: "w1",
    lastAt: "2026-11-30T10:00:00.000Z",
    held: 0,
    keyId: undefined,
    failed: 0,
    tooBig: 0,
    deferred: 0,
    issues: [],
    progress: null,
  });
  assert.equal(statusOf(IDLE, facts(0)).state, "synced");
  assert.equal(statusOf(IDLE, facts(4)).state, "needs-you");
  assert.equal(statusOf(IDLE, facts(4)).held, 4);
  assert.equal(statusOf(IDLE, facts()).state, "syncing");
});

test("a run that finishes after Stop is never shown", () => {
  assert.equal(afterRun({ startedGen: 1, gen: 1, setUp: true }), "show");
  // Stop during the run: forget it, and remove what it wrote after the setup was cleared.
  assert.equal(afterRun({ startedGen: 1, gen: 2, setUp: false }), "clear");
  // Stop and a new setup during the run: its result belongs to the old setup.
  assert.equal(afterRun({ startedGen: 1, gen: 3, setUp: true }), "refresh");
  // Not set up any more without a Stop (the key could not be read): idle, nothing removed.
  assert.equal(afterRun({ startedGen: 1, gen: 1, setUp: false }), "idle");
});

test("partial runs never read as synced, including on relaunch", () => {
  for (const delta of [{ failed: ["a"] }, { tooBig: ["b"] }, { deferred: 1 }])
    assert.equal(
      stateOf({ kind: "ok", report: { ...report(0), ...delta } }, "syncing"),
      "needs-you",
    );
  const f = facts(0)!;
  assert.equal(
    statusOf(IDLE, { ...f, last: { ...f.last!, ok: false } }).state,
    "error",
  );
  assert.equal(
    statusOf(IDLE, { ...f, last: { ...f.last!, deferred: 2 } }).state,
    "needs-you",
  );
});
