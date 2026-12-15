// The zoomed-in map: from 180% in Rings the rail folds (held, not remembered), the seven panels
// come up under glass, and Fit or zooming out gives everything back. Also the side panel's new,
// smaller job, and the full-bleed canvas the camera fits into what the glass leaves free.
import { expect, test, type Page } from "@playwright/test";
import { dotPoint, settled } from "./mapPoint";

const open = async (page: Page, query = "") => {
  await page.goto(`/dev/map${query}`, { waitUntil: "networkidle" });
  await expect(page.getByRole("main", { name: "Hive map" })).toBeVisible();
  await settled(page);
};
const today = (page: Page) =>
  page.getByRole("button", { name: /^Today, \d+ notes? written or changed/ });
const panels = (page: Page) => page.getByRole("region", { name: "Activity" });
const zoomValue = (page: Page) => page.locator('[class*="zoomValue"]');
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Details" });
const root = (page: Page) => page.locator('div[class*="root"]:has(> main)');
const canvas = (page: Page) => page.locator("[data-map-canvas]");
const zoomPct = async (page: Page) =>
  Number.parseInt((await zoomValue(page).textContent()) ?? "0", 10);

/**
 * Waits until the zoomed-in screen has come to rest: the panels up, the rail's fold over, and
 * the camera still after the one glide that follows the new insets.
 */
async function atRestZoomedIn(page: Page) {
  await expect(root(page)).toHaveAttribute("data-zoomed", "", {
    timeout: 10_000,
  });
  await expect(panels(page)).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-folding", /.*/);
  await settled(page);
  // The glide that follows the new insets starts as the fold ends, a frame after the canvas may
  // have looked still: at rest means still at rest a moment later. (The zoom shown no longer
  // jumps during that glide, so it need not be compared.)
  await expect
    .poll(async () => {
      await page.waitForTimeout(150);
      return canvas(page).getAttribute("data-animating");
    })
    .toBeNull();
}

/** Presses Today and waits until the zoomed-in screen has come to rest. */
async function zoomIn(page: Page) {
  await today(page).click();
  await atRestZoomedIn(page);
}

test("zoomed out there are no panels; the Today button zooms in and shows seven", async ({
  page,
}) => {
  await open(page, "?inbox=2");
  await expect(panels(page)).toBeHidden();
  await expect(page.locator("#hv-panels")).toHaveAttribute("inert", "");
  await expect(today(page)).toHaveAttribute("aria-expanded", "false");
  await expect(today(page)).toHaveAttribute("aria-controls", "hv-panels");
  await zoomIn(page);
  await expect(panels(page)).not.toHaveAttribute("inert", /.*/);
  await expect(panels(page).getByRole("heading", { level: 3 })).toHaveText([
    "Recent writes",
    /^Agent writes/,
    /^By person/,
    /^Agents/,
    "Today",
    "Needs you",
    /^Freshness/,
  ]);
  // The Today button comes in on the busiest group at about 240%.
  const k = await zoomPct(page);
  expect(k).toBeGreaterThanOrEqual(180);
  expect(k).toBeLessThanOrEqual(240);
  await expect(today(page)).toHaveAttribute("aria-expanded", "true");
  // It came in on the busy group: the one whose notes are written to now (the hot rows of
  // Recent writes), which is also the accent-coloured one on the ring.
  const hotRow = panels(page).locator("li button[data-hot]").first();
  await expect(hotRow).toHaveAttribute("data-topic", /^\d+$/);
  await expect(root(page)).toHaveAttribute(
    "data-busy",
    (await hotRow.getAttribute("data-topic"))!,
  );
});

test("pressed again, the Today button fits the map and the panels go", async ({
  page,
}) => {
  await open(page);
  await zoomIn(page);
  await today(page).click();
  await expect(zoomValue(page)).toHaveText("100%");
  await expect(panels(page)).toBeHidden();
  await expect(root(page)).not.toHaveAttribute("data-zoomed", /.*/);
  await expect(today(page)).toHaveAttribute("aria-expanded", "false");
});

