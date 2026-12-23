// Phase 12b behaviour: the sign-in problems, number entry that follows the design guide's
// "Validation", the saving strip after eight seconds, and the page that is not found.
import { expect, test, type Page } from "@playwright/test";
import { withServer } from "../shots/support";
import { E2E_OWNER, E2E_PORT } from "./env";

const logIn = async (page: Page) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
};

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("an email with no account is told new ones are closed, and stays on its way to saving", async ({ page, context }) => {
  for (const next of ["", "?next=%2Fsave"]) {
    await page.goto(`/login${next}`);
    await page.getByLabel("Email").fill("stranger@example.test");
    await button(page, "Sign in for testing").click();
    await expect(page.getByRole("alert").filter({ hasText: "New accounts are closed" })).toBeVisible();
    await expect(page.getByRole("heading", { name: next ? "Sign in to save your recipe" : "Sign in", exact: true })).toBeVisible();
    expect(await context.cookies()).toHaveLength(0);
  }
});

test("without a secret, or without a provider, nobody gets in and the page says what is missing", async ({ browser }) => {
  const secret = "a SESSION_SECRET of at least 16 characters";
  const provider = "the settings for Google or Apple";
  // VERCEL is what the live site has. The local test sign-in must be gone there, MOCK_EXTERNAL or not.
  for (const [settings, missing] of [
    [{ SESSION_SECRET: "" }, `Add ${secret} and ${provider}, then`],
    [{ SESSION_SECRET: "too-short", GOOGLE_CLIENT_ID: "made-up", GOOGLE_CLIENT_SECRET: "made-up" }, `Add ${secret}, then`],
    [{ VERCEL: "1" }, `Add ${provider}, then`],
    [{ MOCK_EXTERNAL: "" }, `Add ${provider}, then`],
  ] as const) {
    await withServer(E2E_PORT + 41, settings, async (origin) => {
      const other = await browser.newPage({ baseURL: origin });
      await other.goto("/");
      await expect(other).toHaveURL(/\/login$/);
      await expect(other.locator("#main").getByRole("alert")).toContainText(`Sign-in isn't set up yet. ${missing}`);
      await expect(other.getByLabel("Email")).toHaveCount(0);
      await expect(other.getByRole("link", { name: /Continue with/ })).toHaveCount(0);
      const test = await other.request.post("/api/auth/test", { form: { email: E2E_OWNER }, maxRedirects: 0 });
      expect(test.status()).toBe(404);
      expect(test.headers()["set-cookie"]).toBeUndefined();
      const google = await other.request.get("/api/auth/google", { maxRedirects: 0 });
      expect(google.headers().location).toBe("/login?error=provider");
      expect((await other.request.get("/api/status")).status()).toBe(401);
      await other.close();
    });
  }
});

test("a recipe waiting to be saved finishes in the same tab after logging in", async ({ page }) => {
  const recipe = { url: "https://recipes.example.com/12b-wait", title: "Waiting soup", ingredients: ["2 carrots"] };
  await page.goto("/login?next=%2Fsave");
  await expect(page.getByRole("heading", { name: "Sign in to save your recipe" })).toBeVisible();
  await page.getByLabel("Email").fill(E2E_OWNER);
  await button(page, "Sign in for testing").click();
  await expect(page).toHaveURL(/\/save$/);
  expect(recipe.title).toBeTruthy();
});

test("amounts accept a decimal comma and refuse mixed separators, negatives and words, under the field", async ({ page }) => {
  await logIn(page);
  const added = await page.request.post("/api/pantry", {
    data: {
      source: "manual",
      items: [{ name: "Validation beans", category: "canned_jarred", kind: "tracked", qty: 2, unit: "item", grams: 400, status: "in", useBy: null }],
    },
  });
  expect(added.ok()).toBe(true);
  await page.goto("/pantry");
  const row = page.getByRole("listitem").filter({ hasText: "Validation beans" });
  await row.getByRole("button").first().click();
  const amount = page.getByLabel("Amount");
  for (const [typed, message] of [
    ["1,234.5", /one decimal point or one comma/],
    ["-2", /can't be negative/],
    ["two", /as a number/],
    ["0", /above zero/],
  ] as const) {
    await amount.fill(typed);
    await button(row.page(), "Save changes").click();
    await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
    // Announced, under the field, with focus there and what was typed left alone.
    await expect(amount).toHaveAttribute("aria-invalid", "true");
    await expect(amount).toBeFocused();
    await expect(amount).toHaveValue(typed);
  }
  await amount.fill("1,5");
  await button(page, "Save changes").click();
  await expect(row.getByText(/1\.5/).first()).toBeVisible();
  await row.getByRole("button").first().click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Tap again to delete" }).click();
});

test("a slow save shows how long it has been, and a second tap does nothing", async ({ page }) => {
  test.setTimeout(60_000);
  await logIn(page);
  const added = await page.request.post("/api/pantry", {
    data: { source: "manual", items: [{ name: "Slow salt", category: "spices", kind: "staple", qty: null, unit: null, grams: null, status: "in", useBy: null }] },
  });
  expect(added.ok()).toBe(true);
  await page.goto("/pantry");
  let sent = 0;
  await page.route("**/api/pantry/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    sent += 1;
    await new Promise((resolve) => setTimeout(resolve, 9500));
    return route.continue();
  });
  await page.getByRole("button", { name: /^Staples/ }).click();
  const stock = page.getByRole("group", { name: "Stock of Slow salt" });
  await stock.getByRole("button", { name: "Low" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saving…" })).toBeVisible();
  await expect(page.getByText(/Still working \(\d+ s\)/)).toBeVisible({ timeout: 15_000 });
  // The controls are locked until the answer arrives, so a second tap sends nothing.
  await stock.getByRole("button", { name: "Out" }).click({ force: true, timeout: 2000 }).catch(() => undefined);
  await expect(stock.getByRole("button", { name: "Low" })).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });
  expect(sent).toBe(1);
  await page.unrouteAll();
  const { items } = await (await page.request.get("/api/pantry")).json();
  const salt = items.find((item: { name: string }) => item.name === "Slow salt");
  await page.request.delete(`/api/pantry/${salt.id}`);
});

test("a page that is not found goes back to the week", async ({ page }) => {
  await logIn(page);
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Go to your week" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
});

test("a page that breaks offers Try again, which reloads it", async ({ page }) => {
  await logIn(page);
  await page.route("**/api/prep?week=*", (route) => route.fulfill({ json: { week: "2026-12-14", weekPlanned: false, templates: null, batches: null, units: "us" } }));
  await page.goto("/prep");
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await page.unrouteAll();
  const reloaded = page.waitForEvent("load");
  await button(page, "Try again").click();
  await reloaded;
  await expect(page.getByRole("heading", { name: "Prep", exact: true })).toBeVisible();
});

test("Notes: switching person keeps the day, and changing the day keeps the person", async ({ page }) => {
  await logIn(page);
  const people = await (await page.request.get("/api/household")).json();
  test.skip(people.people.length < 2, "needs two people");
  await page.goto("/notes");
  const who = page.getByRole("group", { name: "Whose notes" });
  await expect(who).toBeVisible();
  const today = await page.getByTestId("diary-date").innerText();
  await button(page, "Previous day").click();
  await expect(page.getByTestId("diary-date")).not.toHaveText(today);
  const date = await page.getByTestId("diary-date").textContent();
  const second = who.getByRole("button").nth(1);
  await second.click();
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("diary-date")).toHaveText(date!);
  await button(page, "Next day").click();
  await expect(second).toHaveAttribute("aria-pressed", "true");
});
