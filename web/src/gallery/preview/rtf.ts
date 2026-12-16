// Read common RTF as a stream of control words and text. No font, field, object or
// picture data is rendered. Bail out on unsupported encodings or raw binary groups.
const hidden = new Set([
  "fonttbl",
  "colortbl",
  "stylesheet",
  "info",
  "pict",
  "object",
  "fldinst",
  "datastore",
  "listtable",
  "listoverridetable",
  "xmlnstbl",
  "themedata",
  "filetbl",
  "header",
  "footer",
  "generator",
  "nonshppict",
  "shppict",
]);
const symbols = new Map([
  ["par", "\n"],
  ["line", "\n"],
  ["tab", "\t"],
  ["cell", "\t"],
  ["row", "\n"],
  ["emdash", "—"],
  ["endash", "–"],
  ["bullet", "•"],
  ["lquote", "‘"],
  ["rquote", "’"],
  ["ldblquote", "“"],
  ["rdblquote", "”"],
]);

export function rtfText(source: string): string {
  if (!/^\{\\rtf1\b/.test(source)) return "";
  const decoder = new TextDecoder("windows-1252");
  const stack: { skip: boolean; uc: number }[] = [];
  let state = { skip: false, uc: 1 };
  let omit = 0;
  let text = "";
  const control = /\\(?:([a-zA-Z]+)(-?\d+)? ?|'([\da-fA-F]{2})|(.))/y;
  for (let i = 0; i < source.length;) {
    const c = source[i++]!;
    if (c === "{") {
      if (stack.length >= 128) return "";
      stack.push(state);
      state = { ...state };
      continue;
    }
    if (c === "}") {
      state = stack.pop()!;
      if (!stack.length) break;
      continue;
    }
    if (c === "\n" || c === "\r") continue;
    let value = c;
    if (c === "\\") {
      control.lastIndex = i - 1;
      const m = control.exec(source);
      if (!m) continue;
      i = control.lastIndex;
      const [, word, arg, hex, ch] = m;
      if (word === "bin" || (word === "ansicpg" && arg !== "1252")) return "";
      if (ch === "*" || (word && hidden.has(word))) state.skip = true;
      if (state.skip) continue;
      if (word === "uc") state.uc = Math.max(0, Math.min(16, Number(arg) || 0));
      if (word === "u" && arg) {
        text += String.fromCharCode(Number(arg));
        omit = state.uc;
        continue;
      }
      value = hex
        ? decoder.decode(Uint8Array.of(parseInt(hex, 16)))
        : word
          ? (symbols.get(word) ?? "")
          : ch === "~"
            ? " "
            : ch && "\\{}".includes(ch)
              ? ch
              : "";
    }
    if (!state.skip && value) {
      if (omit) omit--;
      else text += value;
    }
  }
  return text;
}