test("Fit zooms back out and the panels go", async ({ page }) => {
  await open(page);
  await zoomIn(page);
  await page.getByRole("button", { name: "Fit" }).click();
  await expect(zoomValue(page)).toHaveText("100%");
  await expect(panels(page)).toBeHidden();
  await expect(root(page)).not.toHaveAttribute("data-zoomed", /.*/);
});

test("the zoom control crosses the same line at 180%", async ({ page }) => {
  await open(page);
  const plus = page.getByRole("button", { name: "Zoom in" });
  const minus = page.getByRole("button", { name: "Zoom out" });
  await plus.click();
  await settled(page);
  await plus.click();
  await settled(page);
  await expect(zoomValue(page)).toHaveText("156%");
  await expect(panels(page)).toBeHidden();
  await expect(root(page)).not.toHaveAttribute("data-zoomed", /.*/);
  await plus.click();
  await expect(zoomValue(page)).toHaveText("195%");
  await expect(panels(page)).toBeVisible();
  await expect(root(page)).toHaveAttribute("data-zoomed", "");
  await settled(page);
  await minus.click();
  await expect(zoomValue(page)).toHaveText("156%");
  await expect(panels(page)).toBeHidden();
  await expect(root(page)).not.toHaveAttribute("data-zoomed", /.*/);
});

test("zooming in folds the rail and zooming out gives it back, without changing the cookie", async ({
  page,
  context,
}) => {
  await open(page);
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-rail", "open");
  const before = (await context.cookies()).find((c) => c.name === "hive-fold");
  await zoomIn(page);
  await expect(html).toHaveAttribute("data-rail", "shut");
  const during = (await context.cookies()).find((c) => c.name === "hive-fold");
  expect(during?.value).toBe(before?.value);
  expect(during?.value ?? "open.shut").toMatch(/^open\./);
  await page.getByRole("button", { name: "Fit" }).click();
  await expect(html).toHaveAttribute("data-rail", "open");
  const after = (await context.cookies()).find((c) => c.name === "hive-fold");
  expect(after?.value).toBe(before?.value);
});

test("in Timeline the Today button switches to Rings and zooms in", async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole("group", { name: "View" })
    .getByRole("button", { name: "Timeline" })
    .click();
  await expect(canvas(page)).toHaveAttribute("data-view", "timeline");
  await settled(page);
  await today(page).click();
  await expect(canvas(page)).toHaveAttribute("data-view", "rings");
  // The switch glides first, then the camera comes in on the busiest group.
  await atRestZoomedIn(page);
  expect(await zoomPct(page)).toBeGreaterThanOrEqual(180);
});

test("Today pressed while the switch to Timeline is still gliding still ends zoomed in", async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole("group", { name: "View" })
    .getByRole("button", { name: "Timeline" })
    .click();
  await today(page).click();
  await expect(canvas(page)).toHaveAttribute("data-view", "rings");
  await atRestZoomedIn(page);
  expect(await zoomPct(page)).toBeGreaterThanOrEqual(180);
});

test("a row of Recent writes selects its note", async ({ page }) => {
  await open(page);
  await zoomIn(page);
  const row = panels(page).locator("li button").first();
  const where = (await row.locator("span").nth(2).textContent()) ?? "";
  await row.click();
  const title = where.split(" / ").slice(1).join(" / ");
  expect(title.length).toBeGreaterThan(0);
  await expect(details(page).getByRole("heading", { level: 2 })).toHaveText(
    title,
  );
  // A pick zoomed in stays zoomed in.
  await settled(page);
  await expect(root(page)).toHaveAttribute("data-zoomed", "");
});

