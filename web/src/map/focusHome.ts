// Where focus goes when the part of the map that held it closes (the panels going inert, the side
// panel folding, the selection cleared): the Today button, or, where it is not shown (below
// 700 px it is `display: none`), the map itself, so focus never falls to <body>.
//
// The map is made focusable only for that moment (tabindex -1 until it loses focus again): a
// lasting tabindex would let any press on the map's empty glass take focus from where a menu or
// popover puts it back.

const MAP = 'main[aria-label="Hive map"]';

export function focusHome(): void {
  const today = document.querySelector<HTMLElement>("[data-today]");
  if (today && today.offsetParent !== null) return today.focus();
  const map = document.querySelector<HTMLElement>(MAP);
  if (!map) return;
  if (!map.hasAttribute("tabindex")) {
    map.setAttribute("tabindex", "-1");
    map.addEventListener("blur", () => map.removeAttribute("tabindex"), {
      once: true,
    });
  }
  map.focus({ preventScroll: true });
}
