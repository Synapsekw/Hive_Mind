// The zoomed-in console at 5,000 items, rasterised on the GPU at retina density. Backdrop blur
// is a GPU cost that headless software drawing hides, so this runs with the GPU on, as
// hub-map-perf.spec.ts does. The name ends in map-perf.spec.ts: it runs in the perf project.
import { expect, test } from "@playwright/test";
import { framesFor, framesOf, openBig } from "./frames";

test.use({
  deviceScaleFactor: 2,
  launchOptions: {
    args: [
      "--enable-gpu",
      "--ignore-gpu-blocklist",
      ...(process.platform === "darwin" ? ["--use-angle=metal"] : []),
    ],
  },
});

const today = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: /^Today, / });
const panels = (page: import("@playwright/test").Page) =>
  page.getByRole("region", { name: "Activity" });

test("zooming in and out of the console at 5,000 items stays smooth under glass", async ({
  page,
}) => {
  await openBig(page);
  // Every frame for 3 s from the press: the camera glides in, the panels rise and the rail
  // folds, then one glide to the new insets; then the canvas must be at rest.
  const inn = await framesFor(page, () => today(page).click(), 3000);
  await expect(panels(page)).toBeVisible();
  expect(inn.f.length).toBeGreaterThan(10);
  expect(inn.p95).toBeLessThan(34);
  expect(inn.longest).toBeLessThan(250);
  const out = await framesOf(page, () =>
    page.getByRole("button", { name: "Fit" }).click(),
  );
  await expect(panels(page)).toBeHidden();
  expect(out.p95).toBeLessThan(34);
});

test("panning the zoomed-in ring under the panels stays smooth", async ({
  page,
}) => {
  await openBig(page);
  await today(page).click();
  await expect(panels(page)).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("[data-map-canvas]")).not.toHaveAttribute(
    "data-animating",
    { timeout: 10_000 },
  );
  // The arrow keys pan the map from anywhere but a field; take focus off the Today button.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  const pan = await framesOf(page, async () => {
    for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowRight");
  });
  expect(pan.p95).toBeLessThan(34);
});

test("the full map zooms both ways with 5,000 items", async ({ page }) => {
  await page.goto("/dev/map?items=5000", { waitUntil: "networkidle" });
  const canvas = page.locator("[data-map-canvas]");
  await expect(canvas).toHaveAttribute("data-ambient", "");
  const enter = page.getByRole("button", { name: "Zoom in", exact: true });
  const fit = page.getByRole("button", { name: "Fit", exact: true });
  for (const button of [enter, fit]) {
    const frames = await framesOf(page, () => button.click());
    expect(frames.f.length).toBeGreaterThan(10);
    expect(frames.p95).toBeLessThan(34);
    expect(frames.longest).toBeLessThan(150);
  }
  await expect(canvas).toHaveAttribute("data-ambient", "");
});