test("By person in the panels filters the map", async ({ page }) => {
  await open(page);
  const count = page
    .getByRole("main", { name: "Hive map" })
    .locator("[data-map-bar]")
    .getByRole("status");
  await expect(count).toHaveText(/^\d+ items$/);
  await zoomIn(page);
  const person = panels(page).getByRole("button", { name: /^Ahmed/ });
  await expect(person).toHaveAttribute("aria-pressed", "false");
  await person.click();
  await expect(person).toHaveAttribute("aria-pressed", "true");
  await expect(count).toHaveText(/^\d+ of \d+ shown$/);
  await person.click();
  await expect(count).toHaveText(/^\d+ items$/);
});

test("the side panel shows only the selected note", async ({ page }) => {
  await open(page);
  await page.keyboard.press("]");
  await expect(details(page)).toBeVisible();
  await expect(details(page)).toContainText(
    "Select a note to see its details.",
  );
  await expect(details(page).locator("svg[data-spark]")).toHaveCount(0);
  await expect(details(page).locator("[data-spark]")).toHaveCount(0);
  await expect(details(page)).not.toContainText("By person");
  await expect(details(page)).not.toContainText("Needs you");
  await expect(details(page).locator("[data-today]")).toHaveCount(0);
});

test("no panel and no strip says anything of a note the viewer cannot read", async ({
  page,
}) => {
  await open(page);
  await zoomIn(page);
  await expect(panels(page)).not.toContainText("Private");
  await expect(page.locator("[data-map-strip]")).not.toContainText("Private");
});

test("with no write history the feed and the grid say so", async ({ page }) => {
  // The real page with a database from before map_writes is the case; `?nowrites=1` gives the
  // dev page no write history.
  await open(page, "?nowrites=1");
  await zoomIn(page);
  await expect(panels(page).getByText("No write history yet.")).toHaveCount(2);
});

test("the canvas runs under the rail and the panels", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await open(page);
  await zoomIn(page);
  const box = async (sel: string) =>
    (await page.locator(sel).first().boundingBox())!;
  const c = await box("[data-map-canvas]");
  const rail = (await page
    .getByRole("complementary", { name: "Navigation" })
    .boundingBox())!;
  const pane = (await panels(page).boundingBox())!;
  const strip = await box("[data-map-strip]");
  expect(c.x).toBeLessThanOrEqual(rail.x);
  expect(c.y).toBeLessThanOrEqual(strip.y);
  expect(c.y + c.height).toBeGreaterThanOrEqual(pane.y + pane.height);
});

test("at 900 x 800 the panels sit in the flow below the map", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await open(page);
  await zoomIn(page);
  const stage = (await page.locator("[data-map-stage]").boundingBox())!;
  const pane = (await panels(page).boundingBox())!;
  expect(pane.y).toBeGreaterThanOrEqual(stage.y + stage.height - 0.5);
});

for (const key of ["-", "0", "Escape"]) {
  test(`pressing ${key} while a feed row has focus moves focus to the Today button`, async ({
    page,
  }) => {
    await open(page);
    await zoomIn(page);
    const row = panels(page).locator("li button").first();
    await row.focus();
    await expect(row).toBeFocused();
    // From 240% one "-" lands at 192%, still zoomed in: press until the line is crossed.
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press(key);
      await settled(page);
      if ((await root(page).getAttribute("data-zoomed")) === null) break;
      await expect(row).toBeFocused();
    }
    await expect(root(page)).not.toHaveAttribute("data-zoomed", /.*/, {
      timeout: 10_000,
    });
    // The panels go inert; focus must not fall to <body>.
    await expect(today(page)).toBeFocused();
  });
}

test("a By person button with focus hands it to the Today button when the panels go", async ({
  page,
}) => {
  await open(page);
  await zoomIn(page);
  const person = panels(page).getByRole("button", { name: /^Ahmed/ });
  await person.focus();
  // Focus previews the person on the map.
  await expect(canvas(page)).toHaveAttribute("data-preview", /^member:/);
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("-");
    await settled(page);
    if ((await root(page).getAttribute("data-zoomed")) === null) break;
  }
  await expect(root(page)).not.toHaveAttribute("data-zoomed", /.*/, {
    timeout: 10_000,
  });
  await expect(today(page)).toBeFocused();
  // The panels went inert and focus left them: the preview ended with it.
  await expect(canvas(page)).toHaveAttribute("data-preview", "");
});

