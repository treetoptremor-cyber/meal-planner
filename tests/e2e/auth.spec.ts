import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "./env";
import { logOut } from "./nav";

const logIn = async (page: Page, email = E2E_OWNER) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
};

/** Invariant 5: no sideways scrolling and tap targets of at least 44 px. */
async function checkPhoneLayout(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  for (const target of await page.locator("a, button, input, select, textarea").all()) {
    if (!(await target.isVisible())) continue;
    const box = (await target.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  // SCREENSHOTS_DIR=verification/phase-N npm run e2e saves the screens.
  if (process.env.SCREENSHOTS_DIR) {
    await page.screenshot({ path: path.join(process.env.SCREENSHOTS_DIR, `${name}.png`), scale: "css" });
  }
}

test("sends visitors without a session to the login page", async ({ page }) => {
  for (const url of ["/", "/anything", "/?x=1"]) {
    await page.goto(url);
    await expect(page).toHaveURL(/\/login$/);
  }
  await checkPhoneLayout(page, "login");
});

test("blocks API routes without a session", async ({ request }) => {
  expect((await request.get("/api/status")).status()).toBe(401);
  expect((await request.post("/api/auth/logout")).status()).toBe(401);
  expect((await request.get("/api/does-not-exist")).status()).toBe(401);
  const forged = await request.get("/api/status", { headers: { cookie: "mp_session=v3.1.9999999999.forged" } });
  expect(forged.status()).toBe(401);
  const page = await request.get("/", { maxRedirects: 0 });
  expect(page.status()).toBe(307);
  expect(await page.text()).not.toContain("Your week");
});

test("turns away an email with no account", async ({ page, context }) => {
  await logIn(page, "stranger@example.test");
  await expect(page.getByRole("alert").filter({ hasText: "New accounts are closed" })).toBeVisible();
  expect(await context.cookies()).toHaveLength(0);
  await checkPhoneLayout(page, "login-closed");
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("signs the owner in, stays signed in, and logs out", async ({ page, context }) => {
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  const [cookie] = await context.cookies();
  expect(cookie).toMatchObject({ name: "mp_session", httpOnly: true, sameSite: "Lax" });
  await checkPhoneLayout(page, "home");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  const status = await page.request.get("/api/status");
  expect(await status.json()).toEqual({
    database: "ok",
    adapters: { ai: "mock", nutrition: "mock", storage: "mock", fetcher: "mock", youtube: "mock" },
  });

  await logOut(page);
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});
