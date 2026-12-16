// Parse HTML and Office XML as token streams. No DOM, external entities or subresource loads.
import { Parser, type Handler } from "htmlparser2";

export function parseMarkup(
  source: string,
  handler: Partial<Handler>,
  xmlMode = true,
) {
  let depth = 0;
  new Parser(
    {
      ...handler,
      onopentag(name, attrs, implied) {
        if (++depth > 128) throw new Error("Nesting limit");
        handler.onopentag?.(name, attrs, implied);
      },
      onclosetag(name, implied) {
        handler.onclosetag?.(name, implied);
        depth--;
      },
    },
    { xmlMode },
  ).end(source);
}

const IGNORE = new Set([
  "script",
  "style",
  "template",
  "iframe",
  "noscript",
  "svg",
  "object",
]);
const LINE_BREAK =
  /^(title|h[1-6]|p|div|section|li|br|tr|article|header|footer)$/;
export function htmlText(source: string) {
  let hidden = 0;
  let text = "";
  parseMarkup(
    source,
    {
      onopentag(name) {
        if (IGNORE.has(name)) hidden++;
      },
      onclosetag(name) {
        if (IGNORE.has(name)) hidden--;
        if (!hidden && LINE_BREAK.test(name)) text += "\n";
        if (!hidden && name === "td") text += "\t";
      },
      ontext(value) {
        if (!hidden) text += value.replace(/\s+/g, " ");
      },
    },
    false,
  );
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}
