/** A length of time as "12s", "5m", "3h" or "2d"; under five seconds, "now". */
export function ago(ms: number): string {
  if (!(ms >= 5_000)) return "now";
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86_400)}d`;
}
