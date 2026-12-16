import { expect, test } from "@playwright/test";

test("a selected file opens in the wheel, keeps its own scroll and returns focus on Escape", async ({
  page,
}) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  const requests: string[] = [];
  page.on("request", (r) => {
    if (["xhr", "fetch"].includes(r.resourceType())) requests.push(r.url());
  });
  await page
    .getByRole("button", { name: "Proposal.docx, file, DMT", exact: true })
    .press("Enter");
  const reader = page.getByRole("region", { name: "Browse ring" });
  const heading = reader.getByRole("heading", {
    name: "Proposal.docx",
    exact: true,
  });
  const open = reader.getByRole("button", { name: "Open file" });
  const content = reader.getByRole("region", { name: "File contents" });
  await expect(heading).toBeVisible();
  await expect(content).toHaveCount(0);
  await expect(reader.getByRole("button", { name: "Read note" })).toHaveCount(
    0,
  );
  await expect(open).toBeVisible();
  await open.click();
  await expect(content).toBeFocused();
  await expect(content).toContainText("Sample file");
  await expect(content).toContainText("Proposal.docx");
  await expect(content).toContainText("DMT");
  await content.hover();
  await page.mouse.wheel(0, 200);
  await page.keyboard.press("ArrowDown");
  await expect(heading).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(content).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(heading).toBeVisible();
  await open.click();
  await reader.getByRole("button", { name: "Close file" }).click();
  await expect(open).toBeFocused();
  await open.click();
  await reader.getByRole("button", { name: "Next item" }).click();
  await expect(heading).not.toBeVisible();
  await expect(content).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("a locked file has no open action", async ({ page }) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  await page
    .getByRole("button", { name: "Private file, DMT" })
    .first()
    .press("Enter");
  await expect(
    page.getByRole("complementary", { name: "Details" }),
  ).toContainText("Private file");
  await expect(page.getByRole("button", { name: "Open file" })).toHaveCount(0);
});

test("a sample PDF loads only on demand and its controls fit the narrow wheel", async ({
  page,
}) => {
  await page.goto("/dev/map", { waitUntil: "networkidle" });
  const files: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" || r.url().endsWith(".pdf"))
      files.push(new URL(r.url()).pathname);
  });
  await page
    .getByRole("button", { name: "Survey.pdf, file, DMT", exact: true })
    .press("Enter");
  const reader = page.getByRole("region", { name: "Browse ring" });
  const content = reader.getByRole("region", { name: "File contents" });
  const open = reader.getByRole("button", { name: "Open file" });
  await expect(open).toBeVisible();
  expect(files).toEqual([]);
  await open.click();
  await expect(content).toContainText("Sample file");
  const pdf = content.getByRole("document", { name: "Survey.pdf" });
  const canvas = pdf.locator("canvas").first();
  await expect(canvas).toBeVisible();
  await expect
    .poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.width))
    .toBeGreaterThan(300);
  await expect(content.getByTestId("pdf-pages")).toHaveText("2");
  await expect(content.locator("iframe,embed,object")).toHaveCount(0);
  await expect(reader.getByRole("button", { name: "Download" })).toHaveCount(0);
  for (const width of [1600, 900, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const toolbar = content.getByRole("toolbar", { name: "PDF" });
    await expect
      .poll(() => pdf.evaluate((el) => el.scrollWidth <= el.clientWidth))
      .toBe(true);
    await expect
      .poll(() =>
        pdf.evaluate((el) => {
          const sheet = el.querySelector("canvas")!.getBoundingClientRect();
          return (
            sheet.width > 0.8 * el.clientWidth &&
            sheet.left >= el.getBoundingClientRect().left &&
            sheet.right <= el.getBoundingClientRect().right
          );
        }),
      )
      .toBe(true);
    await expect
      .poll(() => toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth))
      .toBe(true);
    await expect(
      content.getByRole("button", { name: "Zoom in", exact: true }),
    ).toBeInViewport({ ratio: 1 });
  }
  await content.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect
    .poll(() => pdf.evaluate((el) => el.scrollWidth > el.clientWidth))
    .toBe(true);
  await content.getByRole("button", { name: /reset to fit width/i }).click();
  await expect
    .poll(() => pdf.evaluate((el) => el.scrollWidth <= el.clientWidth))
    .toBe(true);
  await pdf.focus();
  await page.keyboard.press("PageDown");
  await expect(content.getByTestId("pdf-current")).toHaveText("2");
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await expect(reader.getByRole("heading")).toHaveText("Survey.pdf");
  expect(files).toEqual(["/dev/sample.pdf"]);
});
