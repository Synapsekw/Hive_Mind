import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 360, height: 740 },
  reducedMotion: "reduce",
});

for (const [path, action] of [
  ["/login", "Sign in"],
  ["/dev/join?state=continue", "Continue"],
  ["/dev/join", "Join"],
  ["/dev/join?state=password", "Save password"],
  ["/dev/consent", "Approve"],
] as const) {
  test(`${path} keeps the primary action in reach on a phone, without workspace navigation`, async ({
    page,
  }) => {
    await page.goto(path);
    await expect(page.getByRole("navigation")).toHaveCount(0);
    const button = page
      .getByRole("button", { name: action, exact: true })
      .first();
    await expect(button).toBeInViewport({ ratio: 1 });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
  });
}

test("the return address and granted permissions fit above the decision on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const host = `${"a".repeat(60)}.example.org`;
  await page.goto(`/dev/consent?app=${"A".repeat(70)}&host=${host}`);
  const address = page.getByTestId("returns-to");
  await expect(address).toContainText(host);
  // A clipped overflow can hide part of a long name while the page itself still fits.
  expect(await address.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  const permissions = page.getByText(/The app will read what you can read/);
  const approve = page.getByRole("button", { name: "Approve" });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  const summary = (await permissions.boundingBox())!;
  expect(summary.y + summary.height).toBeLessThanOrEqual(
    (await approve.boundingBox())!.y,
  );
  await page.getByRole("button", { name: "Deny" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Fixture: the app was told no.",
  );
});
