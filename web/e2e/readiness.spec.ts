import { test, expect } from "@playwright/test";
test("Remote setup opens from welcome and verifies by asking Claude, without creating a token", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-write", "clipboard-read"]);
  await page.goto("/dev/settings?tab=agents&connect=1&member=1", {
    waitUntil: "networkidle",
  });
  const box = page.getByRole("dialog");
  const claude = box.getByRole("button", { name: "Claude" });
  await expect(claude).toBeFocused();
  await expect(box.getByText(/Trust tier/)).toHaveCount(0);
  await expect(box.getByRole("button", { name: "Create" })).toHaveCount(0);
  const seen: string[] = [];
  page.on("request", (r) => {
    if (r.resourceType() === "fetch") seen.push(r.url());
  });
  await claude.click();
  await expect(box.getByRole("link", { name: /Open Claude/ })).toHaveAttribute(
    "href",
    "https://claude.ai/customize/connectors",
  );
  const copy = async (label: string) => {
    await box.getByRole("button", { name: label, exact: true }).click();
    return page.evaluate(() => navigator.clipboard.readText());
  };
  expect(await copy("Copy server URL")).toEqual(
    new URL(page.url()).origin + "/mcp",
  );
  await box.getByRole("button", { name: "Next" }).click();
  expect(await copy("Copy client ID")).toBe(
    "00000000-0000-4000-8000-000000000001",
  );
  await expect(box).toContainText("Your own OAuth client");
  await expect(box).toContainText(/secret empty/i);
  await expect(box).toContainText("Approve");
  await box.getByRole("button", { name: "Next" }).click();
  expect(await copy("Copy connection check")).toMatch(
    /hive_overview.*workspace/,
  );
  expect(await copy("Copy approved document prompt")).toMatch(
    /hive_search_documents.*hive_read_document.*revision/i,
  );
  expect(await copy("Copy private note prompt")).toMatch(
    /new private note.*read/i,
  );
  expect(seen).toEqual([]);
  expect(await page.evaluate(() => window.__settingsCalls)).toBeUndefined();
  await box.getByRole("button", { name: "Check connection" }).click();
  await expect(box).toHaveCount(0);
  await expect(page).not.toHaveURL(/connect=1/);
});

test("ChatGPT setup fits a phone and offers a local handoff for the owner's callback registration", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-write", "clipboard-read"]);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/dev/settings?tab=agents", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Connect an agent" }).click();
  const box = page.getByRole("dialog");
  await box.getByRole("button", { name: "ChatGPT" }).click();
  await expect(box.getByRole("link", { name: /Open ChatGPT/ })).toHaveAttribute(
    "href",
    "https://chatgpt.com/plugins",
  );
  const next = box.getByRole("button", { name: "Next" });
  const fits = async () =>
    expect(await box.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
  await fits();
  await next.click();
  await expect(box).toContainText("User-Defined OAuth Client");
  const field = box.getByLabel("Callback URL", { exact: true });
  const copy = box.getByRole("button", { name: "Copy message for owner" });
  for (const value of [
    "https://chatgpt.com.example.com/connector/oauth/x",
    "https://chatgpt.com/connector/oauth/x?token=secret",
    "https://chatgpt.com/connector/oauth/x/extra",
  ]) {
    await field.fill(value);
    await expect(copy).toBeDisabled();
  }
  const url = "https://chatgpt.com/connector/oauth/custom_account-123";
  await field.fill(url);
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    url,
  );
  await fits();
  await next.click();
  await expect(box).toContainText("00000000-0000-4000-8000-000000000002");
  await expect(box).toContainText("offline_access");
  await expect(box).toContainText(/OIDC enabled.*off/);
  await fits();
  await next.click();
  await expect(box).toContainText(/hive_overview/);
  await fits();
  expect(await page.evaluate(() => window.__settingsCalls)).toBeUndefined();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Connect an agent" }),
  ).toBeFocused();
});

test("someone who already has Hive Mind can skip to the check and copy by hand", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", { value: undefined }),
  );
  await page.goto("/dev/settings?tab=agents&connect=1&member=1", {
    waitUntil: "networkidle",
  });
  const box = page.getByRole("dialog");
  await box.getByRole("button", { name: "ChatGPT" }).click();
  const check = box.getByRole("button", { name: "Skip to the check" });
  await expect(check).toBeVisible();
  await check.click();
  await box.getByRole("button", { name: "Copy connection check" }).click();
  await expect(box.getByRole("alert")).toContainText(/copy it manually/);
  await expect(box).toContainText("hive_overview");
  await box.getByRole("button", { name: "Back" }).click();
  await expect(check).toBeVisible();
  await box.getByRole("button", { name: "Back" }).click();
  await expect(box.getByRole("button", { name: "ChatGPT" })).toBeVisible();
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
