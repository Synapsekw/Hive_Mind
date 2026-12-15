import data from "./themes.json";

/** The look is the theme alone; every theme is dark. */
export type Look = { theme: string };

export const THEMES: readonly { id: string; label: string }[] = data.themes.map(
  (t) => ({ id: t.id, label: t.label }),
);
export const DEFAULT_LOOK: Look = { theme: data.default as string };
export const LOOK_COOKIE = "hive-look";

const THEME_IDS: readonly string[] = THEMES.map((t) => t.id);

/**
 * Reads the theme id. A value from before the eight themes (`<theme>.<mode>.<reach>.<dots>`)
 * is read by its first part; anything that is not one of the seven themes, Paper included, falls
 * back to the default.
 */
export function parseLook(value: string | undefined): Look {
  // A real value is a few characters; anything long is junk.
  const first =
    typeof value === "string" && value.length <= 100
      ? value.split(".")[0]
      : undefined;
  return {
    theme:
      first !== undefined && THEME_IDS.includes(first)
        ? first
        : DEFAULT_LOOK.theme,
  };
}

export function formatLook(look: Look): string {
  return look.theme;
}
