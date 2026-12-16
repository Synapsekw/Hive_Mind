// Shared by Settings, the Mac app and the CLI. Paths and fingerprints only, never note text.
export const issueLabels = {
  "too-big": "too large to sync",
  waiting: "waiting for the next run",
  held: "missing locally, cloud copy kept",
  unreadable: "unreadable or changed during the scan",
  collision: "another note has this path. Review the folder again",
  failed: "transfer failed. Retry sync",
};
export type SyncIssue = { path: string; reason: keyof typeof issueLabels };
export type LocalItem = { path: string; sha256: string; home?: string };
export type CloudItem = {
  path: string;
  id: string;
  version: number | null;
  sha256: string | null;
  managed: boolean;
  retained: boolean;
  generated: boolean;
  home: string | null;
};
export type Inventory = {
  workspaceId: string;
  name: string;
  keyId: string | null;
  activeId: string | null;
  items: CloudItem[];
};
export type Approval = {
  id: string;
  version: number;
  path: string;
  sha256: string;
};
export type Review = ReturnType<typeof reviewChanges>;

export async function readInventory(
  page: (after: string | null) => Promise<Inventory | null>,
): Promise<Inventory> {
  const result = await page(null);
  if (!result) throw new Error("preview unavailable");
  let batch = result.items;
  while (batch.length === 501) {
    const after = result.items.at(-1)!.path;
    const next = await page(after);
    if (
      !next ||
      next.workspaceId !== result.workspaceId ||
      next.keyId !== result.keyId ||
      next.activeId !== result.activeId ||
      next.items.at(-1)?.path === after
    )
      throw new Error("preview changed");
    batch = next.items;
    result.items.push(...batch);
  }
  return result;
}

export function reviewChanges(
  local: LocalItem[],
  cloud: CloudItem[],
  excluded: string[],
) {
  const omit = new Set(excluded);
  const kept = (path: string) => {
    if (omit.has(path)) return true;
    for (let i = path.indexOf("/"); i !== -1; i = path.indexOf("/", i + 1))
      if (omit.has(path.slice(0, i))) return true;
    return false;
  };
  const byPath = new Map(cloud.map((c) => [c.path, c]));
  const paths = new Set(local.map((c) => c.path));
  const adopt: Approval[] = [],
    replacements: string[] = [],
    additions: string[] = [],
    moves: string[] = [];
  const missing = cloud.filter(
    (c) =>
      c.managed &&
      !c.retained &&
      !c.generated &&
      !paths.has(c.path) &&
      !kept(c.path),
  );
  const kind = (item: LocalItem | CloudItem) =>
    String(/\.md$/i.test(item.path)) + item.sha256;
  const group = (items: (LocalItem | CloudItem)[]) => {
    const matches = new Map<string, string | null>();
    for (const item of items) {
      const key = kind(item);
      matches.set(key, matches.has(key) ? null : item.path);
    }
    return matches;
  };
  const lost = group(missing),
    fresh = group(local.filter((c) => !byPath.has(c.path)));
  const moved = new Set<string>();
  for (const item of local) {
    const prev = byPath.get(item.path);
    if (!prev) {
      const from = lost.get(kind(item));
      if (from && fresh.get(kind(item))) {
        moves.push(from + " → " + item.path);
        moved.add(from);
      } else additions.push(item.path);
    } else if (!prev.managed && prev.version != null) {
      adopt.push({
        id: prev.id,
        path: item.path,
        version: prev.version,
        sha256: item.sha256,
      });
    } else if (
      prev.retained ||
      item.sha256 !== prev.sha256 ||
      (item.home && item.home !== prev.home)
    ) {
      replacements.push(item.path);
    }
  }
  return {
    additions,
    replacements,
    adopt,
    moves,
    removals: missing.map((x) => x.path).filter((path) => !moved.has(path)),
    excluded,
  };
}
