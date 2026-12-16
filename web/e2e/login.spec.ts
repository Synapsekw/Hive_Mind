import { expect, test, type Page } from "@playwright/test";
import { setLook } from "./look";

test.use({ viewport: { width: 1366, height: 768 } });

const LOOKS = [undefined, "abyss"] as const;

const radius = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => getComputedStyle(el).borderRadius);

const noScroll = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollHeight <=
        document.documentElement.clientHeight &&
      document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
  );

for (const look of LOOKS) {
  const name = look ?? "default look";

  test(`sign-in: fits 1366x768, glass card, 10px controls (${name})`, async ({
    page,
    context,
  }) => {
    if (look) await setLook(context, look);
    await page.goto("/login", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: "Hive Mind", exact: true }),
    ).toBeVisible();
    expect(await noScroll(page)).toBe(true);
    expect(await radius(page, 'input[type="email"]')).toBe("10px");
    expect(await radius(page, 'button[type="submit"]')).toBe("10px");
    const card = page.locator("main > div").first();
    expect(await card.evaluate((e) => getComputedStyle(e).borderRadius)).toBe(
      "16px",
    );
    expect((await card.boundingBox())!.width).toBeLessThanOrEqual(360);
  });

  test(`notice: fits 1366x768, message visible, Try again 10px (${name})`, async ({
    page,
    context,
  }) => {
    if (look) await setLook(context, look);
    await page.goto("/dev/notice", { waitUntil: "networkidle" });
    await expect(page.getByText("Couldn't load the hive.")).toBeVisible();
    expect(await noScroll(page)).toBe(true);
    const again = page.getByRole("link", { name: "Try again" });
    await expect(again).toBeVisible();
    expect(await again.evaluate((e) => getComputedStyle(e).borderRadius)).toBe(
      "10px",
    );
    // Reach the link by keyboard, so the ring is the :focus-visible one.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      if (await again.evaluate((e) => e === document.activeElement)) break;
    }
    await expect(again).toBeFocused();
    const o = await again.evaluate((e) => {
      const c = getComputedStyle(e);
      return [c.outlineStyle, c.outlineWidth];
    });
    expect(o[0]).not.toBe("none");
    expect(o[1]).not.toBe("0px");
  });
}

test("sign-in: Tab shows a visible outline on each field it reaches", async ({
  page,
}) => {
  await page.goto("/login", { waitUntil: "networkidle" });
  const outlined = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLInputElement;
      const c = getComputedStyle(el);
      return {
        tag: el.tagName,
        type: el.type,
        style: c.outlineStyle,
        width: c.outlineWidth,
      };
    });
  await page.keyboard.press("Tab");
  let f = await outlined();
  expect(f).toMatchObject({ tag: "INPUT", type: "email" });
  expect(f.style).not.toBe("none");
  expect(f.width).not.toBe("0px");
  await page.keyboard.type("colleague@example.org");
  await page.getByRole("button", { name: "Use a password" }).press("Enter");
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
  f = await outlined();
  expect(f).toMatchObject({ tag: "INPUT", type: "password" });
  expect(f.style).not.toBe("none");
  // The buttons are disabled, and skipped by Tab, when web/.env.local is absent; where the
  // project is configured the submit button comes next and shows the same ring.
  const submit = page.locator('button[type="submit"]');
  if (await submit.isEnabled()) {
    await page.keyboard.press("Tab");
    await expect(submit).toBeFocused();
    f = await outlined();
    expect(f.style).not.toBe("none");
    expect(f.width).not.toBe("0px");
  }
});

test("email is first and keeps the invited address through password recovery", async ({
  page,
}) => {
  await page.goto("/login?next=%2Fjoin", { waitUntil: "networkidle" });
  await expect(page.getByText(/invited address/)).toBeVisible();
  const email = page.getByLabel("Email", { exact: true });
  const link = page.getByRole("button", {
    name: "Email me a link",
    exact: true,
  });
  await expect(link).toHaveAttribute("type", "submit");
  const password = page.getByLabel("Password", { exact: true });
  await expect(password).toHaveCount(0);
  await email.fill("colleague@example.org");
  await page.getByRole("button", { name: "Use a password" }).click();
  await expect(password).toBeFocused();
  await password.fill("never-persist-this");
  await page.getByRole("button", { name: /Forgot/ }).click();
  await expect(link).toBeVisible();
  await expect(email).toHaveValue("colleague@example.org");
  await page.getByRole("button", { name: "Use a password" }).click();
  await expect(password).toHaveValue("");
});

test("an expired email opens with the recovery action in reach", async ({
  page,
}) => {
  await page.goto("/login?error=link&next=%2Fjoin");
  await expect(page.getByText(/expired|already used/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Email me a link" }),
  ).toBeInViewport();
});

test("the Mac app keeps password sign-in first because email links open in the browser", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      hiveDesktop: Object.fromEntries([
        ["version", 2],
        ...[
          "chooseFolder",
          "scan",
          "saveKey",
          "status",
          "syncNow",
          "confirmDeletes",
          "stop",
          "onStatus",
        ].map((key) => [key, () => {}]),
      ]),
    });
  });
  await page.goto("/login", { waitUntil: "networkidle" });
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await expect(page.getByText(/in your browser/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Email me a link" }),
  ).toHaveCount(0);
});

test("sending an email returns to invitations, with a retry after a failed delivery", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/auth/v1/otp**", async (route) => {
    requests.push(route.request().url());
    await route.fulfill(
      requests.length === 1
        ? { status: 429, json: { msg: "hidden server detail" } }
        : { json: {} },
    );
  });
  await page.goto("/login?next=%2Fjoin", { waitUntil: "networkidle" });
  const send = page.getByRole("button", {
    name: "Email me a link",
    exact: true,
  });
  test.skip(
    await send.isDisabled(),
    "No Supabase URL configured for browser sign-in",
  );
  await page.getByLabel("Email", { exact: true }).fill("friend@example.org");
  await send.click();
  await expect(page.getByRole("status")).toContainText(/try again/i);
  await send.click();
  await expect(
    page.getByRole("heading", { name: "Check your email" }),
  ).toBeVisible();
  await expect(page.getByText("friend@example.org")).toBeVisible();
  await expect(page.getByText(/same browser/)).toBeVisible();
  expect(new URL(requests[1]!).searchParams.get("redirect_to")).toBe(
    new URL(page.url()).origin + "/auth/confirm?next=%2Fjoin",
  );
  await page.getByRole("button", { name: "Change email" }).click();
  await expect(page.getByLabel("Email", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(
    "friend@example.org",
  );
});