test("switching into Rings from a Timeline zoomed past 180% does not flash the panels", async ({
  page,
}) => {
  await open(page);
  const html = page.locator("html");
  await page
    .getByRole("group", { name: "View" })
    .getByRole("button", { name: "Timeline" })
    .click();
  await expect(canvas(page)).toHaveAttribute("data-view", "timeline");
  await settled(page);
  const plus = page.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 5; i++) await plus.click();
  await settled(page);
  expect(await zoomPct(page)).toBeGreaterThanOrEqual(250);
  await expect(panels(page)).toBeHidden();
  const rail = await html.getAttribute("data-rail");
  // Watch the panels and the rail for 1.5 s after the switch.
  await page.evaluate(() => {
    const w = window as unknown as { __seen: string[] };
    w.__seen = [];
    const r = document.querySelector("#hv-panels")!;
    const t0 = performance.now();
    const tick = () => {
      const zoomed = r.closest("[data-zoomed]") !== null;
      const vis = getComputedStyle(r).visibility;
      const disp = getComputedStyle(r).display;
      w.__seen.push(
        `${zoomed ? "Z" : "-"}${r.hasAttribute("inert") ? "" : "live"}:${vis}:${disp}:${document.documentElement.dataset.rail}`,
      );
      if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page
    .getByRole("group", { name: "View" })
    .getByRole("button", { name: "Rings" })
    .click();
  await page.waitForTimeout(1600);
  const seen = await page.evaluate(
    () => (window as unknown as { __seen: string[] }).__seen,
  );
  expect(seen.length).toBeGreaterThan(10);
  for (const f of seen) {
    expect(f.startsWith("Z"), f).toBe(false);
    expect(f.includes("live"), f).toBe(false);
    expect(f.endsWith(`:${rail}`), f).toBe(true);
  }
  await expect(panels(page)).toBeHidden();
});

test("a pick made zoomed in keeps the zoom and only pans", async ({ page }) => {
  await open(page);
  await zoomIn(page);
  const before = await zoomPct(page);
  await panels(page).locator("li button").nth(1).click();
  await settled(page);
  expect(Math.abs((await zoomPct(page)) - before)).toBeLessThanOrEqual(1);
  // A keyboard pick too.
  const dot = page
    .locator('[data-map-dot][data-kind="note"]:not([data-locked])')
    .nth(5);
  await dot.focus();
  await page.keyboard.press("Enter");
  await expect(dot).toHaveAttribute("aria-pressed", "true");
  await settled(page);
  expect(Math.abs((await zoomPct(page)) - before)).toBeLessThanOrEqual(1);
  await expect(root(page)).toHaveAttribute("data-zoomed", "");
});

test("Fit while Today is still switching to Rings cancels the zoom", async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole("group", { name: "View" })
    .getByRole("button", { name: "Timeline" })
    .click();
  await settled(page);
  await today(page).click();
  await page.getByRole("button", { name: "Fit" }).click();
  await expect(canvas(page)).toHaveAttribute("data-view", "rings");
  await settled(page);
  await page.waitForTimeout(500);
  await settled(page);
  await expect(zoomValue(page)).toHaveText("100%");
  await expect(panels(page)).toBeHidden();
});

test.describe("with reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("the Today button still ends zoomed in", async ({ page }) => {
    await open(page);
    await zoomIn(page);
    expect(await zoomPct(page)).toBeGreaterThanOrEqual(180);
  });
  test("the Today button lands zoomed in, measured and at rest, without waiting for a fold", async ({
    page,
  }) => {
    // Wide enough that the bar's own layout does not change as the rail folds (below about
    // 1,700 px its filter group's flex-basis transition would end the fold mark by chance).
    await page.setViewportSize({ width: 1920, height: 1000 });
    await open(page);
    // The rail has no transition under reduced motion, so no fold mark may hold the measures
    // back: the panels are up, the insets measured and the canvas still well within 600 ms.
    await page.evaluate(() => {
      (window as unknown as { __t0: number }).__t0 = performance.now();
    });
    await today(page).click();
    const took = await page
      .waitForFunction(
        () => {
          const p = document.querySelector("#hv-panels");
          const c = document.querySelector("[data-map-canvas]");
          const r = p?.closest("[data-zoomed]") as HTMLElement | null;
          if (!p || !c || !r || p.hasAttribute("inert")) return false;
          if (document.documentElement.hasAttribute("data-folding"))
            return false;
          if (c.hasAttribute("data-animating")) return false;
          if (parseFloat(r.style.getPropertyValue("--inset-bottom")) <= 0)
            return false;
          return (
            performance.now() - (window as unknown as { __t0: number }).__t0
          );
        },
        null,
        { timeout: 5000, polling: "raf" },
      )
      .then((h) => h.jsonValue() as Promise<number>);
    expect(took).toBeLessThan(600);
    await expect(panels(page)).toBeVisible();
  });
});

