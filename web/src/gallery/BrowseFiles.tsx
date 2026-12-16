"use client";

// Scopes, the vault's own folders (a tree with counts, see VaultTree) and personal folders are
// available on demand. Dragging a card also reveals the drop targets, without moving the grid or
// stealing focus. Choosing a folder can ask for matches beyond the first page.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DRAG_TYPE } from "./FileCard";
import { Caret, More } from "./icons";
import { usePopover } from "./usePopover";
import type { GalleryFolder, Scope } from "./types";
import type { VaultNode } from "./vault-tree";
import { VaultTree } from "./VaultTree";
import s from "./gallery.module.css";

const SCOPES: { key: Scope; label: string }[] = [
  { key: "all", label: "All files" },
  { key: "mine", label: "Mine" },
  { key: "shared", label: "Shared with me" },
];

type Tree = { folder: GalleryFolder; children: GalleryFolder[] }[];

type BrowseProps = {
  dragging: boolean;
  more?: boolean;
  results?: string;
  counts: Record<Scope, number>;
  scope: Scope;
  folder: string | null;
  tree: Tree;
  folderCounts: Map<string, number>;
  onScope(scope: Scope): void;
  onFolder(id: string): void;
  onCreate(name: string, parentId: string | null): Promise<boolean>;
  onRename(id: string, name: string): Promise<boolean>;
  onDelete(id: string): Promise<boolean>;
  onDropFile(folderId: string, fileId: string): void;
  /** The vault's folders, from the database's counts; empty without vault files. */
  vault: VaultNode[];
  /** The database answered as many folders as it gives: more may exist. */
  vaultCapped: boolean;
  /** The chosen vault folder's path, or null. */
  vaultFolder: string | null;
  onVaultFolder(path: string): void;
};

/** An inline name field: Enter saves, Escape (or leaving it empty) cancels. */
function NameField({
  initial,
  onSave,
  onCancel,
}: {
  initial: string;
  onSave(name: string): void;
  onCancel(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  return (
    <input
      ref={input}
      type="text"
      aria-label="Folder name"
      className={s.nameField}
      defaultValue={initial}
      maxLength={60}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        } else if (e.key === "Enter") {
          e.preventDefault();
          const name = e.currentTarget.value.trim();
          if (name) onSave(name);
          else onCancel();
        }
      }}
      onBlur={onCancel}
    />
  );
}

