export type ReviewFile = { name: string; size: number | null };
export type Revision = {
  title: string;
  body: string;
  version: number;
  frontmatter: string;
};
export type Review = {
  id: string;
  hive: string;
  path: string;
  token: string;
  source: string;
  visibility: "group" | "private" | "members";
  previous: Revision | null;
  proposed: Revision;
  readers: { name: string }[];
  files: ReviewFile[];
};
export type GetReview = (id: string) => Promise<Review | null>;

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string";
export const validToken = (v: unknown): v is string =>
  str(v) && /^[0-9a-f]{64}$/.test(v);

export function reviewFiles(raw: unknown): ReviewFile[] | null {
  if (!Array.isArray(raw)) return null;
  const result: ReviewFile[] = [];
  for (const f of raw) {
    if (
      !record(f) ||
      !str(f.name) ||
      !(
        f.size === null ||
        (typeof f.size === "number" &&
          Number.isSafeInteger(f.size) &&
          f.size >= 0)
      )
    )
      return null;
    result.push({ name: f.name, size: f.size });
  }
  return result;
}

export function revision(raw: unknown): Revision | null {
  if (!record(raw)) return null;
  const { version, title, body, frontmatter } = raw;
  if (
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !str(title) ||
    !str(body) ||
    !str(frontmatter)
  )
    return null;
  return { version, title, body, frontmatter };
}

// Fail closed on incomplete data. File fingerprints, storage paths, internal
// ids and other fields the database might return never go to the browser.
export function parseReview(
  raw: unknown,
  id: string,
  hive: string,
): Review | null {
  if (!record(raw) || raw.id !== id || raw.hive !== hive) return null;
  const { path, token, source, visibility } = raw;
  if (
    !str(path) ||
    !validToken(token) ||
    !str(source) ||
    !Array.isArray(raw.readers) ||
    (visibility !== "group" &&
      visibility !== "private" &&
      visibility !== "members")
  )
    return null;
  const files = reviewFiles(raw.files);
  const proposed = revision(raw.proposed);
  const previous = revision(raw.previous);
  if (
    !files ||
    !proposed ||
    (!previous && raw.previous !== null) ||
    (previous && previous.version >= proposed.version)
  )
    return null;
  const readers: { name: string }[] = [];
  for (const r of raw.readers) {
    if (!record(r) || !str(r.name)) return null;
    readers.push({ name: r.name });
  }
  return {
    id,
    hive,
    path,
    token,
    source,
    visibility,
    previous,
    proposed,
    readers,
    files,
  };
}

type Line = { kind: "same" | "remove" | "add"; line: string };
// Trim unchanged context first. Use a longest common subsequence only on
// small gaps. Even a whole-file replacement stays bounded in memory.
export function changedLines(old: string | null, next: string): Line[] {
  const a = old === null ? [] : old.split("\n"),
    b = next.split("\n");
  const result: Line[] = [];
  let lo = 0,
    x = a.length,
    y = b.length;
  while (lo < x && lo < y && a[lo] === b[lo])
    result.push({ kind: "same", line: a[lo++]! });
  while (x > lo && y > lo && a[x - 1] === b[y - 1]) {
    x--;
    y--;
  }
  const width = y - lo + 1;
  const cells = (x - lo + 1) * width;
  const dp = cells <= 200000 ? new Uint32Array(cells) : null;
  const at = (i: number, j: number) => (i - lo) * width + j - lo;
  if (dp)
    for (let i = x - 1; i >= lo; i--)
      for (let j = y - 1; j >= lo; j--)
        dp[at(i, j)] =
          a[i] === b[j]
            ? 1 + dp[at(i + 1, j + 1)]!
            : Math.max(dp[at(i + 1, j)]!, dp[at(i, j + 1)]!);
  let i = lo,
    j = lo;
  while (i < x || j < y) {
    if (i < x && j < y && a[i] === b[j]) {
      result.push({ kind: "same", line: a[i++]! });
      j++;
    } else if (
      i < x &&
      (j === y || !dp || dp[at(i + 1, j)]! >= dp[at(i, j + 1)]!)
    )
      result.push({ kind: "remove", line: a[i++]! });
    else result.push({ kind: "add", line: b[j++]! });
  }
  while (j < b.length) result.push({ kind: "same", line: b[j++]! });
  return result;
}
