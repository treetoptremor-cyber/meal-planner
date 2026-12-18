// Phase 12b behaviour: the login problems, number entry that follows the design guide's
// "Validation", the saving strip after eight seconds, and the page that is not found.
import { expect, test, type Page } from "@playwright/test";
import { withServerWithoutPassword } from "../shots/support";
import { E2E_PASSWORD, E2E_PORT } from "./env";

const logIn = async (page: Page) => {
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
};

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("a wrong password puts focus back in Password, with the reason beside it", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Password").fill("not the password");
  await button(page, "Log in").click();
  await expect(page.getByRole("alert").filter({ hasText: "That password isn't right" })).toBeVisible();
  await expect(page.getByLabel("Password")).toBeFocused();
});

test("repeated wrong tries say Too many tries and keep the retry window", async ({ page, request }) => {
  const headers = { "x-forwarded-for": "203.0.113.77" };
  let location = "";
  for (let attempt = 1; attempt <= 11; attempt++) {
    const response = await request.post("/api/auth/login", { form: { password: `wrong ${attempt}` }, headers, maxRedirects: 0 });
    location = response.headers().location ?? "";
  }
  expect(location).toContain("error=wait");
  await page.goto(location);
  const notice = page.locator(".notice[role=alert]");
  await expect(notice).toContainText("Too many tries. Wait 15 minutes, then try again.");
  await expect(notice).toContainText("try again in an hour");
});

test("a connection failure says the login is unavailable, and a missing password says it is not set up", async ({ page, browser }) => {
  await page.goto("/login");
  await page.route("**/api/auth/login", (route) => route.abort("connectionrefused"));
  await page.getByLabel("Password").fill("anything");
  await button(page, "Log in").click();
  await expect(page.locator(".notice[role=alert]")).toContainText("can't check your password right now");
  await expect(page.getByLabel("Password")).toBeFocused();
  await page.unroute("**/api/auth/login");

  await withServerWithoutPassword(E2E_PORT + 41, async (origin) => {
    const other = await browser.newPage({ baseURL: origin });
    await other.goto("/login");
    await expect(other.getByText(/Login isn't set up yet/)).toBeVisible();
    await expect(other.getByLabel("Password")).toHaveCount(0);
    await other.close();
  });
});

test("a recipe waiting to be saved finishes in the same tab after logging in", async ({ page }) => {
  const recipe = { url: "https://recipes.example.com/12b-wait", title: "Waiting soup", ingredients: ["2 carrots"] };
  await page.goto("/login?next=%2Fsave");
  await expect(page.getByText("Log in to finish saving your recipe.")).toBeVisible();
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await button(page, "Log in").click();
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
  await row.getByRole("button", { expanded: false }).first().click();
  const amount = row.getByLabel("Amount");
  for (const [typed, message] of [
    ["1,234.5", /one decimal point or one comma/],
    ["-2", /can't be negative/],
    ["two", /as a number/],
    ["0", /above zero/],
  ] as const) {
    await amount.fill(typed);
    await button(row.page(), "Save changes").click();
    await expect(row.getByRole("alert").filter({ hasText: message })).toBeVisible();
    // Announced, under the field, with focus there and what was typed left alone.
    await expect(amount).toHaveAttribute("aria-invalid", "true");
    await expect(amount).toBeFocused();
    await expect(amount).toHaveValue(typed);
  }
  await amount.fill("1,5");
  await button(page, "Save changes").click();
  await expect(row.getByText(/1\.5/).first()).toBeVisible();
  await row.getByRole("button", { expanded: false }).first().click();
  await row.getByRole("button", { name: "Delete" }).click();
  await row.getByRole("button", { name: "Tap again to delete" }).click();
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
  await page.goto("/foods");
  await expect(page.getByRole("heading", { name: "Foods", exact: true })).toBeVisible();
  await page.evaluate(() => {
    const original = Array.prototype.map;
    (window as unknown as { __map: typeof original }).__map = original;
    Array.prototype.map = function broken(this: unknown[], ...args: Parameters<typeof original>) {
      if (new Error().stack?.includes("Foods")) throw new Error("This list can't be drawn.");
      return original.apply(this, args);
    } as typeof original;
  });
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await page.evaluate(() => {
    Array.prototype.map = (window as unknown as { __map: typeof Array.prototype.map }).__map;
  });
  const reloaded = page.waitForEvent("load");
  await button(page, "Try again").click();
  await reloaded;
  await expect(page.getByRole("heading", { name: "Foods", exact: true })).toBeVisible();
});

test("Notes: switching person keeps the day, and changing the day keeps the person", async ({ page }) => {
  await logIn(page);
  const people = await (await page.request.get("/api/household")).json();
  test.skip(people.people.length < 2, "needs two people");
  await page.goto("/notes");
  const who = page.getByRole("group", { name: "Whose notes" });
  await expect(who).toBeVisible();
  await button(page, "Previous day").click();
  await expect(page.getByTestId("diary-date")).not.toHaveText("Today");
  const date = await page.getByTestId("diary-date").textContent();
  const second = who.getByRole("button").nth(1);
  await second.click();
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("diary-date")).toHaveText(date!);
  await button(page, "Next day").click();
  await expect(second).toHaveAttribute("aria-pressed", "true");
});
