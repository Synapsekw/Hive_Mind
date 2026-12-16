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

  return {
    stored,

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
      sourceId: "drive:folder",
      keyId: "new",
      activate: async () => {},
    },
  };
};

test("a checked key and folder are stored, config written", async () => {
  const b = base();
  assert.equal(await connect(b.d), "ok");
  assert.deepEqual(b.stored, [KEY]);

  assert.deepEqual(b.config.loadConfig(), {
    url: "https://p.supabase.co",
    anonKey: "pk",
    folder: "/Users/d/Vault",
    workspaceId: "w1",
    keyId: "new",
    sourceId: "drive:folder",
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

test("activation waits for local storage and the exact workspace, then saves the key ID", async () => {
  const b = base();
  let activated = 0;
  const d = {
    ...b.d,
    sourceId: "drive:folder",
    keyId: "new",
    activate: async () => {
      assert.equal(b.config.loadConfig()?.keyId, "new");
      assert.deepEqual(b.stored, [KEY]);
      activated++;
    },
  };
  assert.equal(
    await connect({ ...d, keys: { write: () => false } }),
    "not-stored",
  );
  assert.equal(activated, 0);
  assert.equal(await connect(d), "ok");
  assert.equal(activated, 1);
  assert.equal(b.config.loadConfig()?.sourceId, "drive:folder");
});

test("a superseded draft restores the previous local pointer and warning state", async () => {
  const b = base();
  const old = {
    url: "https://old",
    anonKey: "pk",
    folder: "/old",
    keyId: "old",
  };
  b.config.saveConfig(old);
  b.config.saveState({ failuresInRow: 2, notified: [] });
  assert.equal(
    await connect({
      ...b.d,
      activate: async () => {
        throw new KeyRefused();
      },
    }),
    "refused",
  );
  assert.deepEqual(b.config.loadConfig(), old);
  assert.equal(b.config.loadState().failuresInRow, 2);
});
