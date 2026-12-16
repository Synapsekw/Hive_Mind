// The vault's folders as a tree, from the database's counts (gallery_vault_folders): each row is
// a folder path and how many readable files sit at or below it. Pure.
import { cleanVaultFolder } from "./filters";
import type { VaultFolderCount } from "./types";

export type VaultNode = {
  path: string;
  name: string;
  n: number;
  children: VaultNode[];
};

/** Open when the gallery loads: the deliverables. */
export const OPEN_ON_LOAD = ["outputs"];

/** The most folders gallery_vault_folders answers (its `limit`, also the API's default row cap);
 * an answer with as many rows may have left folders out. */
export const VAULT_FOLDERS_MAX = 1000;

const rank = (name: string) =>
  name === "outputs" ? 0 : name === "sources" ? 1 : 2;
const byName = (a: VaultNode, b: VaultNode) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

export function vaultTree(rows: VaultFolderCount[]): VaultNode[] {
  const byPath = new Map<string, VaultNode>();
  const roots: VaultNode[] = [];
  const depth = (p: string) => p.split("/").length;
  const clean = rows
    .filter((r) => cleanVaultFolder(r.folder) === r.folder)
    .sort((a, b) => depth(a.folder) - depth(b.folder));
  for (const r of clean) {
    const cut = r.folder.lastIndexOf("/");
    const node: VaultNode = {
      path: r.folder,
      name: cut === -1 ? r.folder : r.folder.slice(cut + 1),
      n: r.n,
      children: [],
    };
    if (cut === -1) roots.push(node);
    else {
      const parent = byPath.get(r.folder.slice(0, cut));
      if (!parent) continue;
      parent.children.push(node);
    }
    byPath.set(r.folder, node);
  }
  const order = (list: VaultNode[]) => {
    list.sort(byName);
    for (const x of list) order(x.children);
  };
  order(roots);
  return roots.sort((a, b) => rank(a.name) - rank(b.name) || byName(a, b));
}

/** Every folder above `path`, outermost first. */
export function ancestors(path: string): string[] {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}
