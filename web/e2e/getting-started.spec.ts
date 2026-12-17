import { expect, test } from "@playwright/test";

test("a new member can find the team library, their notes and search from the map", async ({
  page,
}) => {
  await page.goto("/dev/map?welcome=1&items=10", { waitUntil: "networkidle" });
  const guide = page.getByRole("dialog", { name: /Welcome to/ });
  await expect(guide).toBeVisible();
  for (const [name, href] of [
    ["Approved library", "/gallery?approved=1"],
    ["Shared with me", "/vault?tab=shared"],
    ["New note", "/vault?new=1"],
    ["Connect AI", "/settings?tab=agents&connect=1"],
  ])
    await expect(
      guide.getByRole("link", { name: new RegExp(name) }),
    ).toHaveAttribute("href", href);
  await page.keyboard.press("/");
  await expect(guide).toBeVisible();
  await guide.getByRole("button", { name: "Explore the map" }).click();
  await expect(guide).toBeHidden();
  const start = page.getByRole("button", { name: "Guide" });
  await expect(start).toBeFocused();
  await expect(page).toHaveURL(/map\?items=10$/);
  await page.reload({ waitUntil: "networkidle" });
  await expect(guide).toBeHidden();
  const requests: string[] = [];
  page.on("request", (r) => {
    if (["fetch", "xhr"].includes(r.resourceType())) requests.push(r.url());
  });
  await start.click();
  await guide.getByRole("button", { name: "Search notes and files" }).click();
  const search = page.getByRole("searchbox", {
    name: "Search notes and files",
  });
  await expect(search).toBeFocused();
  await search.fill("Site");
  await expect(page.getByRole("region", { name: "Map results" })).toBeVisible();
  expect(requests).toEqual([]);
});

test("search and the guide stay within a small phone screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 670 });
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  const button = page.getByRole("button", { name: "Search and filter" });
  await expect(button).toHaveText("Search");
  await expect(button).toBeInViewport({ ratio: 1 });
  const guide = page.getByRole("button", { name: "Guide" });
  await expect(guide).toBeInViewport({ ratio: 1 });
  await guide.click();
  await expect(
    page.getByRole("button", { name: "Explore the map" }),
  ).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(guide).toBeFocused();
});

test("a new note is private, opens immediately and can be reopened from the notes list", async ({
  page,
}) => {
  await page.goto("/dev/vault", { waitUntil: "networkidle" });
  await page.getByRole("searchbox", { name: "Filter notes" }).fill("Sales");
  await page.getByRole("button", { name: "New note" }).click();
  const form = page.getByRole("dialog", { name: "New note" });
  await expect(form).toContainText("Private");
  await expect(form.getByLabel("Title")).toBeFocused();
  await form.getByLabel("Title").fill("Field visit");
  const save = form.getByRole("button", { name: "Save note" });
  await expect(save).toBeDisabled();
  await form.getByLabel("Note text").fill("Meet at the north gate.");
  await save.click();
  await expect(form).toBeHidden();
  await expect(page).toHaveURL(/\?note=[0-9a-f-]{36}/);
  const preview = page.getByRole("region", { name: "Note", exact: true });
  await expect(preview).toContainText("Meet at the north gate.");
  await expect(preview).toContainText("Private");
  const list = page.getByRole("navigation", { name: "Notes" });
  await list.getByRole("link", { name: /Vendor call/ }).click();
  await list.getByRole("link", { name: /Field visit/ }).click();
  await expect(preview).toContainText("Meet at the north gate.");
});

test("a failed private save keeps a phone draft and retries the same note", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto("/dev/vault?new=1&fail=1", { waitUntil: "networkidle" });
  const form = page.getByRole("dialog", { name: "New note" });
  await expect(form).toBeVisible();
  await expect(form).toBeInViewport({ ratio: 1 });
  await form.getByLabel("Title").fill("Overview");
  await form.getByLabel("Note text").fill("Keep this draft");
  const save = form.getByRole("button", { name: "Save note" });
  await save.click();
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(form.getByLabel("Note text")).toHaveValue("Keep this draft");
  await save.click();
  const ids = await page.evaluate(() =>
    window.__vaultCalls
      ?.filter((c) => c.name === "createNote")
      .map((c) => c.args[1]),
  );
  expect(ids).toHaveLength(2);
  expect(ids![0]).toBe(ids![1]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "New note" })).toBeFocused();
});

test("shared notes are never the destination for a new note", async ({
  page,
}) => {
  await page.goto("/dev/vault?new=1&tab=shared", { waitUntil: "networkidle" });
  await expect(page.getByRole("dialog", { name: "New note" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New note" })).toHaveCount(0);
});

test("an explicit hive search is available on Rings and Timeline without a request while typing", async ({
  page,
}) => {
  await page.goto("/dev/map?account=1", { waitUntil: "networkidle" });
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") calls.push(r.url());
  });
  const finder = page.getByRole("button", { name: "Search hive", exact: true });
  await page.getByRole("button", { name: "Search and filter" }).click();
  await expect(finder).toHaveCount(0);
  await page.locator("#hv-search").fill("A phrase missing from the map");
  await expect(finder).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  await expect(finder).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 360, height: 720 });
  await expect(finder).toBeInViewport({ ratio: 1 });
  await page.locator("#hv-search").fill("");
  await expect(finder).toHaveCount(0);
  expect(calls).toEqual([]);
});

test("the live walkthrough opens the private composer without leaving the demo", async ({
  page,
}) => {
  await page.goto("/dev/map?welcome=1&live=1", { waitUntil: "networkidle" });
  const guide = page.getByRole("dialog", { name: /Welcome to/ });
  const note = guide.getByRole("link", { name: /New note/ });
  await expect(note).toHaveAttribute("href", "/dev/vault?new=1&live=1");
  await note.click();
  await expect(page.getByRole("dialog", { name: "New note" })).toBeVisible();
  await expect(page).toHaveURL(/dev\/vault\?live=1/);
});

test("the results stay clear of search controls and navigation on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/dev/map?account=1", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Search and filter" }).click();
  await page.locator("#hv-search").fill("Site");
  const results = page.getByRole("region", { name: "Map results" });
  await expect(results).toBeVisible();
  for (const [width, height] of [
    [320, 640],
    [665, 325],
  ]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(async () => {
        const bar = await page.locator("[data-map-bar]").boundingBox();
        const rail = await page
          .getByRole("complementary", { name: "Navigation" })
          .boundingBox();
        const panel = await results.boundingBox();
        return (
          !!panel &&
          !!bar &&
          !!rail &&
          panel.y >= bar.y + bar.height &&
          panel.x >= rail.x + rail.width
        );
      })
      .toBe(true);
  }
});
