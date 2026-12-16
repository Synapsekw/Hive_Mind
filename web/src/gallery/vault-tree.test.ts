import { describe, expect, it } from "vitest";
import {
  ancestors,
  OPEN_ON_LOAD,
  VAULT_FOLDERS_MAX,
  vaultTree,
} from "./vault-tree";

const rows = [
  { folder: "admin", n: 1 },
  { folder: "outputs", n: 6 },
  { folder: "outputs/decks", n: 2 },
  { folder: "outputs/decks/Aldar", n: 2 },
  { folder: "outputs/proposals", n: 2 },
  { folder: "sources", n: 2 },
  { folder: "sources/zain", n: 1 },
  { folder: "sources/e&", n: 1 },
  { folder: "Zeta", n: 4 },
];

describe("vaultTree", () => {
  it("nests folders by path with their counts: outputs, sources, then the rest by name", () => {
    const tree = vaultTree(rows);
    expect(tree.map((t) => [t.name, t.n])).toEqual([
      ["outputs", 6],
      ["sources", 2],
      ["admin", 1],
      ["Zeta", 4],
    ]);
    expect(tree[0]!.children.map((c) => c.path)).toEqual([
      "outputs/decks",
      "outputs/proposals",
    ]);
    expect(tree[0]!.children[0]!.children).toEqual([
      { path: "outputs/decks/Aldar", name: "Aldar", n: 2, children: [] },
    ]);
    expect(tree[1]!.children.map((c) => c.name)).toEqual(["e&", "zain"]);
  });

  it("leaves out a folder whose parent is missing or whose path is not clean", () => {
    expect(
      vaultTree([
        { folder: "a/b", n: 1 },
        { folder: "../x", n: 1 },
        { folder: "", n: 9 },
      ]),
    ).toEqual([]);
  });

  it("opens outputs on load and every folder above a chosen one", () => {
    expect(OPEN_ON_LOAD).toEqual(["outputs"]);
    expect(ancestors("outputs/decks/Aldar")).toEqual([
      "outputs",
      "outputs/decks",
    ]);
    expect(ancestors("admin")).toEqual([]);
  });

  it("knows the database's cap on folders", () => {
    expect(VAULT_FOLDERS_MAX).toBe(1000);
  });
});
