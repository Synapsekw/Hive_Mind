import { expect, test, type Page } from "@playwright/test";

const rail = (page: Page) =>
  page.getByRole("complementary", { name: "Navigation" });
const nav = (page: Page) =>
  rail(page).getByRole("navigation", { name: "Main" });

test("the same floating destinations stay under the pointer across the live walkthrough", async ({
  page,
}) => {
  await page.goto("/dev/map?live=1", { waitUntil: "networkidle" });
  const start = (await nav(page).boundingBox())!;
  for (const destination of ["Vault", "Gallery", "Inbox", "Settings", "Map"]) {
    const link = nav(page).getByRole("link", {
      name: new RegExp("^" + destination),
    });
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "page");
    const rect = (await rail(page).boundingBox())!;
    expect(rect.width).toBeLessThan(64);
    expect(rect.height).toBeLessThan(500);
    expect(
      Math.abs(rect.y + rect.height / 2 - page.viewportSize()!.height / 2),
    ).toBeLessThan(2);
    // The fluid workspace padding can land on a fractional device pixel.
    const next = (await nav(page).boundingBox())!;
    expect(next.x).toBeCloseTo(start.x, 0);
    expect(next.y).toBeCloseTo(start.y, 0);
    expect(next.width).toBe(start.width);
    expect(next.height).toBe(start.height);
  }
});

test("expanding navigation survives switching between the map and a document screen", async ({
  page,
}) => {
  await page.goto("/dev/map?live=1", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Unfold navigation" }).click();
  await expect(rail(page)).toHaveCSS("width", "212px");
  for (const destination of ["Vault", "Map"]) {
    const link = nav(page).getByRole("link", {
      name: destination,
      exact: true,
    });
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(page.locator("html")).toHaveAttribute("data-rail", "open");
    await expect(rail(page)).toHaveCSS("width", "212px");
  }
  await page.keyboard.press("[");
  await expect(rail(page)).toHaveCSS("width", "56px");
  await page.reload({ waitUntil: "networkidle" });
  await expect(rail(page)).toHaveCSS("width", "56px");
});

test("a phone can switch hives and reach appearance without a full-width sidebar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 690 });
  await page.goto("/dev/rail", { waitUntil: "networkidle" });
  await expect(rail(page)).toHaveCSS("width", "48px");
  const hive = rail(page).getByRole("button", { name: /^Hive:/ });
  await hive.click();
  await expect(
    rail(page).getByRole("button", { name: "New hive" }),
  ).toBeInViewport({ ratio: 1 });
  await hive.press("Escape");
  await rail(page)
    .getByRole("button", { name: /^Account/ })
    .click();
  await rail(page)
    .getByRole("button", { name: "Appearance", exact: false })
    .click();
  await expect(rail(page).getByRole("radiogroup")).toBeInViewport({ ratio: 1 });
});

test("the short rail stays reachable when scrolling a long page on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 660 });
  await page.goto("/dev/vault", { waitUntil: "networkidle" });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(rail(page)).toBeInViewport({ ratio: 1 });
  await expect(nav(page).getByRole("link", { name: "Gallery" })).toBeInViewport(
    { ratio: 1 },
  );
});

test("on a short landscape screen the account and hive forms remain inside the window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 812, height: 355 });
  await page.goto("/dev/rail", { waitUntil: "networkidle" });
  await expect(rail(page)).toBeInViewport({ ratio: 1 });
  const hive = rail(page).getByRole("button", { name: /^Hive:/ });
  await hive.click();
  await rail(page).getByRole("button", { name: "New hive" }).click();
  const popover = rail(page).getByRole("group", { name: "Hives" });
  await expect(popover).toBeInViewport({ ratio: 1 });
  await popover.getByRole("button", { name: "Cancel" }).click();
  await hive.press("Escape");
  await rail(page)
    .getByRole("button", { name: /^Account/ })
    .click();
  await rail(page)
    .getByRole("button", { name: /^Appearance/ })
    .click();
  await expect(
    rail(page).getByRole("group", { name: "Account" }),
  ).toBeInViewport({ ratio: 1 });
});

for (const motion of ["no-preference", "reduce"] as const) {
  test(
    "the active marker moves between destinations only when motion is allowed (" +
      motion +
      ")",
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion });
      await page.goto("/dev/map?live=1", { waitUntil: "networkidle" });
      const bar = nav(page).locator(":scope > span[aria-hidden]").first();
      const start = (await bar.boundingBox())!.y;
      // Observe the visible indicator through the actual Next navigation.
      await page.evaluate(() => {
        const positions: number[] = [];
        Object.assign(window, { markerPositions: positions });
        const until = performance.now() + 5000;
        const sample = () => {
          const marker = document.querySelector(
            'nav[aria-label="Main"] > span[aria-hidden]',
          );
          if (marker) positions.push(marker.getBoundingClientRect().y);
          if (performance.now() < until) requestAnimationFrame(sample);
        };
        sample();
      });
      const link = nav(page).getByRole("link", { name: "Settings" });
      await link.click();
      await expect(link).toHaveAttribute("aria-current", "page");
      const end = await link.evaluate((row) => {
        const rect = row.getBoundingClientRect();
        return rect.y + (rect.height - 20) / 2;
      });
      await expect
        .poll(async () => Math.abs((await bar.boundingBox())!.y - end))
        .toBeLessThan(1);
      const positions = await page.evaluate(
        () =>
          (window as Window & { markerPositions?: number[] }).markerPositions ??
          [],
      );
      expect(end - start).toBeGreaterThan(120);
      expect(positions.some((y) => y > start + 2 && y < end - 2)).toBe(
        motion === "no-preference",
      );
    },
  );
}
