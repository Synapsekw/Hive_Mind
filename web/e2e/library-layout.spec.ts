import { expect, test, type Page } from "@playwright/test";

async function fitsWidth(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test.describe("phone library", () => {
  test.use({ viewport: { width: 360, height: 740 }, reducedMotion: "reduce" });

  test("a note opens in view from the end of the list and returns to the same row", async ({
    page,
  }) => {
    await page.goto("/dev/vault", { waitUntil: "networkidle" });
    await expect(page.getByRole("searchbox")).toBeInViewport();
    await expect(
      page.getByRole("button", { name: "Add notes" }),
    ).toBeInViewport();
    const list = page.getByRole("navigation", { name: "Notes" });
    const row = list.getByRole("link").last();
    await row.click();
    const preview = page.getByRole("region", { name: "Note" });
    await expect(
      preview.getByRole("heading", { level: 2 }).first(),
    ).toBeInViewport();
    await fitsWidth(page);
    await preview.getByRole("button", { name: "Back to notes" }).click();
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport();
    await expect(preview).toBeHidden();
    await expect(page).not.toHaveURL(/[?&]note=/);
  });

  test("the file filters, selected file and viewer controls fit beside the rail", async ({
    page,
  }) => {
    await page.goto("/dev/gallery", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: "Upload" })).toBeInViewport();
    await expect(page.locator("[data-file]").first()).toBeInViewport();
    await page.getByRole("button", { name: "Filters" }).click();

    const session = page.getByRole("combobox", {
      name: "Session",
      exact: true,
    });
    await session.focus();
    await session.scrollIntoViewIfNeeded();
    await expect(session).toBeInViewport({ ratio: 1 });
    await fitsWidth(page);
    await page.keyboard.press("Escape");
    const file = page.getByRole("button", {
      name: /^site-photo-north-elevation/,
    });
    await page
      .getByRole("button", { name: /^Details for site-photo-north-elevation/ })
      .click();
    const details = page.getByRole("complementary", { name: "File details" });
    const open = details.getByRole("button", { name: "Open" });
    await expect(open).toBeInViewport();
    await open.click();
    const viewer = page.getByRole("dialog");
    const close = viewer.getByRole("button", { name: "Close" });
    await expect(close).toBeInViewport({ ratio: 1 });
    await viewer.getByRole("button", { name: "Add to folder" }).click();
    await expect(viewer.getByRole("group", { name: "Folders" })).toBeInViewport(
      { ratio: 1 },
    );
    await fitsWidth(page);
    await close.click();
    await details.getByRole("button", { name: "Close details" }).click();
    await expect(file).toBeFocused();
  });
});

test("small screens can still switch file scope and choose a folder", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("/dev/gallery", { waitUntil: "networkidle" });
  const button = page.getByRole("button", { name: /^Browse files/ });
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  await page.getByRole("button", { name: /^Inspiration \d+/ }).click();
  await expect(button).toHaveAccessibleName(/Inspiration/);
  await expect(button).toBeFocused();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("[data-file]")).toHaveCount(2);
  await fitsWidth(page);
  await button.click();
  await page.getByRole("button", { name: /^Mine \d+/ }).click();
  await expect(button).toHaveAccessibleName(/Mine/);
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await fitsWidth(page);
});

test("the workspace names and search hint fit on a small phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("/dev/vault", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const workspaces = page.getByRole("navigation", { name: "Workspaces" });
  expect(
    await workspaces.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
  const search = page.getByRole("searchbox", { name: "Filter notes" });
  expect(
    await search.evaluate((el: HTMLInputElement) => {
      const style = getComputedStyle(el);
      const canvas = document.createElement("canvas").getContext("2d")!;
      canvas.font = style.font;
      return (
        canvas.measureText(el.placeholder).width <=
        el.getBoundingClientRect().width -
          parseFloat(style.borderLeftWidth) -
          parseFloat(style.borderRightWidth) -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight)
      );
    }),
  ).toBe(true);
});
