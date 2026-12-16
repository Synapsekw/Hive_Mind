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
    expect(rect.width).toBe(44);
    expect(rect.height).toBeLessThan(350);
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

test("labels float over the page and never become a saved sidebar", async ({
  page,
  context,
}) => {
  // Measure the navigation itself without the document entrance animation.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await context.addCookies([
    { name: "hive-fold", value: "open.open", url: "http://localhost:3100" },
  ]);
  await page.goto("/dev/map?live=1", { waitUntil: "networkidle" });
  const slim = async () => expect(rail(page)).toHaveCSS("width", "44px");
  await slim();
  await expect(page.locator("html")).toHaveAttribute("data-panel", "open");
  const toggle = rail(page).getByRole("button", {
    name: /^(Fold|Unfold) navigation$/,
  });
  for (const destination of ["Vault", "Map"]) {
    await page.mouse.move(2, 2);
    const main = page.getByRole("main").first();
    const before = await main.boundingBox();
    const icon = nav(page).getByRole("link", { name: "Vault" }).locator("svg");
    const iconBox = await icon.boundingBox();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(nav(page).getByText("Vault")).toHaveCSS("opacity", "1");
    expect(await main.boundingBox()).toEqual(before);
    expect(await icon.boundingBox()).toEqual(iconBox);
    await page.keyboard.press("Escape");
    await slim();
    await page.keyboard.press("[");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const link = nav(page).getByRole("link", {
      name: destination,
      exact: true,
    });
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "page");
    await slim();
  }
  await toggle.click();
  await page.mouse.click(2, 2);
  await slim();
  await toggle.click();
  await page.reload({ waitUntil: "networkidle" });
  await slim();
  await expect(page.locator("html")).toHaveAttribute("data-panel", "open");
});

test("hives and live agents have their own popovers beside the slim rail", async ({
  page,
}) => {
  for (const [route, name, label] of [
    ["rail", /^Hive:/, "Hives"],
    ["map", /^Agents,/, "Agents"],
  ] as const) {
    await page.goto("/dev/" + route, { waitUntil: "networkidle" });
    const trigger = rail(page).getByRole("button", { name });
    const menu = rail(page).getByRole("group", { name: label, exact: true });
    const box = (await rail(page).boundingBox())!;
    await trigger.click();
    await expect(menu).toBeInViewport({ ratio: 1 });
    expect((await menu.boundingBox())!.x).toBeGreaterThan(box.x + box.width);
    expect(await rail(page).boundingBox()).toEqual(box);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.mouse.click(2, 2);
    await expect(menu).toBeHidden();
  }
});

test("a phone can switch hives and reach appearance without a full-width sidebar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 690 });
  await page.goto("/dev/rail", { waitUntil: "networkidle" });
  await expect(rail(page)).toHaveCSS("width", "44px");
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
