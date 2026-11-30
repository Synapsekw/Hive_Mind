import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allowedSender,
  checkRelease,
  checkSiteOrigin,
  permissionAllowed,
  sameOrigin,
} from "../src/origin.ts";

const SITE = "https://hive-mind-synapse.netlify.app";

test("sameOrigin matches scheme, host and port exactly", () => {
  assert.equal(sameOrigin(`${SITE}/settings?tab=sync`, SITE), true);
  assert.equal(
    sameOrigin("https://hive-mind-synapse.netlify.app.evil.com/", SITE),
    false,
  );
  assert.equal(
    sameOrigin("http://hive-mind-synapse.netlify.app/", SITE),
    false,
  );
  assert.equal(
    sameOrigin("https://x--hive-mind-synapse.netlify.app/", SITE),
    false,
  );
  assert.equal(sameOrigin("not a url", SITE), false);
  assert.equal(sameOrigin("file:///etc/passwd", SITE), false);
});

test("only the main frame on the site may call the bridge", () => {
  assert.equal(
    allowedSender({ url: `${SITE}/settings`, isMain: true }, SITE),
    true,
  );
  assert.equal(
    allowedSender({ url: `${SITE}/settings`, isMain: false }, SITE),
    false,
  );
  assert.equal(
    allowedSender({ url: "https://evil.com/", isMain: true }, SITE),
    false,
  );
  assert.equal(allowedSender(null, SITE), false);
});

test("the site origin must be https, or http on localhost", () => {
  assert.equal(checkSiteOrigin("https://hive-mind-synapse.netlify.app/"), SITE);
  assert.equal(
    checkSiteOrigin("http://localhost:3000"),
    "http://localhost:3000",
  );
  assert.throws(() => checkSiteOrigin("http://example.com"));
  assert.throws(() => checkSiteOrigin(""));
});

test("only the site's main frame may write to the clipboard; nothing else is granted", () => {
  const main = { url: `${SITE}/vault`, isMain: true };
  assert.equal(
    permissionAllowed("clipboard-sanitized-write", main, SITE),
    true,
  );
  assert.equal(
    permissionAllowed(
      "clipboard-sanitized-write",
      { url: "https://evil.com/", isMain: true },
      SITE,
    ),
    false,
  );
  assert.equal(
    permissionAllowed(
      "clipboard-sanitized-write",
      { url: `${SITE}/vault`, isMain: false },
      SITE,
    ),
    false,
  );
  assert.equal(
    permissionAllowed("clipboard-sanitized-write", null, SITE),
    false,
  );
  for (const p of [
    "clipboard-read",
    "media",
    "notifications",
    "geolocation",
    "openExternal",
  ])
    assert.equal(permissionAllowed(p, main, SITE), false);
});

test("checkRelease refuses a local site, http and the placeholder key", () => {
  const ok = {
    site: SITE,
    supabaseUrl: "https://p.supabase.co",
    key: "sb_publishable_x",
  };
  assert.doesNotThrow(() => checkRelease(ok));
  assert.throws(
    () => checkRelease({ ...ok, site: "http://localhost:3000" }),
    /hosted https/,
  );
  assert.throws(
    () => checkRelease({ ...ok, site: "http://example.com" }),
    /hosted https/,
  );
  assert.throws(
    () => checkRelease({ ...ok, site: "https://127.0.0.1" }),
    /hosted https/,
  );
  assert.throws(() => checkRelease({ ...ok, site: "" }), /full https/);
  assert.throws(
    () => checkRelease({ ...ok, key: "sb_publishable_build_only" }),
    /real HIVE_PUBLISHABLE_KEY/,
  );
  assert.throws(
    () => checkRelease({ ...ok, supabaseUrl: "http://x.co" }),
    /https/,
  );
});
