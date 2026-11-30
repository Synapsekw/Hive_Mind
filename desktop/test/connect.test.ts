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

test("a stored setup's folder is never reused: no fresh pick answers no-folder", async () => {
  const b = base();
  b.config.saveConfig({ url: "u", anonKey: "a", folder: "/Users/d/Old" });
  assert.equal(await connect({ ...b.d, folder: null }), "no-folder");
  assert.deepEqual(b.stored, []);
  assert.equal(b.config.loadConfig()?.folder, "/Users/d/Old");
});

test("a sign-in that cannot reach the hive is tried once more", async () => {
  const b = base();
  let calls = 0;
  const flaky = async () => {
    calls++;
    if (calls === 1) throw new Unreachable("x");
  };
  assert.equal(await connect({ ...b.d, signIn: flaky }), "ok");
  assert.equal(calls, 2);

  const c = base();
  let tries = 0;
  const down = async () => {
    tries++;
    throw new Unreachable("x");
  };
  assert.equal(await connect({ ...c.d, signIn: down }), "unreachable");
  assert.equal(tries, 2);
  assert.equal(c.config.loadConfig(), null);
});

test("a refused key is not tried again", async () => {
  const b = base();
  let calls = 0;
  const refuse = async () => {
    calls++;
    throw new KeyRefused("x");
  };
  assert.equal(await connect({ ...b.d, signIn: refuse }), "refused");
  assert.equal(calls, 1);
});
