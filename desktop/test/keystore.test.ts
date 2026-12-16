import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keyStore, type Crypt } from "../src/keystore.ts";

const KEY = `hsync_${"a1".repeat(32)}`;
const rot: Crypt = {
  available: () => true,
  encrypt: (s) => Buffer.from(s.split("").reverse().join(""), "utf8"),
  decrypt: (b) => b.toString("utf8").split("").reverse().join(""),
};
const file = () => join(mkdtempSync(join(tmpdir(), "ks-")), "key.bin");

test("a key goes in encrypted and comes back", () => {
  const f = file();
  const ks = keyStore(f, rot);
  assert.equal(ks.read(), null);
  assert.equal(ks.write(KEY), true);
  assert.equal(readFileSync(f, "utf8").includes(KEY), false);
  assert.equal(statSync(f).mode & 0o777, 0o600);
  assert.equal(ks.read(), KEY);
  ks.remove();
  assert.equal(ks.read(), null);
});

test("a malformed key, or no encryption, is refused and nothing is written", () => {
  const f = file();
  assert.equal(keyStore(f, rot).write("hsync_short"), false);
  assert.equal(
    keyStore(f, { ...rot, available: () => false }).write(KEY),
    false,
  );
  assert.equal(keyStore(f, rot).read(), null);
});

test("a file that decrypts to something else reads as no key", () => {
  const f = file();
  const ks = keyStore(f, rot);
  ks.write(KEY);
  assert.equal(keyStore(f, { ...rot, decrypt: () => "junk" }).read(), null);
  assert.equal(
    keyStore(f, {
      ...rot,
      decrypt: () => {
        throw new Error("x");
      },
    }).read(),
    null,
  );
});
