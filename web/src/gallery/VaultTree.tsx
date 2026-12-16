"use client";

// The vault's own folders in the sidebar, above the person's folders: a tree with a count
// beside each folder. Choosing one is a filter on its vault path (one request when the loaded
// files cannot answer); opening and closing a branch is the tree's own state and asks nothing.
import { useState } from "react";
import { Chevron } from "./icons";
import { VAULT_FOLDERS_CAPPED, VAULT_HEAD } from "./text";
import { ancestors, OPEN_ON_LOAD, type VaultNode } from "./vault-tree";
import s from "./gallery.module.css";

export function VaultTree({
  nodes,
  current,
  capped,
  onFolder,
}: {
  nodes: VaultNode[];
  /** The chosen vault folder's path, or null. */
  current: string | null;
  /** The database answered as many folders as it gives: more may exist. */
  capped: boolean;
  onFolder(path: string): void;
}) {
  const [open, setOpen] = useState<Set<string>>(
    () => new Set([...OPEN_ON_LOAD, ...(current ? ancestors(current) : [])]),
  );
  if (nodes.length === 0) return null;
  const toggle = (path: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const row = (node: VaultNode, depth: number) => {
    const isOpen = open.has(node.path);
    return (
      <li key={node.path} className={s.folderItem}>
        <div
          className={s.vaultRow}
          style={{ paddingInlineStart: `${depth * 12}px` }}
        >
          {node.children.length > 0 ? (
            <button
              type="button"
              className={s.twisty}
              aria-label={`${isOpen ? "Close" : "Open"} ${node.name}`}
              aria-expanded={isOpen}
              onClick={() => toggle(node.path)}
            >
              <Chevron />
            </button>
          ) : (
            <span className={s.twisty} aria-hidden="true" />
          )}
          <button
            type="button"
            className={s.rowButton}
            aria-pressed={current === node.path}
            title={node.path}
            onClick={() => onFolder(node.path)}
          >
            <span className={s.rowName}>{node.name}</span>{" "}
            <span className={s.count}>{node.n}</span>
          </button>
        </div>
        {isOpen && node.children.length > 0 && (
          <ul role="list" className={s.folderList}>
            {node.children.map((c) => row(c, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div role="group" aria-labelledby="gallery-vault" className={s.folders}>
      <h2 id="gallery-vault" className={s.sideHead}>
        {VAULT_HEAD}
      </h2>
      <ul role="list" className={s.folderList}>
        {nodes.map((n) => row(n, 0))}
      </ul>
      {capped && <p className={s.vaultNote}>{VAULT_FOLDERS_CAPPED}</p>}
    </div>
  );
}
