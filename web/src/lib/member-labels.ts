export type Roster = { id: string; display_name: string }[];

/** Distinguish matching display names with the shortest unique member-id suffix, never an email. */
export function memberLabels(members: Roster, alwaysIdentify = false) {
  const labels = new Map<string, string>();
  const groups = new Map<string, string[]>();
  for (const m of members) {
    const key = m.display_name.trim().normalize().toLowerCase();
    const group = groups.get(key) ?? [];
    group.push(m.id);
    groups.set(key, group);
    labels.set(m.id, m.display_name);
  }
  for (const ids of groups.values()) {
    if (!alwaysIdentify && ids.length < 2) continue;
    let width = 6;
    while (
      new Set(ids.map((id) => id.slice(-width))).size < ids.length &&
      width < 36
    )
      width++;
    for (const id of ids)
      labels.set(id, labels.get(id) + " · " + id.slice(-width));
  }
  return labels;
}
