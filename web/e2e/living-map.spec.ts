import { test, expect } from "@playwright/test";
test("the wheel holds zoom across note and folder steps", async ({ page }) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  await expect(page.getByRole("group", { name: "Idle motion" })).toHaveCount(0);
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  const reader = page.getByRole("region", { name: "Browse ring" });
  await expect(reader).toBeVisible();
  const heading = reader.getByRole("heading");
  const initial = await heading.textContent();
  await reader.hover();
  await page.mouse.wheel(0, 100);
  await expect(heading).not.toHaveText(initial!);
  await reader.getByRole("button", { name: "By folder" }).click();
  const before = await reader.locator("[data-wheel-group]").textContent();
  await reader.hover();
  await page.mouse.wheel(0, 120);
  await expect(reader.locator("[data-wheel-group]")).not.toHaveText(before!);
  await expect(page.locator("[data-zoomed]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Orbit" })).toHaveCount(0);
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await expect(reader).toBeHidden();
});
test("history uses real dates and returns to a note", async ({ page }) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  const requests: string[] = [];
  page.on("request", (r) => {
    if (["xhr", "fetch"].includes(r.resourceType())) requests.push(r.url());
  });
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  await page.getByRole("button", { name: "28 days", exact: true }).click();
  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(
    page.getByRole("heading", { name: "Writes over time" }),
  ).toBeVisible();
  const row = page.locator('button[title$=" in Rings"]').first();
  await row.click();
  await expect(page.getByRole("region", { name: "Browse ring" })).toBeVisible();
  expect(requests).toEqual([]);
});

test("a readable note opens where it was picked, with independent scrolling", async ({
  page,
}) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  const reader = page.getByRole("region", { name: "Browse ring" });
  const first = await reader.getByRole("heading").first().textContent();
  await reader.getByRole("button", { name: "Read note" }).click();
  const article = reader.getByRole("region", { name: "Note contents" });
  await expect(article).toContainText("Sample note");
  await article.hover();
  await page.mouse.wheel(0, 200);
  await page.keyboard.press("Escape");
  await expect(article).toBeHidden();
  await expect(reader.getByRole("heading")).toHaveText(first!);
});
test("dev only live samples alternate on the ring", async ({ page }) => {
  await page.goto("/dev/map?live=1", { waitUntil: "networkidle" });
  const last = page.locator("[data-latest]");
  await expect(last).toBeVisible();
  const who = await last.locator("strong").innerText();
  await expect(last.locator("strong")).not.toHaveText(who, { timeout: 8500 });
});

test("the uncluttered view exposes navigation and filters on demand", async ({
  page,
}) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  await expect(page.locator("[data-map-strip]")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Group by Folder" }),
  ).toBeHidden();
  await page.getByRole("button", { name: "Search and filter" }).click();
  await expect(page.locator("#hv-search")).toBeFocused();
  await expect(
    page.getByRole("complementary", { name: "Navigation" }),
  ).toBeVisible();
  await expect(page.locator("[data-map-strip]")).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-rail", "shut");
  await page
    .getByRole("button", { name: "Close search and filters", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Search and filter" }),
  ).toBeFocused();
  await expect(page.locator("[data-map-strip]")).toBeHidden();
});
test("scrolling up enters the full-screen dial, Fit returns", async ({
  page,
}) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  const canvas = page.locator("[data-map-canvas]");
  await canvas.hover();
  await page.mouse.wheel(0, -80);
  await expect(page.getByRole("region", { name: "Browse ring" })).toBeVisible();
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Zoom in", exact: true }),
  ).toBeVisible();
});

test("the default live map has direct navigation to every demo page", async ({
  page,
}) => {
  test.setTimeout(75000);
  await page.goto("/dev/map?live=1", { waitUntil: "networkidle" });
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const name of ["Vault", "Library", "Inbox", "Settings", "Map"]) {
    const link = nav.getByRole("link", { name: new RegExp("^" + name) });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(
      new RegExp(
        "/dev/" + (name === "Library" ? "gallery" : name.toLowerCase()),
      ),
      {
        timeout: 18000,
      },
    );
    await expect(
      nav.getByRole("link", { name: new RegExp("^" + name) }),
    ).toHaveAttribute("aria-current", "page");
  }
});

