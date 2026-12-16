import { expect, test, type Page } from "@playwright/test";
import { fixtureGallery } from "../src/gallery/fixture";
import { applyFilters, DEFAULT_FILTERS } from "../src/gallery/filters";
import type { GalleryFile } from "../src/gallery/types";

// The viewer over the dev gallery. PDFs,
// CSV and Markdown open the samples under web/public/dev.
const NOW = Date.UTC(2026, 10, 22, 12, 0, 0);
const DATA = fixtureGallery(NOW);
const file = (name: string): GalleryFile =>
  DATA.files.find((f) => f.name === name)!;
const PROPOSAL = file("Proposal - Harbour Logistics v3.pdf");
const CSV = file("pricing-tiers.csv"); // Ahmed's
const NOTES = file("meeting-notes.md");
const DRAWING = file("process-diagram.svg");

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const card = (page: Page, f: GalleryFile) =>
  page
    .getByRole("main", { name: "Library" })
    .getByRole("button", { name: new RegExp(`^${escaped(f.name)}`) });
/** Enter opens the file from its cover. */
async function view(page: Page, f: GalleryFile) {
  await card(page, f).press("Enter");
}
const viewer = (page: Page, f?: GalleryFile) =>
  f ? page.getByRole("dialog", { name: f.name }) : page.getByRole("dialog");

async function open(page: Page, query = "") {
  // Nothing in a file may reach a browser dialog (alert, confirm).
  page.on("dialog", (d) => {
    throw new Error(`unexpected dialog: ${d.message()}`);
  });
  await page.goto(`/dev/gallery${query}`, {
    waitUntil: "networkidle",
  });
  await expect(page.getByRole("main", { name: "Library" })).toBeVisible();
}

test("a PDF opens with pdf.js: pages, a page strip, PageDown and zoom", async ({
  page,
}) => {
  await open(page);
  await view(page, PROPOSAL);
  const dialog = viewer(page, PROPOSAL);
  const strip = dialog.getByRole("navigation", { name: "Pages" });
  await expect(strip.getByRole("button")).toHaveCount(2);
  await expect(strip).toHaveAttribute("data-pages", "2");
  await expect(dialog.getByTestId("pdf-pages")).toHaveText("2");
  await expect(dialog.getByTestId("pdf-current")).toHaveText("1");
  // Never a frame or an embed: only canvases drawn by pdf.js.
  await expect(dialog.locator("iframe, embed, object")).toHaveCount(0);
  const column = dialog.getByRole("document", { name: PROPOSAL.name });
  const firstPage = column.locator('[data-page="1"] canvas');
  // The page has been drawn: its canvas holds pixels that are not all one colour.
  await expect
    .poll(() =>
      firstPage.evaluate((c: HTMLCanvasElement) => {
        if (c.width === 0) return false;
        const ctx = c.getContext("2d")!;
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        for (let i = 4; i < d.length; i += 4)
          if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2])
            return true;
        return false;
      }),
    )
    .toBe(true);

  await page.keyboard.press("PageDown");
  await expect(dialog.getByTestId("pdf-current")).toHaveText("2");
  await expect(strip.getByRole("button", { name: "Page 2" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.keyboard.press("PageUp");
  await expect(dialog.getByTestId("pdf-current")).toHaveText("1");
  // PageDown moved pages, not files.
  await expect(viewer(page, PROPOSAL)).toBeVisible();

  const width = () =>
    firstPage.evaluate((c) => c.getBoundingClientRect().width);
  const before = await width();
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(width).toBeGreaterThan(before * 1.1);
  await dialog.getByRole("button", { name: /reset to 100%/ }).click();
  await expect.poll(width).toBeCloseTo(before, 0);
});

test("a CSV opens as a table of text cells", async ({ page }) => {
  await open(page);
  await view(page, CSV);
  const table = viewer(page, CSV).getByRole("table");
  await expect(table.getByRole("columnheader").first()).toHaveText("tier");
  await expect(table.getByRole("cell", { name: "1,690" })).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(3);
});

test("Markdown opens as plain text and nothing in it runs", async ({
  page,
}) => {
  await open(page);
  await view(page, NOTES);
  const dialog = viewer(page, NOTES);
  const text = dialog.locator("pre");
  await expect(text).toContainText("<script>alert(1)</script> stays text");
  await expect(text).toContainText("# Flight log");
  await expect(dialog.locator("script")).toHaveCount(0);
  await expect(dialog.locator("h1")).toHaveCount(0);
});

test("a 'PDF' that is really a web page shows the summary and Download", async ({
  page,
}) => {
  await open(page, "?mislabel=1");
  await view(page, PROPOSAL);
  const dialog = viewer(page, PROPOSAL);
  await expect(dialog).toContainText(
    "Couldn’t preview this file. Download to open it.",
  );
  await expect(dialog.locator("canvas, iframe, img")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Download" })).toHaveCount(
    // The viewer's own and the summary's.
    2,
  );
  await expect(page.getByText("mislabelled page")).toHaveCount(0);
  expect(await page.evaluate(() => document.title)).not.toBe("pwned");
});

test("the arrows move through the view; Escape returns to the card", async ({
  page,
}) => {
  await open(page, "?view=grid&scope=mine");
  const mine = applyFilters(
    DATA.files,
    { ...DEFAULT_FILTERS, scope: "mine" },
    new Map(),
    () => new Set(),
    NOW,
  ).sort((a, b) => b.created_at.localeCompare(a.created_at));
  await view(page, mine[0]!);
  await expect(viewer(page, mine[0]!)).toBeVisible();
  await expect(viewer(page)).toContainText(`1 of ${mine.length} in view`);
  await page.keyboard.press("ArrowRight");
  await expect(viewer(page, mine[1]!)).toBeVisible();
  await expect(viewer(page)).toContainText(`2 of ${mine.length} in view`);
  await page.keyboard.press("ArrowRight");
  await expect(viewer(page, mine[2]!)).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(viewer(page, mine[1]!)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
  await expect(card(page, mine[1]!)).toBeFocused();
});

test("an unsupported file shows its own details with Download, without a link request", async ({
  page,
}) => {
  await open(page);
  await view(page, DRAWING);
  const dialog = viewer(page, DRAWING);
  const metadata = dialog.getByRole("group", { name: "File summary" });
  await expect(metadata).toContainText("process-diagram");
  await expect(metadata).toContainText(DRAWING.owner);
  await expect(metadata).toContainText("38 KB");
  await expect(dialog.locator("canvas, iframe, img")).toHaveCount(0);
  const calls = await page.evaluate(() =>
    (window.__galleryCalls ?? []).filter((c) => c.name === "openFile"),
  );
  // A kind with no preview is not even asked for a link.
  expect(calls).toEqual([]);
  await dialog.getByRole("button", { name: "Download" }).last().click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window.__galleryCalls ?? []).filter((c) => c.name === "downloadFile"),
      ),
    )
    .toEqual([{ name: "downloadFile", args: [DRAWING.id] }]);
});

