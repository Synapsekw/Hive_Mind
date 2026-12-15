// Where a map item sits on screen, for the specs that point at the canvas.
//
// The camera fits the 1000 x 760 box into the part of the stage nothing covers. In the
// fit-the-screen layout (windows of at least 1100 x 560 the root sets `--bleed: 1`) the canvas
// runs under the rail, the strip and the bar, the side panel and (zoomed in) the panels, and the
// free area is what the elements marked `data-inset="left|top|right|bottom"` leave: this measures
// them exactly as the app does (`insetsOf` in src/map/useInsets.ts: farthest reach into the root,
// plus 8 px, rounded). Elsewhere the inset is zero and the box is centred in the canvas.
//
// The page shows only the zoom (`data-k`), not the translation, so these points are right only
// with the camera at Fit: `data-k` "1.00" and nothing panned since the last Fit or arrival.
import { expect, type Locator, type Page } from "@playwright/test";

/** Waits until the canvas is at rest and the hidden list carries the canvas's view. */
export async function settled(page: Page) {
  const canvas = page.locator("[data-map-canvas]");
  await expect(canvas).not.toHaveAttribute("data-animating", {
    timeout: 10_000,
  });
  const view = await canvas.getAttribute("data-view");
  await expect(
    page.locator(`ul[aria-label="Items on the map"][data-view="${view}"]`),
  ).toBeAttached({ timeout: 5000 });
}

/**
 * The part of the canvas nothing covers, in page px: where the camera fits the map. The whole
 * canvas outside the fit-the-screen layout.
 */
export async function freeArea(page: Page) {
  return page.evaluate(() => {
    const c = document.querySelector("[data-map-canvas]")!;
    const stage = c.getBoundingClientRect();
    const root = c.closest("main")!.parentElement!;
    const bleed =
      getComputedStyle(root).getPropertyValue("--bleed").trim() === "1";
    const r = root.getBoundingClientRect();
    const edge = (side: string) => {
      if (!bleed) return 0;
      let v = 0;
      root.querySelectorAll(`[data-inset="${side}"]`).forEach((n) => {
        const b = n.getBoundingClientRect();
        if (b.width === 0 || b.height === 0) return;
        const reach =
          side === "left"
            ? b.right - r.left
            : side === "right"
              ? r.right - b.left
              : side === "top"
                ? b.bottom - r.top
                : r.bottom - b.top;
        if (reach > v) v = reach;
      });
      return v > 0 ? Math.round(v + 8) : 0;
    };
    const top = edge("top");
    const right = edge("right");
    const bottom = edge("bottom");
    const left = edge("left");
    return {
      x: stage.x + left,
      y: stage.y + top,
      width: Math.max(1, stage.width - left - right),
      height: Math.max(1, stage.height - top - bottom),
    };
  });
}

/** The screen point of box point (x, y), with the camera at Fit. */
export async function mapPoint(page: Page, x: number, y: number) {
  await settled(page);
  await expect(page.locator("[data-map-canvas]")).toHaveAttribute(
    "data-k",
    "1.00",
  );
  const f = await freeArea(page);
  // At Fit the 1000 x 760 box is as large as the free area allows, centred in it.
  const s = Math.min(f.width / 1000, f.height / 760);
  return {
    x: f.x + f.width / 2 + (x - 500) * s,
    y: f.y + f.height / 2 + (y - 380) * s,
  };
}

/** A dot's screen point, from its hidden button's `data-x`/`data-y`, with the camera at Fit. */
export async function dotPoint(page: Page, dot: Locator) {
  await settled(page);
  const x = Number(await dot.getAttribute("data-x"));
  const y = Number(await dot.getAttribute("data-y"));
  return mapPoint(page, x, y);
}
