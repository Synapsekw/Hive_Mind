import { expect, test, type Page } from "@playwright/test";

const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
test("a content-only hit beyond file 200 survives filtering, reloading and view changes", async ({
  page,
}) => {
  await page.goto("/dev/gallery?more=1&many=1");
  await expect(button(page, "Grid")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Search in").click();
  await button(page, "File contents").click();
  await page.getByRole("searchbox").fill("breakwater");
  await expect(page.locator("[data-file]")).toHaveCount(1);
  await expect(button(page, "Archive 247.pdf")).toBeVisible();
  await expect(page.locator("mark").first()).toHaveText(/breakwater/i);
  await button(page, "Type").click();
  await button(page, "PDF").click();
  await button(page, "DOCX").click();
  await page.keyboard.press("Escape");
  await button(page, "List").click();
  await page.reload();
  await expect(button(page, "Clear DOCX")).toBeVisible();
  await expect(page.locator("[data-file]")).toHaveCount(1);
  await expect(button(page, "List")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Clear PDF").click();
  await expect(page.getByText(/No files match/)).toBeVisible();
  await button(page, "Clear all").click();
  await expect(page.locator("[data-file]").first()).toBeVisible();
  await page.goto("/dev/gallery");
  await expect(button(page, "List")).toHaveAttribute("aria-pressed", "true");
});
test("Focus, Grid and List preserve selection without additional metadata requests", async ({
  page,
}) => {
  await page.goto("/dev/gallery?more=1");
  await button(page, "Focus").click();
  await page.keyboard.press("ArrowRight");
  await button(page, "List").click();
  await button(page, "Grid").click();
  await expect(page.locator("[data-file]").nth(1)).toHaveAttribute(
    "aria-current",
    "true",
  );
  expect(
    await page.evaluate(
      () => window.__galleryCalls?.filter((c) => c.name === "loadPage") ?? [],
    ),
  ).toEqual([]);
});
test("phone sheet combines extension and file date with a visible search", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto("/dev/gallery");
  await page.getByRole("searchbox").fill("Harbour");
  await button(page, "Filters").click();
  await button(page, "PDF").click();
  await button(page, "Last 7 days").click();
  await page.getByRole("button", { name: /^Show (results|\d)/ }).click();
  await expect(page.locator("[data-file]")).toHaveCount(1);
  await expect(page.getByRole("searchbox")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("owners opt in to index missing text and see updated results without reloading", async ({
  page,
}) => {
  await page.goto("/dev/gallery?index=1&in=content&q=takeoff");
  await expect(page.getByText(/No files match/)).toBeVisible();
  await button(page, "Search in").click();
  await button(page, "Index my files").click();
  expect(
    await page.evaluate(() =>
      window.__galleryCalls?.some((c) => c.name === "saveIndex"),
    ),
  ).toBe(false);
  await button(page, "Start indexing").click();
  await expect(page.getByText(/1 processed/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "meeting-notes.md")).toBeVisible();
  await expect(page.locator("mark").first()).toHaveText(/takeoff/i);
  expect(
    await page.evaluate(
      () => window.__galleryCalls?.filter((c) => c.name === "saveIndex").length,
    ),
  ).toBe(1);
});

test("date display and reload agree with the local day across UTC midnight", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({
    timezoneId: "America/Los_Angeles",
    baseURL,
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(
      "/dev/gallery?date=range&from=2026-11-21&to=2026-11-21&view=list",
    );
    // 22 Nov at 07:00 UTC is still 21 Nov in Los Angeles.
    await expect(
      button(page, "Proposal - Harbour Logistics v3.pdf"),
    ).toBeVisible();
    await expect(button(page, "Pricing sheet 2026.xlsx")).toBeVisible();
    const rows = page.locator("[data-file]");
    await expect(rows.first()).toHaveAccessibleDescription(/21 Nov/);
    await expect(rows.last()).toHaveAccessibleDescription(/21 Nov/);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
});

test("sorting, layout, query and local clear buttons agree", async ({
  page,
}) => {
  await page.goto("/dev/gallery?more=1&many=1");
  await button(page, "Sort by").click();
  await button(page, "Oldest first").click();
  await expect(page.locator("[data-file]").first()).toHaveAccessibleName(
    "Archive 250.pdf",
  );
  await button(page, "Search in").click();
  await button(page, "File name").click();
  await page.getByRole("searchbox").fill("Archive 245");
  await expect(page.locator("[data-file]")).toHaveCount(1);
  await button(page, "Clear Oldest first").click();
  await expect(page.getByRole("searchbox")).toHaveValue("Archive 245");
  await expect(page.locator("[data-file]").first()).toHaveAccessibleName(
    "Archive 245.pdf",
  );
  await button(page, "Clear all").click();
  await expect(page.locator("[data-file]").first()).toHaveAccessibleName(
    "meeting-notes.md",
  );
});