test.describe("on a 2x screen", () => {
  test.use({ deviceScaleFactor: 2 });

  test("zoomed to 300%, no page canvas holds more than 16 Mpx", async ({
    page,
  }) => {
    await open(page);
    await view(page, PROPOSAL);
    const dialog = viewer(page, PROPOSAL);
    const zoomIn = dialog.getByRole("button", { name: "Zoom in" });
    await expect(dialog.getByTestId("pdf-pages")).toHaveText("2");
    while ((await zoomIn.getAttribute("aria-disabled")) !== "true")
      await zoomIn.click();
    await expect(
      dialog.getByRole("button", { name: /^Zoom 300%/ }),
    ).toBeVisible();
    const first = dialog
      .getByRole("document", { name: PROPOSAL.name })
      .locator('[data-page="1"] canvas');
    // Drawn at 300%: CSS width is 3 x 1.25 x 595 pt, the backing store capped below 2x that.
    await expect
      .poll(() => first.evaluate((c: HTMLCanvasElement) => c.style.width))
      .toBe(`${Math.floor(595 * 1.25 * 3)}px`);
    const sizes = await dialog
      .locator("canvas")
      .evaluateAll((all) =>
        all.map(
          (c) =>
            (c as HTMLCanvasElement).width * (c as HTMLCanvasElement).height,
        ),
      );
    expect(Math.max(...sizes)).toBeGreaterThan(10_000_000);
    for (const px of sizes) expect(px).toBeLessThanOrEqual(16_000_000);
  });
});

test("an oversized file shows its summary without fetching bytes", async ({
  page,
}) => {
  await open(page);
  const scan = file("Site survey - full scan.pdf");
  await view(page, scan);
  const dialog = viewer(page, scan);
  await expect(
    dialog.getByRole("group", { name: "File summary" }),
  ).toContainText("31 MB");
  await expect(dialog.getByRole("status")).toContainText("Too big to preview");
  expect(
    await page.evaluate(() =>
      (window.__galleryCalls ?? []).filter((c) => c.name === "openFile"),
    ),
  ).toEqual([]);
});
