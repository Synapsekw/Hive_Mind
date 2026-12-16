import { test, expect } from "@playwright/test";
test("Remote setup explains approval and waits for a real request", async ({
  page,
}) => {
  await page.goto("/dev/settings?tab=agents", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Connect an agent" }).click();
  await page.getByText("Connect Claude or ChatGPT").click();
  await expect(page.getByRole("dialog")).toContainText(
    new URL(page.url()).origin + "/mcp",
  );
  await expect(page.getByRole("dialog")).toContainText("hive_overview");
});
test("Activity distinguishes a read from a write without a motion menu", async ({
  page,
}) => {
  await page.goto("/dev/map?live=1", { waitUntil: "networkidle" });
  for (const action of ["read", "write", "present"])
    await expect(
      page.locator("[data-memory=" + action + "]").first(),
    ).toBeVisible();
  const actor = page.locator("[data-memory=read]").first();
  await actor.click();
  await expect(actor).toHaveAttribute("aria-pressed", "true");
});
test("A mobile map can recover from zero matches without reopening tools", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Search and filter" }).click();
  await page.locator("#hv-search").fill("nosuchresult7777");
  await page.getByRole("button", { name: "Clear map filters" }).click();
  await expect(page.locator("#hv-search")).toHaveValue("");
});
test("Open a search result, visit Vault and return to the same note", async ({
  page,
}) => {
  await page.goto("/dev/map?live=1", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Search and filter" }).click();
  await page.locator("#hv-search").fill("Site visit");
  await page.locator("#hv-search").press("Enter");
  const body = page.locator("[data-note-text]");
  await expect(body).toBeVisible();
  const title = await page.locator("[data-wheel-group] + h2").textContent();
  await page.getByRole("link", { name: "Vault", exact: true }).click();
  await page.waitForURL(/vault/);
  await page.goBack();
  await expect(body).toBeVisible();
  await expect(page.locator("[data-wheel-group] + h2")).toHaveText(title!);
});
