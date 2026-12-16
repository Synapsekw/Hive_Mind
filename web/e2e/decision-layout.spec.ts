import { expect, test } from "@playwright/test";

test("the Inbox separates the waiting list from the decision and keeps both in view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1360, height: 800 });
  await page.goto("/dev/inbox", { waitUntil: "networkidle" });
  const list = page.getByRole("listbox", { name: "Waiting for you" });
  const detail = page.getByRole("region", { name: /^Link / });
  const queue = (await list.boundingBox())!;
  const pane = (await detail.boundingBox())!;
  expect(pane.x - (queue.x + queue.width)).toBeGreaterThanOrEqual(12);
  await expect(
    detail.getByRole("button", { name: "Accept link" }),
  ).toBeInViewport({ ratio: 1 });
  await list.getByRole("option").first().press("End");
  await expect(page.getByRole("button", { name: "Release" })).toBeInViewport({
    ratio: 1,
  });
});

test("at phone width both sides of a proposed link get the full reading width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/dev/inbox", { waitUntil: "networkidle" });
  await page.getByRole("option").first().press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: /^Inbox/ }),
  ).toHaveCount(1);
  const mine = (await page
    .getByText("Your note", { exact: true })
    .boundingBox())!;
  const theirs = (await page
    .getByText("Ahmed's note", { exact: true })
    .boundingBox())!;
  expect(theirs.y).toBeGreaterThan(mine.y + mine.height);
  expect(theirs.x).toBeCloseTo(mine.x, 0);
  const accept = page.getByRole("button", { name: "Accept link" });
  await accept.scrollIntoViewIfNeeded();
  await expect(accept).toBeInViewport({ ratio: 1 });
  await accept.press("Escape");
  await expect(page.getByRole("option").first()).toBeFocused();
});

test("phone Settings keeps the sections, a row menu and the connection form in reach", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/dev/settings", { waitUntil: "networkidle" });
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveCount(6);
  for (const tab of await tabs.all()) {
    await expect(tab).toBeInViewport({ ratio: 1 });
    expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(36);
  }
  await tabs.first().press("End");
  await expect(tabs.last()).toBeFocused();
  await tabs.last().press("Home");
  const agents = page.getByRole("tabpanel", { name: /^Agents/ });
  await agents.getByRole("button", { name: "Actions for Claude Code" }).click();
  const item = agents.getByRole("button", { name: /^Revoke/ });
  await expect(item).toBeInViewport({ ratio: 1 });
  await item.press("Escape");
  await agents.getByRole("button", { name: "Connect an agent" }).click();
  const form = page.getByRole("dialog");
  await expect(form).toBeInViewport({ ratio: 1 });
  expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const cancel = form.getByRole("button", { name: "Cancel" });
  await cancel.scrollIntoViewIfNeeded();
  await expect(cancel).toBeInViewport({ ratio: 1 });
});

test("a long Topics list on a phone keeps the dialog and its save action within the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/dev/settings?tab=topics&many=1", {
    waitUntil: "networkidle",
  });
  await page.getByRole("button", { name: "Find topics in my notes" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /^Vendors/ }).click();
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await expect(
    dialog.getByRole("button", { name: "Save 40 topics" }),
  ).toBeInViewport({ ratio: 1 });
});
