// Verifier (phase 4): the Library screen at 375x812, auth on every library route, and
// input checks on the library API. Works whatever earlier spec files left behind.
// VERIFIER_SCREENSHOTS=verification/phase-4 saves the screens.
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
const cards = (page: Page) => page.getByRole("list", { name: "Recipes" }).locator(":scope > li");
const card = (page: Page, title: string) => cards(page).filter({ hasText: title });
async function emptyLibrary(page: Page) {
  const { cards: saved } = await (await page.request.get("/api/library")).json();
  for (const entry of saved as { id: number }[]) await page.request.delete(`/api/library/${entry.id}`);
}

const SKILLET = "https://recipes.example.com/lemon-chickpea-skillet";
const TOFU = "https://blog.example.com/weeknight-tofu";
const VIDEO = "https://youtu.be/fixtureVid1";
const GONE = "https://blog.example.com/verifier-gone";

test("no session: the library page and every library route and method are blocked", async ({ request }) => {
  for (const url of ["/api/library", "/api/library/1", "/api/library/abc", "/api/library/1/read", "/api/library/1/nutrition"]) {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      const response = await request.fetch(url, {
        method,
        data: method === "GET" ? undefined : { links: SKILLET },
        maxRedirects: 0,
      });
      expect(response.status(), `${method} ${url}`).toBe(401);
      expect(await response.text()).not.toMatch(/sourceUrl|Chickpea|ingredients/);
    }
  }
  for (const url of ["/library", "/library?x=1"]) {
    expect((await request.get(url, { maxRedirects: 0 })).status(), url).toBe(307);
    expect((await request.get(url, { maxRedirects: 0, headers: { RSC: "1" } })).status(), `${url} RSC`).toBe(307);
  }
  expect((await request.get("/api/library", { headers: { Cookie: "session=forged.value" } })).status()).toBe(401);
});

test("Library screen: add 5 links, cards, blank card, filters, edit, delete", async ({ page }) => {
  await logIn(page);
  await emptyLibrary(page);
  await page.goto("/library");
  await expect(page.getByText("Your library is empty")).toBeVisible();
  await phoneLayout(page, "library-empty");

  await button(page, "Add recipes by link").click();
  await page.getByLabel("Add recipes by link").fill([SKILLET, TOFU, VIDEO, GONE, "file:///etc/passwd"].join("\n"));
  await button(page, "Add to library").click();
  const results = page.getByRole("list", { name: "Added links" });
  await expect(results).toContainText("file:///etc/passwd");
  await expect(results.getByRole("listitem")).toHaveCount(5);
  await phoneLayout(page, "library-added");
  await button(page, "Back to Library").click();
  await expect(cards(page)).toHaveCount(4);

  // JSON-LD card: fields, source link and per-serving amounts.
  const skillet = card(page, "Lemon Chickpea Skillet");
  await expect(skillet).toContainText("30 min");
  await expect(skillet).toContainText("Mediterranean");
  await skillet.getByRole("button", { name: /^Lemon Chickpea Skillet/ }).click();
  await expect(page.getByRole("link", { name: "Open the recipe" })).toHaveAttribute("href", SKILLET);
  await expect(page.getByRole("list", { name: "Ingredients" }).getByRole("listitem")).toHaveCount(4);
  await expect(page.locator("main")).toContainText("Per serving");
  await expect(page.locator("main")).not.toContainText("FIXTURE-STEP");
  await phoneLayout(page, "library-card-open");
  await button(page, "Back to Library").click();

  // AI-extracted card and video card.
  await expect(card(page, "Weeknight Tofu")).toBeVisible();
  const video = card(page, "Sheet Pan Sausage and Peppers");
  await expect(video).toContainText("Fixture Kitchen");
  await video.getByRole("button").first().click();
  await expect(page.getByRole("link", { name: "Watch the video" })).toHaveAttribute(
    "href",
    "https://www.youtube.com/watch?v=fixtureVid1",
  );

  // Filters.
  await button(page, "Back to Library").click();
  await button(page, "Meal · Cuisine · Time").click();
  await page.getByLabel("From").selectOption("youtube");
  await expect(cards(page)).toHaveCount(1);
  await page.getByLabel("From").selectOption("");
  await page.getByLabel("Time").selectOption({ index: 1 });
  await phoneLayout(page, "library-filtered");
  await page.getByLabel("Time").selectOption("");
  await page.getByLabel("Search").fill("broccoli");
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, "Weeknight Tofu")).toBeVisible();
  await page.getByLabel("Search").fill("");
  await expect(cards(page)).toHaveCount(4);

  // Blank card keeps the link and can be edited.
  const blank = cards(page).filter({ hasText: "Blank card" });
  await expect(blank).toHaveCount(1);
  await blank.getByRole("button").first().click();
  await expect(page.getByRole("link", { name: "Open the recipe" })).toHaveAttribute("href", GONE);
  await expect(page.locator("main")).toContainText("Couldn't read this link");
  await phoneLayout(page, "library-blank-open");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const editing = page;
  await editing.getByLabel("Title").fill("Verifier Oat Bake");
  await page.getByRole("button", { name: /^Ingredients for one serving/ }).click();
  await button(page, "Add ingredient").click();
  await editing.getByLabel("Ingredient 1 name").fill("rolled oats");
  await editing.getByLabel("Ingredient 1 amount").fill("80");
  await editing.getByLabel("Ingredient 1 unit").selectOption("g");
  await phoneLayout(page, "library-edit");
  await button(page, "Save card").click();
  await button(page, "Back to Library").click();
  const oat = card(page, "Verifier Oat Bake");
  await expect(oat).toBeVisible();
  await expect(oat).not.toContainText("Blank card");
  await page.reload();
  await oat.getByRole("button").first().click();
  await expect(page.getByRole("link", { name: "Open the recipe" })).toHaveAttribute("href", GONE);

  // Delete.
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Tap again to delete" }).click();
  await expect(cards(page)).toHaveCount(3);
  await page.reload();
  await expect(cards(page)).toHaveCount(3);
  await phoneLayout(page, "library-after-delete");
  await emptyLibrary(page);
});