test("a click on a note in Rings zoomed out frames it without crossing the line", async ({
  page,
}) => {
  await open(page);
  const dot = page
    .locator('[data-map-dot][data-kind="note"]:not([data-locked])')
    .first();
  const p = await dotPoint(page, dot);
  await page.mouse.click(p.x, p.y);
  await expect(dot).toHaveAttribute("aria-pressed", "true");
  await settled(page);
  expect(await zoomPct(page)).toBeLessThanOrEqual(160);
  await expect(root(page)).not.toHaveAttribute("data-zoomed", /.*/);
  await expect(panels(page)).toBeHidden();
});

test("the counter strip sits above the bar", async ({ page }) => {
  await open(page);
  const strip = (await page.locator("[data-map-strip]").boundingBox())!;
  const bar = (await page.locator("[data-map-bar]").boundingBox())!;
  expect(strip.y + strip.height).toBeLessThanOrEqual(bar.y + 0.5);
  await expect(page.locator("[data-map-strip]")).toContainText("Items");
});

/** The Group by button, named by its visible text, and choosing an entry from its menu. */
async function groupBy(page: Page, from: string, name: string) {
  await page
    .getByRole("button", { name: `Group by ${from}`, exact: true })
    .click();
  await page
    .getByRole("menu", { name: "Group by" })
    .getByRole("menuitemradio", { name, exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: `Group by ${name}`, exact: true }),
  ).toBeVisible();
}

const viewButton = (page: Page, name: string) =>
  page.getByRole("group", { name: "View" }).getByRole("button", { name });

test("Rings, Timeline and back before the glide lands, then a regroup: the map stays zoomed out", async ({
  page,
}) => {
  await open(page);
  await viewButton(page, "Timeline").click();
  await viewButton(page, "Rings").click();
  await expect(canvas(page)).toHaveAttribute("data-view", "rings");
  await settled(page);
  await groupBy(page, "Folder", "Category");
  await settled(page);
  await page.waitForTimeout(800);
  await settled(page);
  await expect(zoomValue(page)).toHaveText("100%");
  await expect(panels(page)).toBeHidden();
  await expect(root(page)).not.toHaveAttribute("data-zoomed", /.*/);
});

test("a wheel while Today is still switching to Rings cancels the zoom, and a regroup does not bring it back", async ({
  page,
}) => {
  await open(page);
  await viewButton(page, "Timeline").click();
  await settled(page);
  await today(page).click();
  // The person zooms by hand before the switch has landed: the pending zoom is theirs to drop.
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -60);
  await expect(canvas(page)).toHaveAttribute("data-view", "rings");
  await settled(page);
  await page.waitForTimeout(800);
  await settled(page);
  expect(await zoomPct(page)).toBeLessThan(180);
  await expect(panels(page)).toBeHidden();
  await groupBy(page, "Folder", "Category");
  await settled(page);
  await page.waitForTimeout(800);
  await settled(page);
  await expect(zoomValue(page)).toHaveText("100%");
  await expect(panels(page)).toBeHidden();
});

