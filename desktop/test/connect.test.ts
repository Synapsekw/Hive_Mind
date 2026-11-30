import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configAt } from "../../sync/src/config.ts";
import { KeyRefused, Unreachable } from "../../sync/src/store.ts";
import { connect } from "../src/connect.ts";

const KEY = `hsync_${"c3".repeat(32)}`;
const base = () => {
  const config = configAt(mkdtempSync(join(tmpdir(), "con-")));
  const stored: string[] = [];
  const ws: string[] = [];
  return {
    stored,
    ws,
    config,
    d: {
      folder: "/Users/d/Vault",
      key: KEY,
      workspaceId: "w1",
      url: "https://p.supabase.co",
      anonKey: "pk",
      isDirectory: () => true,
      signIn: async () => {},
      keys: { write: (k: string) => (stored.push(k), true) },
      config,
      saveWorkspace: (id: string) => ws.push(id),
    },
  };
};

test("a checked key and folder are stored, config written", async () => {
  const b = base();
  assert.equal(await connect(b.d), "ok");
  assert.deepEqual(b.stored, [KEY]);
  assert.deepEqual(b.ws, ["w1"]);
  assert.deepEqual(b.config.loadConfig(), {
    url: "https://p.supabase.co",
    anonKey: "pk",
    folder: "/Users/d/Vault",
  });
});

test("nothing is stored unless every check passes", async () => {
  for (const [over, want] of [
    [{ folder: null }, "no-folder"],
    [{ isDirectory: () => false }, "no-folder"],
    [{ key: "hsync_nope" }, "bad-key"],
    [
      {
        signIn: async () => {
          throw new KeyRefused("x");
        },
      },
      "refused",
    ],
    [
      {
        signIn: async () => {
          throw new Unreachable("x");
        },
      },
      "unreachable",
    ],
    [{ keys: { write: () => false } }, "not-stored"],
    [
      {
        keys: {
          write: () => {
            throw new Error("disk full");
          },
        },
      },
      "not-stored",
    ],
  ] as const) {
    const b = base();
    assert.equal(await connect({ ...b.d, ...over } as never), want);
    assert.equal(b.config.loadConfig(), null);
  }
});
