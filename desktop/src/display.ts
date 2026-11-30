import { sep } from "node:path";
/** A folder as the page may show it: under home as "~/…", anything else as it is. */
export function tildePath(abs: string, home: string): string {
  if (abs === home) return "~";
  return abs.startsWith(home + sep) ? `~${abs.slice(home.length)}` : abs;
}
