import { test, expect } from "@playwright/test";
test("review shows the exact text and readers, then replaces a selected revision or withdraws", async ({
  page,
}) => {
  await page.goto("/dev/approved");
  await page.getByRole("button", { name: "Review for AI" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Only you");
  await expect(dialog).toContainText("[Page 2] River scope");
  await expect(dialog).toContainText("Partial text");
  await dialog
    .getByRole("button", { name: "Replace an approved document" })
    .click();
  await dialog.getByRole("button", { name: /River 2025/ }).click();
  await dialog.getByRole("button", { name: /Approve version 2/ }).click();
  await expect(
    dialog.getByRole("link", { name: /View approved/ }),
  ).toHaveAttribute("href", /approval=new/);
  await dialog.getByRole("button", { name: "Withdraw approval" }).click();
  await dialog.getByRole("button", { name: "Confirm withdrawal" }).click();
  await expect(dialog).toContainText("Approval withdrawn");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
});
test("approved library can search, open and cite a specific part on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 760 });
  await page.goto("/dev/approved?list=1");
  const query = page.getByRole("searchbox");
  await query.fill("Missing");
  await query.press("Enter");
  await expect(page.getByText(/No matching documents/)).toBeVisible();
  await query.fill("River");
  await query.press("Enter");
  await page.getByRole("button", { name: /River 2025/ }).click();
  await page.getByRole("button", { name: "Next part" }).click();
  await expect(page.getByText(/Budget appendix/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Citation link" }),
  ).toHaveAttribute("href", /approval=old&part=2/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
test("a stale citation requires an explicit request for the current version", async ({
  page,
}) => {
  await page.goto("/dev/approved?stale=1");
  await expect(page.getByText(/This version is unavailable/)).toBeVisible();
  await expect(page.getByText(/Current terms/)).toHaveCount(0);
  await page.getByRole("button", { name: "Open latest version" }).click();
  await expect(page.getByText(/Current terms/)).toBeVisible();
});

test("the map guide opens the approved Library and the latest source", async ({
  page,
}) => {
  await page.goto("/dev/map?live=1&welcome=1", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: /Approved library/ }).click();
  await expect(
    page.getByRole("heading", { name: "Approved documents" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /River 2025/ }).click();
  await expect(page.getByText("Current terms")).toBeVisible();
});
test("a colleague can use this document with AI and return to their search", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/dev/approved?list=1");
  const query = page.getByRole("searchbox");
  await query.fill("River");
  await query.press("Enter");
  await page.getByRole("button", { name: /River 2025/ }).click();
  await page.getByRole("button", { name: "Copy AI prompt" }).click();
  await expect(page.getByText("AI prompt copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /hive_read_document.*river.*old.*citation/,
  );
  await page.getByRole("button", { name: "Download original" }).click();
  await expect(page.getByText(/Couldn’t download/)).toBeVisible();
  await page.getByRole("button", { name: /Approved documents/ }).click();
  await expect(query).toHaveValue("River");
});
