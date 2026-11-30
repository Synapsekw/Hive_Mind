import { test } from "node:test";
import assert from "node:assert/strict";
import { stateOf } from "../src/status.ts";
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
