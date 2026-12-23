// Verifier (phase 3): the Foods screen at 375x812, unmatched foods shown as flagged (never
// 0 kcal), correcting a match, auth on every foods route, and input checks on the API.
// Works whatever earlier spec files left in the database.
// VERIFIER_SCREENSHOTS=verification/phase-3 saves the screens.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

test.describe.configure({ mode: "serial" });

async function phoneLayout(page: Page, name: string) {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, [role=button]")
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => ({ box: element.getBoundingClientRect(), html: element.outerHTML.slice(0, 100) }))
        .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
        .map(({ box, html }) => `${Math.round(box.width)}x${Math.round(box.height)} ${html}`),
    );
  expect(small, `${name}: tap targets under 44px`).toEqual([]);
  if (process.env.VERIFIER_SCREENSHOTS) {
    await page.screenshot({
      path: path.join(process.env.VERIFIER_SCREENSHOTS, `verifier-${name}.png`),
      scale: "css",
      fullPage: true,
    });
  }
}

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const rows = (page: Page, name: string) => page.getByRole("list", { name, exact: true }).getByRole("listitem");
async function emptyPantry(page: Page) {
  const { items } = await (await page.request.get("/api/pantry")).json();
  for (const item of items as { id: number }[]) await page.request.delete(`/api/pantry/${item.id}`);
}
const item = (name: string, grams: number | null = 100) => ({
  name,
  category: "produce",
  kind: "tracked",
  qty: 1,
  unit: "item",
  grams,
  status: "in",
  useBy: null,
});

test("no session: the foods page and every foods route and method are blocked", async ({ request }) => {
  for (const url of ["/api/foods", "/api/foods/match", "/api/foods/search", "/api/foods/1", "/api/foods/abc"]) {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      const response = await request.fetch(url, {
        method,
        data: method === "GET" ? undefined : { query: "kale", fdcId: 900001 },
        maxRedirects: 0,
      });
      expect(response.status(), `${method} ${url}`).toBe(401);
      expect(await response.text()).not.toMatch(/kcal|fdcId|Carrots/);
    }
  }
  for (const url of ["/foods", "/foods?x=1"]) {
    expect((await request.get(url, { maxRedirects: 0 })).status(), url).toBe(307);
    expect((await request.get(url, { maxRedirects: 0, headers: { RSC: "1" } })).status(), `${url} RSC`).toBe(307);
  }
  const forged = await request.get("/api/foods", { headers: { Cookie: "session=forged.value" } });
  expect(forged.status()).toBe(401);
});

test("Foods screen: unmatched foods are flagged (never 0 kcal), corrections stick", async ({ page }) => {
  await logIn(page);
  await emptyPantry(page);
  const added = await page.request.post("/api/pantry", {
    data: { source: "manual", items: [item("sweet potato"), item("broccoli"), item("dragon fruit powder"), item("tofu")] },
  });
  expect(added.ok()).toBe(true);

  await page.goto("/foods");
  await expect(page.getByRole("heading", { name: "Foods", exact: true })).toBeVisible();
  await phoneLayout(page, "foods-before-lookup");
  await button(page, "Look up 4 pantry foods").click();
  await expect(page.getByRole("button", { name: /Look up/ })).toHaveCount(0);

  const unmatched = rows(page, "Needs a match").filter({ hasText: "dragon fruit powder" });
  await expect(unmatched).toContainText("No match · left out of macros");
  await expect(unmatched).not.toContainText(/\b0 kcal/);
  await expect(rows(page, "Matched").filter({ hasText: "sweet potato" })).toContainText("Sweet potato, raw");
  await expect(rows(page, "Matched").filter({ hasText: "sweet potato" })).toContainText("86 kcal");
  await expect(rows(page, "Matched").filter({ hasText: "tofu" })).toContainText("144 kcal");
  await phoneLayout(page, "foods-list");

  // The API agrees: no values for the unmatched food, not zeros.
  const state = await (await page.request.get("/api/foods")).json();
  const dragon = state.foods.find((f: { name: string }) => f.name === "dragon fruit powder");
  expect(dragon).toMatchObject({ fdcId: null, per100g: null });

  // Correct the unmatched one.
  await page.getByRole("button", { name: /^dragon fruit powder/ }).click();
  await phoneLayout(page, "foods-editor");
  await page.getByLabel("Search for a different food").fill("banana");
  await button(page, "Search").click();
  const results = page.getByRole("list", { name: "Search results" }).getByRole("button");
  await expect(results.first()).toContainText("Banana, raw");
  await phoneLayout(page, "foods-search-results");
  await results.first().click();
  await button(page, "This is right").click();
  const fixed = rows(page, "Matched").filter({ hasText: "dragon fruit powder" });
  await expect(fixed).toContainText("Banana, raw");
  await expect(fixed).toContainText("Checked by you");

  // A search with no results says so.
  await page.getByRole("button", { name: /^broccoli/ }).click();
  await page.getByLabel("Search for a different food").fill("zzqx unobtainium");
  await button(page, "Search").click();
  await expect(page.getByText("No foods found. Try a simpler name.")).toBeVisible();
  await phoneLayout(page, "foods-no-results");
  await button(page, "Nothing fits").click();
  await expect(rows(page, "Needs a match").filter({ hasText: "broccoli" })).toContainText("left out of macros");

  await page.reload();
  await expect(rows(page, "Matched").filter({ hasText: "dragon fruit powder" })).toContainText("Checked by you");
  await expect(rows(page, "Needs a match").filter({ hasText: "broccoli" })).toContainText("Checked by you");
  await phoneLayout(page, "foods-after-corrections");
  await emptyPantry(page);
});

test("foods API: bad input is refused with 4xx, never a 500, and values come only from FDC", async ({ page }) => {
  await logIn(page);
  const { foods } = await (await page.request.get("/api/foods")).json();
  expect(foods.length).toBeGreaterThan(0);
  const id = foods[0].id;
  const before = JSON.stringify(foods[0]);
  const put = (target: string | number, data: unknown) => page.request.put(`/api/foods/${target}`, { data });
  const cases: [string, Promise<import("@playwright/test").APIResponse>][] = [
    ["negative fdcId", put(id, { fdcId: -1 })],
    ["fractional fdcId", put(id, { fdcId: 1.5 })],
    ["huge fdcId", put(id, { fdcId: 2 ** 40 })],
    ["string fdcId", put(id, { fdcId: "900001" })],
    ["client nutrients", put(id, { fdcId: 900001, per100g: { kcal: 0 } })],
    ["id 0", put(0, { fdcId: null })],
    ["id overflow", put("99999999999999", { fdcId: null })],
    ["unknown id", put(2147483000, { fdcId: null })],
    ["unknown food", put(id, { fdcId: 999 })],
    ["NUL search", page.request.post("/api/foods/search", { data: { query: "\u0000" } })],
    ["long search", page.request.post("/api/foods/search", { data: { query: "a".repeat(101) } })],
    ["punctuation-only search", page.request.post("/api/foods/search", { data: { query: "()\"*" } })],
    ["search extra field", page.request.post("/api/foods/search", { data: { query: "kale", x: 1 } })],
    ["not JSON", page.request.post("/api/foods/search", { data: "kale", headers: { "content-type": "text/plain" } })],
  ];
  for (const [label, pending] of cases) {
    const response = await pending;
    expect(response.status(), label).toBeGreaterThanOrEqual(400);
    expect(response.status(), label).toBeLessThan(500);
  }
  const after = (await (await page.request.get("/api/foods")).json()).foods.find((f: { id: number }) => f.id === id);
  expect(JSON.stringify(after)).toBe(before);
});
