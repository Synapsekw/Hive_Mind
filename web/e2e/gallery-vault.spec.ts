import { expect, test, type Page } from "@playwright/test";

// The Vault tree over the dev gallery's vault fixture (?vault=1). With ?more=1 the first page is
// not the whole gallery, so a folder asks the server once; its answer is then complete.
type Call = { name: string; args: unknown[] };
const loads = async (page: Page) =>
  (
    await page.evaluate(
      () =>
        (window as unknown as { __galleryCalls?: Call[] }).__galleryCalls ?? [],
    )
  ).filter((c) => c.name === "loadPage");
const main = (page: Page) => page.getByRole("main", { name: "Gallery" });
const vault = (page: Page) => page.getByRole("group", { name: "Vault" });

async function open(page: Page, query = "vault=1&more=1") {
  await page.goto(`/dev/gallery?${query}`, { waitUntil: "networkidle" });
  await expect(main(page)).toBeVisible();
}

test("the Vault tree mirrors the vault: outputs open first, counts beside each folder", async ({
  page,
}) => {
  await open(page);
  await main(page)
    .getByRole("button", { name: /^Browse files/ })
    .click();
  const tree = vault(page);
  await expect(tree.getByRole("button", { name: "outputs 6" })).toBeVisible();
  await expect(tree.getByRole("button", { name: "decks 2" })).toBeVisible();
  await expect(tree.getByRole("button", { name: "zain 1" })).toHaveCount(0);
  await tree.getByRole("button", { name: "Open sources" }).click();
  await expect(tree.getByRole("button", { name: "zain 1" })).toBeVisible();
  const tops = await tree
    .locator(":scope > ul > li > div [aria-pressed]")
    .allTextContents();
  expect(tops.map((t) => t.split(" ")[0])).toEqual([
    "outputs",
    "sources",
    "admin",
  ]);
  // Opening a branch asks nothing.
  expect(await loads(page)).toHaveLength(0);
});

test("with vault files the gallery opens as the grid by folder, outputs first", async ({
  page,
}) => {
  await open(page);
  await expect(
    page
      .getByRole("group", { name: "View" })
      .getByRole("button", { name: "Grid" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(main(page).locator("section h3").first()).toHaveText("outputs");
  expect(new URL(page.url()).searchParams.get("view")).toBeNull();
  // Newest file date first inside a section: the pitch is two days old on disk.
  await expect(
    main(page)
      .getByRole("list", { name: "Files from outputs" })
      .locator("[data-file]")
      .first(),
  ).toContainText("Aldar pitch.html");
});

test("without vault files the gallery opens by session", async ({ page }) => {
  await open(page, "");
  await expect(
    page
      .getByRole("group", { name: "View" })
      .getByRole("button", { name: "By session" }),
  ).toHaveAttribute("aria-pressed", "true");
  await main(page)
    .getByRole("button", { name: /^Browse files/ })
    .click();
  await expect(vault(page)).toHaveCount(0);
});

test("a vault folder loads with one request; kind and name then narrow it with none", async ({
  page,
}) => {
  await open(page);
  await main(page)
    .getByRole("button", { name: /^Browse files/ })
    .click();
  await vault(page).getByRole("button", { name: "decks 2" }).click();
  await expect.poll(async () => (await loads(page)).length).toBe(1);
  const [first] = await loads(page);
  expect(first!.args[0]).toMatchObject({
    vault: "outputs/decks",
    folder: null,
  });
  expect(new URL(page.url()).searchParams.get("folder")).toBe(
    "vault:outputs/decks",
  );
  await expect(main(page).locator("[data-file]")).toHaveCount(2);

  await main(page)
    .getByRole("button", { name: /^Filters/ })
    .click();
  await page
    .getByRole("group", { name: "Filters" })
    .getByRole("button", { name: /^Type\b/ })
    .click();
  const types = page.getByRole("group", { name: "Type" });
  await expect(types.getByRole("checkbox", { name: "Video" })).toBeVisible();
  await expect(types.getByRole("checkbox", { name: "Audio" })).toBeVisible();
  await types.getByRole("checkbox", { name: "Web" }).check();
  await page.keyboard.press("Escape");
  await page.getByRole("searchbox", { name: "Filter by name" }).fill("pitch");
  await expect(main(page).locator("[data-file]")).toHaveCount(1);
  await page.waitForTimeout(600); // longer than the 250 ms pause before a request
  expect(await loads(page)).toHaveLength(1);
});
