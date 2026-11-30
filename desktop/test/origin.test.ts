import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedSender, checkSiteOrigin, sameOrigin } from "../src/origin.ts";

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
