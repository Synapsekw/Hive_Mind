// The 14 days of agent writes, for the Agent writes panel.
import type { Activity } from "./types";

export function daySeries(act: Activity, days = 14): number[] {
  const out = new Array<number>(days).fill(0);
  for (const d of act.days)
    if (d.day >= 0 && d.day < days) out[d.day]! += d.count;
  return out;
}
