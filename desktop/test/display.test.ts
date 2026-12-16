import { test } from "node:test";
import assert from "node:assert/strict";
import { tildePath } from "../src/display.ts";

test("a path under home is shown with ~", () => {
  assert.equal(
    tildePath("/Users/d/Dev/DRA Vault", "/Users/d"),
    "~/Dev/DRA Vault",
  );
  assert.equal(tildePath("/Users/d", "/Users/d"), "~");
  assert.equal(tildePath("/Users/dx/v", "/Users/d"), "/Users/dx/v");
  assert.equal(tildePath("/Volumes/Drive/v", "/Users/d"), "/Volumes/Drive/v");
});
