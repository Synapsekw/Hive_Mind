// A timestamp labels the last request. Only the activity feed indicates presence.
export function agentShort(lastUsedAt: string | null, now: number): string {
  if (lastUsedAt === null) return "never";
  const t = Date.parse(lastUsedAt);
  if (!Number.isFinite(t)) return "never";
  const ms = Math.max(0, now - t);
  if (ms < 60_000) return "now";
  if (ms < 3_600_000) return Math.floor(ms / 60_000) + "m";
  if (ms < 86_400_000) return `${Math.max(1, Math.floor(ms / 3_600_000))}h`;
  return `${Math.floor(ms / 86_400_000)}d`;
}