test("the zoom shown never runs past the Today button's zoom while the panels come up", async ({
  page,
}) => {
  await open(page);
  // Every frame from the click until rest: the canvas's data-k, the zoom the map reports.
  await page.evaluate(() => {
    const w = window as unknown as { __k: number[]; __stop: boolean };
    w.__k = [];
    w.__stop = false;
    const c = document.querySelector("[data-map-canvas]")!;
    const tick = () => {
      w.__k.push(Number(c.getAttribute("data-k")));
      if (!w.__stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await zoomIn(page);
  const ks = await page.evaluate(() => {
    const w = window as unknown as { __k: number[]; __stop: boolean };
    w.__stop = true;
    return w.__k;
  });
  expect(ks.length).toBeGreaterThan(30);
  expect(Math.max(...ks)).toBeLessThanOrEqual(2.45);
  expect(ks[ks.length - 1]).toBeGreaterThanOrEqual(1.8);
});

test("the Agents card in the held-shut rail opens the rail and its list, and leaves the cookie alone", async ({
  page,
  context,
}) => {
  await open(page);
  const html = page.locator("html");
  const cookie = async () =>
    (await context.cookies()).find((c) => c.name === "hive-fold")?.value;
  const before = await cookie();
  await zoomIn(page);
  await expect(html).toHaveAttribute("data-rail", "shut");
  const rail = page.getByRole("complementary", { name: "Navigation" });
  const card = rail.getByRole("button", { name: /^Agents, \d+ of \d+ live/ });
  await card.click();
  await expect(html).toHaveAttribute("data-rail", "open");
  await expect(card).toHaveAttribute("aria-expanded", "true");
  await expect(rail.getByText("Laptop", { exact: true })).toBeVisible();
  expect((await cookie())?.split(".")[0]).toBe(before?.split(".")[0]);
});

test.describe("below 700 px, where the Today button is not shown", () => {
  test.use({ viewport: { width: 600, height: 900 } });
  test("clearing a selection made from the keyboard keeps focus on the map", async ({
    page,
  }) => {
    await open(page);
    await expect(today(page)).toBeHidden();
    const dot = page
      .locator('[data-map-dot][data-kind="note"]:not([data-locked])')
      .first();
    await dot.focus();
    await page.keyboard.press("Enter");
    await expect(dot).toHaveAttribute("aria-pressed", "true");
    const clear = details(page).getByRole("button", {
      name: "Clear selection",
    });
    await clear.focus();
    await page.keyboard.press("Enter");
    await expect(dot).toHaveAttribute("aria-pressed", "false");
    await expect(clear).toHaveCount(0);
    const active = await page.evaluate(
      () =>
        `${document.activeElement?.tagName}:${document.activeElement?.getAttribute("aria-label") ?? ""}`,
    );
    expect(active).not.toMatch(/^BODY/);
    expect(active).toBe("MAIN:Hive map");
  });
  test("zooming out with focus in the panels keeps focus on the map", async ({
    page,
  }) => {
    await open(page);
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press("+");
      await settled(page);
    }
    await expect(root(page)).toHaveAttribute("data-zoomed", "", {
      timeout: 10_000,
    });
    const row = panels(page).locator("li button").first();
    await row.focus();
    await expect(row).toBeFocused();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("-");
      await settled(page);
      if ((await root(page).getAttribute("data-zoomed")) === null) break;
    }
    await expect(root(page)).not.toHaveAttribute("data-zoomed", /.*/);
    await expect(page.getByRole("main", { name: "Hive map" })).toBeFocused();
  });
});