test("library API: bad input is refused with 4xx, never a 500", async ({ page }) => {
  await logIn(page);
  await emptyLibrary(page);
  const added = await page.request.post("/api/library", { data: { links: SKILLET } });
  expect(added.status()).toBe(200);
  const { cards: saved } = await added.json();
  const id = saved[0].id as number;
  const good = { ...saved[0] };
  const draft = {
    title: good.title,
    summary: good.summary,
    creator: good.creator,
    cuisine: good.cuisine,
    tags: good.tags,
    cookMinutes: good.cookMinutes,
    mealTypes: good.mealTypes,
    note: good.note,
    ingredients: good.ingredients,
  };

  const bad: [string, string, unknown][] = [
    ["POST", "/api/library", {}],
    ["POST", "/api/library", { links: 5 }],
    ["POST", "/api/library", { links: "x".repeat(9000) }],
    ["POST", "/api/library", { links: SKILLET, extra: 1 }],
    ["POST", "/api/library", { links: "no links here" }],
    ["POST", "/api/library", { links: Array(6).fill(0).map((_, i) => `https://a.example.com/${i}`).join(" ") }],
    ["PUT", `/api/library/${id}`, { ...draft, title: "" }],
    ["PUT", `/api/library/${id}`, { ...draft, note: "Preheat the oven to 200 degrees. Bake for 20 minutes." }],
    ["PUT", `/api/library/${id}`, { ...draft, summary: "One. Two. Three." }],
    ["PUT", `/api/library/${id}`, { ...draft, cookMinutes: -5 }],
    ["PUT", `/api/library/${id}`, { ...draft, ingredients: [{ name: "x", qty: -1, unit: "g", grams: null }] }],
    ["PUT", `/api/library/${id}`, { ...draft, sourceUrl: "http://169.254.169.254/" }],
    ["PUT", `/api/library/${id}`, { ...draft, title: "a\u0000b" }],
    ["PUT", "/api/library/0", draft],
    ["PUT", "/api/library/abc", draft],
    ["PUT", "/api/library/99999999999", draft],
    ["PUT", "/api/library/424242", draft],
    ["DELETE", "/api/library/424242", undefined],
    ["POST", "/api/library/424242/read", undefined],
    ["POST", `/api/library/${id}/read`, undefined],
  ];
  for (const [method, url, data] of bad) {
    const response = await page.request.fetch(url, { method, data });
    expect(response.status(), `${method} ${url} ${JSON.stringify(data)?.slice(0, 60)}`).toBeGreaterThanOrEqual(400);
    expect(response.status(), `${method} ${url}`).toBeLessThan(500);
  }
  const nonJson = await page.request.fetch("/api/library", {
    method: "POST",
    headers: { "content-type": "application/json" },
    data: "{not json",
  });
  expect(nonJson.status()).toBeGreaterThanOrEqual(400);
  expect(nonJson.status()).toBeLessThan(500);
  // The stored card is unchanged and still points at its link.
  const after = (await (await page.request.get("/api/library")).json()).cards;
  expect(after).toHaveLength(1);
  expect(after[0]).toMatchObject({ title: good.title, sourceUrl: SKILLET, note: good.note });
  // Refused addresses through the API.
  const refused = await page.request.post("/api/library", {
    data: { links: "file:///etc/passwd http://localhost:3100/api/library 169.254.169.254 https://big.example.com/huge" },
  });
  expect(refused.status()).toBe(200);
  const body = await refused.json();
  expect(body.results.map((r: { status: string }) => r.status)).toEqual(["rejected", "rejected", "rejected", "rejected"]);
  expect(body.cards).toHaveLength(1);
  await emptyLibrary(page);
});