test("the floating sidebar expands and the map is usable on a phone", async ({
  page,
}) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  const rail = page.getByRole("complementary", { name: "Navigation" });
  await expect(rail).toBeVisible();
  await expect
    .poll(async () => (await rail.boundingBox())!.width)
    .toBeLessThan(70);
  await rail.getByRole("button", { name: "Unfold navigation" }).click();
  await expect
    .poll(async () => (await rail.boundingBox())!.width)
    .toBeGreaterThan(140);
  await rail.getByRole("button", { name: "Fold navigation" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.getByRole("button", { name: "Read note" }).click();
  await expect(
    page.getByRole("region", { name: "Note contents" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close note" }).click();
  await page.getByRole("button", { name: "Fit", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Zoom in", exact: true }),
  ).toBeVisible();
});

test("a narrow map has room for live activity and responds to a swipe", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dev/map?live=1", { waitUntil: "networkidle" });
  const latest = page.locator("[data-latest]");
  await expect(latest).toBeVisible();
  const controls = page.getByRole("button", { name: "Search and filter" });
  expect((await latest.boundingBox())!.y).toBeGreaterThan(
    (await controls.boundingBox())!.y + 42,
  );
  const account = page.getByRole("button", { name: "Account", exact: true });
  await expect(account.locator("svg").first()).toBeVisible();
  await page.mouse.move(224, 456);
  await page.mouse.down();
  await page.mouse.move(225, 380, { steps: 6 });
  await page.mouse.up();
  const reader = page.getByRole("region", { name: "Browse ring" });
  await expect(reader).toBeVisible();
  const title = (await reader.getByRole("heading").boundingBox())!;
  const box = (await reader.boundingBox())!;
  expect(title.x).toBeGreaterThan(box.x + box.width * 0.375);
  await expect(latest).toBeHidden();
});

test("zoom leaves the collapsed rail in place through a resize", async ({
  page,
}) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page.getByRole("region", { name: "Browse ring" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(
      () =>
        page
          .locator("[data-map-canvas]")
          .evaluate((c) => (c as HTMLCanvasElement).width),
      { timeout: 600, intervals: [50] },
    )
    .toBe(390);
});

test("the same ring eases in and out and honours reduced motion", async ({
  page,
}) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  const canvas = page.locator("[data-map-canvas]");
  const zoom = page.getByRole("button", { name: "Zoom in", exact: true });
  const fit = page.getByRole("button", { name: "Fit", exact: true });
  await zoom.click();
  await expect(canvas).toHaveAttribute("data-zooming", "in");
  await expect(canvas).not.toHaveAttribute("data-zooming");
  await fit.click();
  await expect(canvas).toHaveAttribute("data-zooming", "out");
  await expect(canvas).not.toHaveAttribute("data-zooming");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await zoom.click();
  await expect(fit).toBeVisible();
  await expect(canvas).not.toHaveAttribute("data-zooming");
  await fit.click();
  await expect(zoom).toBeVisible();
});

test("trackpad momentum cannot skip the first note, a new gesture turns it", async ({
  page,
}) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  const canvas = page.locator("[data-map-canvas]");
  await canvas.hover();
  // Dispatch the opening flick and its tail within a single browser frame.
  await page.evaluate(() => {
    const canvas = document.querySelector("[data-map-canvas]")!;
    const wheel = (deltaY: number) =>
      new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY });
    canvas.dispatchEvent(wheel(-100));
    return new Promise<void>((resolve, reject) => {
      function tail() {
        const reader = document.querySelector('[aria-label="Browse ring"]');
        if (!reader) {
          requestAnimationFrame(tail);
          return;
        }
        if (reader.dispatchEvent(wheel(-90)))
          reject(new Error("Momentum escaped into the dial"));
        else resolve();
      }
      requestAnimationFrame(tail);
    });
  });
  const reader = page.getByRole("region", { name: "Browse ring" });
  const heading = reader.getByRole("heading");
  const initial = await heading.textContent();
  await expect(canvas).not.toHaveAttribute("data-zooming");
  await expect(heading).toHaveText(initial!);
  await reader.dispatchEvent("wheel", { deltaY: 90 });
  await expect(heading).not.toHaveText(initial!);
});

test("a visible agent write briefly wakes the reader without moving the selection", async ({
  page,
}) => {
  // The small hive fits every slot on the reading arc.
  await page.goto("/dev/map?live=1&items=10", { waitUntil: "networkidle" });
  const canvas = page.locator("[data-map-canvas]");
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  const current = page
    .getByRole("region", { name: "Browse ring" })
    .getByRole("heading");
  await expect(current).toBeVisible();
  const title = await current.innerText();
  const latest = page.locator("[data-latest] strong");
  await expect(latest).not.toHaveText((await latest.textContent())!, {
    timeout: 8500,
  });
  await expect(canvas).toHaveAttribute("data-animating", "");
  await expect(canvas).not.toHaveAttribute("data-animating");
  await expect(canvas).not.toHaveAttribute("data-ambient");
  await expect(current).toHaveText(title);
});

for (const [width, height] of [
  [812, 355],
  [666, 325],
]) {
  test(`the entire rail and the reader fit in landscape at ${width} × ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/dev/map?live=1", { waitUntil: "networkidle" });
    const rail = page.getByRole("complementary", { name: "Navigation" });
    const box = (await rail.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(height);
    const zoom = page.getByRole("button", { name: "Zoom in", exact: true });
    await expect(zoom).toBeInViewport({ ratio: 1 });
    await zoom.click();
    await page.getByRole("button", { name: "Read note" }).click();
    const text = page.getByRole("region", { name: "Note contents" });
    await expect(text).toBeInViewport({ ratio: 1 });
    expect((await text.boundingBox())!.height).toBeGreaterThanOrEqual(72);
    await expect(rail).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Close note" }).click();
    await expect(
      page.getByRole("region", { name: "Activity" }),
    ).toBeInViewport();
    await page.getByRole("button", { name: "Fit", exact: true }).click();
    await expect(zoom).toBeInViewport({ ratio: 1 });
  });
}
