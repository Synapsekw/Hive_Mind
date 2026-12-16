// A theme's swatch: the dark page split with the theme's accent. The stylesheet only exposes
// the current theme's colours, so the panel reads every theme's record from themes.json.
import base from "../theme/base.json";
import data from "../theme/themes.json";

const RECORDS = new Map(data.themes.map((t) => [t.id, t]));

export function swatch(theme: string): string {
  const t = RECORDS.get(theme) ?? data.themes[0]!;
  return `linear-gradient(135deg, ${base.page.mid} 0 50%, ${t.accent} 50% 100%)`;
}