function FolderMenu({
  folder,
  topLevel,
  onRename,
  onSub,
  onDelete,
}: {
  folder: GalleryFolder;
  topLevel: boolean;
  onRename(): void;
  onSub(): void;
  onDelete(): void;
}) {
  const pop = usePopover();
  const choose = (run: () => void) => () => {
    pop.setOpen(false);
    run();
  };
  return (
    <div ref={pop.wrap} className={s.menuWrap} onKeyDown={pop.onKeyDown}>
      <button
        ref={pop.trigger}
        type="button"
        className={s.rowMore}
        aria-label={`More for ${folder.name}`}
        aria-expanded={pop.open}
        onClick={() => pop.setOpen(!pop.open)}
      >
        <More />
      </button>
      {pop.open && (
        <div
          role="group"
          aria-label={`${folder.name} folder`}
          className={s.menu}
        >
          <button
            type="button"
            className={s.menuItem}
            onClick={choose(onRename)}
          >
            Rename
          </button>
          {topLevel && (
            <button
              type="button"
              className={s.menuItem}
              onClick={choose(onSub)}
            >
              New sub-folder
            </button>
          )}
          <button
            type="button"
            className={s.menuItem}
            onClick={choose(onDelete)}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

function findNode(nodes: VaultNode[], path: string): VaultNode | null {
  for (const n of nodes) {
    if (n.path === path) return n;
    if (path.startsWith(`${n.path}/`)) return findNode(n.children, path);
  }
  return null;
}

export function BrowseFiles(props: BrowseProps) {
  const {
    counts,
    scope,
    folder: current,
    tree,
    folderCounts,
    dragging,
  } = props;
  const pop = usePopover();
  const expanded = pop.open || dragging;
  const folder =
    current &&
    tree
      .flatMap((t) => [t.folder, ...t.children])
      .find((f) => f.id === current);
  const vaultNode = props.vaultFolder
    ? findNode(props.vault, props.vaultFolder)
    : null;
  const label = folder
    ? folder.name
    : vaultNode
      ? vaultNode.name
      : SCOPES.find((x) => x.key === scope)?.label;
  const loaded = folder
    ? (folderCounts.get(folder.id) ?? 0)
    : vaultNode
      ? vaultNode.n
      : counts[scope];

  const count =
    props.results ?? `${loaded}${props.more && !vaultNode ? "+" : ""}`;
  return (
    <div
      ref={pop.wrap}
      className={s.folderPicker}
      onKeyDown={pop.onKeyDown}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
          pop.setOpen(false);
      }}
    >
      <button
        type="button"
        className={s.browse}
        ref={pop.trigger}
        aria-expanded={expanded}
        aria-label={`Browse files: ${label} (${count})`}
        onClick={() => pop.setOpen(!pop.open)}
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
          fill="none"
        >
          <path d="M1.5 4a1 1 0 0 1 1-1h3.7L8 5h5.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z" />
        </svg>
        <span className={s.rowName}>{label}</span>
        <span className={s.count}>{count}</span>
        <Caret />
      </button>
      {expanded && (
        <FileChoices
          {...props}
          collapse={() => {
            pop.setOpen(false);
            pop.trigger.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function FileChoices(props: BrowseProps & { collapse(): void }) {
  const {
    counts,
    scope,
    folder: current,
    tree,
    folderCounts,
    collapse,
    dragging,
  } = props;
  // Which folder is being named, renamed or asked about; one at a time.
  const [creating, setCreating] = useState<{ parent: string | null } | null>(
    null,
  );
  const [renaming, setRenaming] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const newButton = useRef<HTMLButtonElement>(null);

  // Removing an inline edit or confirmation can leave focus on the document.
  // Keep Escape and Tab working inside the picker without overriding a click.
  useEffect(() => {
    if (!dragging && document.activeElement === document.body)
      newButton.current?.focus();
  }, [creating, renaming, asking, dragging]);

  async function create(name: string, parent: string | null) {
    setCreating(null);
    setSaid(
      (await props.onCreate(name, parent))
        ? null
        : "Couldn't create the folder.",
    );
  }
  async function rename(id: string, name: string) {
    setRenaming(null);
    setSaid(
      (await props.onRename(id, name)) ? null : "Couldn't rename the folder.",
    );
  }
  async function remove(id: string) {
    setAsking(null);
    setSaid((await props.onDelete(id)) ? null : "Couldn't delete the folder.");
  }

  const row = (f: GalleryFolder, topLevel: boolean): ReactNode => (
    <li key={f.id} className={s.folderItem}>
      {renaming === f.id ? (
        <NameField
          initial={f.name}
          onSave={(name) =>
            name === f.name ? setRenaming(null) : rename(f.id, name)
          }
          onCancel={() => setRenaming(null)}
        />
      ) : (
        <div className={s.row} data-sub={topLevel ? undefined : ""}>
          <button
            type="button"
            className={s.rowButton}
            autoFocus={!dragging && current === f.id}
            aria-pressed={current === f.id}
            data-over={over === f.id || undefined}
            onClick={() => {
              props.onFolder(f.id);
              collapse();
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              setOver(f.id);
            }}
            onDragLeave={() => setOver((o) => (o === f.id ? null : o))}
            onDrop={(e) => {
              setOver(null);
              const id = e.dataTransfer.getData(DRAG_TYPE);
              if (!id) return;
              e.preventDefault();
              props.onDropFile(f.id, id);
            }}
          >
            <span className={s.rowName}>{f.name}</span>{" "}
            <span className={s.count}>{folderCounts.get(f.id) ?? 0}</span>
          </button>
          <FolderMenu
            folder={f}
            topLevel={topLevel}
            onRename={() => setRenaming(f.id)}
            onSub={() => setCreating({ parent: f.id })}
            onDelete={() => setAsking(f.id)}
          />
        </div>
      )}
      {asking === f.id && (
        <div className={s.ask} role="group" aria-label="Delete folder">
          <p>Delete this folder? Files stay in the gallery.</p>
          <div className={s.askButtons}>
            <button
              type="button"
              className={s.confirm}
              onClick={() => remove(f.id)}
            >
              Delete
            </button>
            <button
              type="button"
              className={s.secondary}
              autoFocus
              onClick={() => setAsking(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </li>
  );

  return (
    <nav aria-label="Browse files" className={s.choices}>
      <div role="group" aria-label="Scope" className={s.rows}>
        {SCOPES.map((x) => (
          <button
            key={x.key}
            type="button"
            className={s.rowButton}
            autoFocus={!dragging && current === null && scope === x.key}
            aria-pressed={current === null && scope === x.key}
            onClick={() => {
              props.onScope(x.key);
              collapse();
            }}
          >
            <span className={s.rowName}>{x.label}</span>{" "}
            <span className={s.count}>
              {counts[x.key]}
              {props.more ? "+" : ""}
            </span>
          </button>
        ))}
      </div>
      <VaultTree
        nodes={props.vault}
        current={props.vaultFolder}
        capped={props.vaultCapped}
        onFolder={(path) => {
          props.onVaultFolder(path);
          collapse();
        }}
      />
      <div role="group" aria-labelledby="gallery-folders" className={s.folders}>
        <h2 id="gallery-folders" className={s.folderHeading}>
          My folders
        </h2>
        <ul role="list" className={s.folderList}>
          {tree.map(({ folder, children }) => (
            <li key={folder.id} className={s.folderGroup}>
              <ul role="list" className={s.folderList}>
                {row(folder, true)}
                {children.map((c) => row(c, false))}
                {creating?.parent === folder.id && (
                  <li className={s.folderItem} data-sub="">
                    <NameField
                      initial=""
                      onSave={(name) => create(name, folder.id)}
                      onCancel={() => setCreating(null)}
                    />
                  </li>
                )}
              </ul>
            </li>
          ))}
          {creating?.parent === null && (
            <li className={s.folderItem}>
              <NameField
                initial=""
                onSave={(name) => create(name, null)}
                onCancel={() => setCreating(null)}
              />
            </li>
          )}
        </ul>
        <button
          ref={newButton}
          type="button"
          className={s.newFolder}
          onClick={() => setCreating({ parent: null })}
        >
          + New folder
        </button>
        {said && (
          <p role="alert" className={s.refused}>
            {said}
          </p>
        )}
      </div>
    </nav>
  );
}
