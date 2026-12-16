import { expect, test, type Page } from "@playwright/test";

// The viewer over the dev gallery's vault files (?vault=1): a web page in a sandboxed frame, a
// video, and an Office file with and without a PDF copy. The samples are web/public/dev.
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const card = (page: Page, name: string) =>
  page
    .getByRole("main", { name: "Gallery" })
    .getByRole("button", { name: new RegExp(`^${escaped(name)}`) });

async function open(page: Page) {
  page.on("dialog", (d) => {
    throw new Error(`unexpected dialog: ${d.message()}`);
  });
  await page.goto("/dev/gallery?vault=1", { waitUntil: "networkidle" });
  await expect(page.getByRole("main", { name: "Gallery" })).toBeVisible();
}
async function view(page: Page, name: string) {
  await card(page, name).click();
  await card(page, name).press("Enter");
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("a web page runs its scripts in a frame that cannot reach the app", async ({
  page,
  context,
  baseURL,
}) => {
  await context.addCookies([
    { name: "probe", value: "app-secret", url: baseURL! },
  ]);
  await open(page);
  const title = await page.title();
  const dialog = await view(page, "Aldar pitch.html");
  const frame = dialog.locator("iframe");
  await expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  await expect(frame).not.toHaveAttribute("src", /.+/);
  const inside = dialog.frameLocator("iframe");
  await expect(inside.locator("#slide")).toHaveText("Slide 2"); // its script ran
  await expect(inside.locator("body")).toHaveAttribute(
    "data-result",
    "parent:blocked,cookie:blocked,storage:blocked",
  );
  expect(await page.title()).toBe(title);
  await expect(
    dialog.getByRole("button", { name: "Full screen" }),
  ).toBeVisible();
});

test("a deck with a bundled copy opens the copy in the same frame", async ({
  page,
}) => {
  await open(page);
  const dialog = await view(page, "Aldar deck.html");
  await expect(dialog.locator("iframe")).toHaveAttribute(
    "sandbox",
    "allow-scripts",
  );
  const asked = await page.evaluate(() =>
    (
      (
        window as unknown as {
          __galleryCalls?: { name: string; args: unknown[] }[];
        }
      ).__galleryCalls ?? []
    )
      .filter((c) => c.name === "openFile")
      .map((c) => c.args[0]),
  );
  // One file asked for (dev mode runs the effect twice, so not a count of one).
  expect(asked.length).toBeGreaterThan(0);
  expect(new Set(asked).size).toBe(1);
  await expect(dialog.frameLocator("iframe").locator("#slide")).toHaveText(
    "Slide 2",
  );
});

test("a video plays from its link", async ({ page }) => {
  await open(page);
  const dialog = await view(page, "Site walk.mp4");
  const video = dialog.locator("video");
  await expect(video).toHaveAttribute("controls", "");
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    await v.play();
  });
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
});

test("an Office file with a PDF copy opens as that PDF; one without opens no viewer", async ({
  page,
}) => {
  await open(page);
  const dialog = await view(page, "Aldar proposal.pptx");
  await expect(
    dialog.getByRole("navigation", { name: "Pages" }),
  ).toHaveAttribute("data-pages", "2");
  await expect(dialog.locator("iframe, embed, object")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await card(page, "Scope of work.docx").click();
  await card(page, "Scope of work.docx").press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a sound plays from its link", async ({ page }) => {
  await open(page);
  const dialog = await view(page, "Client call.m4a");
  const audio = dialog.locator("audio");
  await expect(audio).toHaveAttribute("controls", "");
  await audio.evaluate(async (a: HTMLAudioElement) => {
    a.muted = true;
    await a.play();
  });
  await expect
    .poll(() => audio.evaluate((a: HTMLAudioElement) => a.currentTime))
    .toBeGreaterThan(0);
});

test("a video the browser cannot play falls back to its tile and Download", async ({
  page,
}) => {
  // Stand in for a .mov (HEVC/ProRes) the browser cannot decode: the sample answers garbage.
  await page.route("**/dev/sample.webm", (route) =>
    route.fulfill({
      status: 200,
      contentType: "video/webm",
      body: "not a video",
    }),
  );
  await open(page);
  const dialog = await view(page, "Site walk.mp4");
  await expect(dialog.locator("video")).toHaveCount(0);
  await expect(dialog.getByRole("status")).toContainText("Download to open it");
  await expect(
    dialog.getByRole("button", { name: "Download" }).last(),
  ).toBeVisible();
});

test("a page too big to fetch shows Too big to preview with Download", async ({
  page,
}) => {
  await page.route("**/dev/sample-page.html", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      headers: { "content-length": String(61 * 1024 * 1024) },
      body: "<p>x</p>",
    }),
  );
  await open(page);
  const dialog = await view(page, "Aldar pitch.html");
  await expect(dialog.locator("iframe")).toHaveCount(0);
  await expect(dialog.getByRole("status")).toHaveText(
    "Too big to preview. Download to open it.",
  );
});

test("a video still plays when its link says to save it", async ({ page }) => {
  // The server's media link carries the download disposition; a media element ignores it.
  await page.route("**/dev/sample.webm", async (route) => {
    const res = await route.fetch();
    await route.fulfill({
      response: res,
      headers: {
        ...res.headers(),
        "content-disposition": 'attachment; filename="Site walk.mp4"',
      },
    });
  });
  await open(page);
  const dialog = await view(page, "Site walk.mp4");
  const video = dialog.locator("video");
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    await v.play();
  });
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
});

test("a video whose link expires mid-play gets a fresh link and resumes where it was", async ({
  page,
}) => {
  await open(page);
  const dialog = await view(page, "Site walk.mp4");
  const video = dialog.locator("video");
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThan(0);
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.currentTime = 1.2;
    await new Promise((done) =>
      v.addEventListener("seeked", done, { once: true }),
    );
  });
  const opened = () =>
    page.evaluate(
      () =>
        (
          (window as unknown as { __galleryCalls?: { name: string }[] })
            .__galleryCalls ?? []
        ).filter((c) => c.name === "openFile").length,
    );
  const before = await opened();
  // Stand in for the expired link: the element reports an error after it had loaded.
  await video.evaluate((v: HTMLVideoElement) =>
    v.dispatchEvent(new Event("error")),
  );
  await expect.poll(opened).toBe(before + 1);
  await expect(video).toHaveCount(1);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeCloseTo(1.2, 1);
  await expect(dialog.getByRole("status")).toHaveCount(0);
});
