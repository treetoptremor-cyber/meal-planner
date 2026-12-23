import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "./env";
import { goTo } from "./nav";

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

/** Invariant 5: no sideways scrolling and tap targets of at least 44 px. */
async function checkPhoneLayout(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page.locator("a, button, input, select, textarea").evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({ box: element.getBoundingClientRect(), text: element.outerHTML.slice(0, 120) }))
      .filter(({ box }) => box.width < 43.9 || box.height < 43.9)
      .map(({ text }) => text),
  );
  expect(small, `${name}: small tap targets`).toEqual([]);
  if (process.env.SCREENSHOTS_DIR) {
    await page.screenshot({
      path: path.join(process.env.SCREENSHOTS_DIR, `${name}.png`),
      scale: "css",
      fullPage: true,
    });
  }
}

const rows = (page: Page, name: string) => page.getByRole("list", { name, exact: true }).getByRole("listitem");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

test("the foods page and API routes need a session", async ({ request }) => {
  for (const [method, url] of [
    ["GET", "/api/foods"],
    ["POST", "/api/foods/match"],
    ["POST", "/api/foods/search"],
    ["PUT", "/api/foods/1"],
  ]) {
    const response = await request.fetch(url, { method, data: { query: "kale", fdcId: null }, maxRedirects: 0 });
    expect(response.status(), `${method} ${url}`).toBe(401);
  }
  expect((await request.get("/foods", { maxRedirects: 0 })).status()).toBe(307);
});

test("look up pantry foods, see each match and correct it", async ({ page }) => {
  await logIn(page);
  const item = (name: string) => ({
    name,
    category: "produce",
    kind: "tracked",
    qty: 1,
    unit: "item",
    grams: 100,
    status: "in",
    useBy: null,
  });
  const added = await page.request.post("/api/pantry", {
    data: { source: "manual", items: ["carrots", "kale", "chicken breast", "gochujang"].map(item) },
  });
  expect(added.ok()).toBe(true);

  await goTo(page, "Foods");
  await expect(page.getByRole("heading", { name: "Foods", exact: true })).toBeVisible();
  await expect(page.getByText("example values")).toBeVisible();
  await button(page, "Look up 4 pantry foods").click();

  await expect(rows(page, "Needs a match")).toHaveCount(1);
  await expect(rows(page, "Needs a match")).toContainText("gochujang");
  await expect(rows(page, "Needs a match")).toContainText("left out of macros");
  await expect(rows(page, "Matched")).toHaveCount(3);
  await expect(rows(page, "Matched").filter({ hasText: "carrots" })).toContainText("Carrots, raw");
  await expect(rows(page, "Matched").filter({ hasText: "chicken breast" })).toContainText("106 kcal");
  await expect(page.getByRole("button", { name: /Look up/ })).toHaveCount(0);
  await checkPhoneLayout(page, "foods-1-list");

  // Correct the one with no match.
  await page.getByRole("button", { name: /^gochujang/ }).click();
  await page.getByLabel("Search for a different food").fill("black beans");
  await button(page, "Search").click();
  const results = page.getByRole("list", { name: "Search results" }).getByRole("button");
  await expect(results.first()).toContainText("Beans, black, canned");
  await checkPhoneLayout(page, "foods-2-search");
  await results.first().click();
  await expect(page.getByRole("heading", { name: "Beans, black, canned" })).toBeVisible();
  await button(page, "This is right").click();
  await expect(rows(page, "Needs a match")).toHaveCount(0);
  const corrected = rows(page, "Matched").filter({ hasText: "gochujang" });
  await expect(corrected).toContainText("Beans, black, canned");
  await expect(corrected).toContainText("Checked by you");

  await page.reload();
  await expect(corrected).toContainText("Checked by you");

  // Confirm one match, and reject another.
  await page.getByRole("button", { name: /^kale/ }).click();
  await button(page, "This is right").click();
  await expect(rows(page, "Matched").filter({ hasText: "kale" })).toContainText("Checked by you");
  await page.getByRole("button", { name: /^carrots/ }).click();
  await button(page, "All nutrients per 100 g").click();
  const nutrientList = page.getByRole("list", { name: /Nutrients in carrots/i });
  await expect(nutrientList).toContainText("Calories");
  await expect(nutrientList).not.toContainText(/Nutrient [0-9]/);
  await button(page, "Back to match").click();
  await button(page, "Nothing fits").click();
  await expect(rows(page, "Needs a match")).toContainText("carrots");
  await checkPhoneLayout(page, "foods-3-corrected");

  // The server takes values from FoodData Central only, and checks its input.
  const { foods } = await (await page.request.get("/api/foods")).json();
  const id = foods[0].id;
  expect((await page.request.put(`/api/foods/${id}`, { data: { fdcId: 12345 } })).status()).toBe(404);
  expect((await page.request.put(`/api/foods/${id}`, { data: { fdcId: 900001, nutrients: {} } })).status()).toBe(400);
  expect((await page.request.put("/api/foods/abc", { data: { fdcId: null } })).status()).toBe(400);
  expect((await page.request.post("/api/foods/search", { data: { query: "" } })).status()).toBe(400);

  const pantry = await (await page.request.get("/api/pantry")).json();
  for (const entry of pantry.items) await page.request.delete(`/api/pantry/${entry.id}`);
});
