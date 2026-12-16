import { it, expect } from "vitest";
import { reviewChanges, readInventory } from "./syncReview";

const existing = {
  path: "one.md",
  sha256: "a",
  id: "id",
  version: 2,
  managed: true,
  retained: false,
  generated: false,
  home: null,
};
const local = [
  { path: "one.md", sha256: "b" },
  { path: "two.md", sha256: "d" },
  { path: "new.md", sha256: "a" },
];
it("distinguishes new paths, replacements, unrelated notes and retained copies", () => {
  const r = reviewChanges(
    local,
    [
      existing,
      { ...existing, path: "two.md", managed: false, id: "two" },
      { ...existing, path: "three.md", sha256: "z" },
      { ...existing, path: "four.md", retained: true },
    ],
    [],
  );
  expect(r.additions).toEqual(["new.md"]);
  expect(r.replacements).toEqual(["one.md"]);
  expect(r.adopt).toEqual([
    { id: "two", version: 2, path: "two.md", sha256: "d" },
  ]);
  expect(r.removals).toEqual(["three.md"]);
});
it("previews moves separately and does not mark unreadable folders as removals", () => {
  const r = reviewChanges(
    [{ path: "moved.md", sha256: "a" }],
    [existing, { ...existing, path: "off/b.md", sha256: "c" }],
    ["off"],
  );
  expect(r.moves).toEqual(["one.md → moved.md"]);
  expect(r.removals).toEqual([]);
  expect(r.additions).toEqual([]);
});
it("rejects a workspace or connection change between inventory pages", async () => {
  const rows = Array.from({ length: 501 }, (_, i) => ({
    ...existing,
    path: String(i),
  }));
  await expect(
    readInventory(async (after) => ({
      workspaceId: "w",
      keyId: null,
      name: "Main",
      activeId: after ? "other" : "active",
      items: after ? [] : rows,
    })),
  ).rejects.toThrow();
});
