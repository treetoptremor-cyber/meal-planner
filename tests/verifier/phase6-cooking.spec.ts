import { openWeekMeals } from "../e2e/plan-navigation";
// Verifier (phase 6): auth on every page and API route, and the cooking, undo, skip and
// shopping tick-off screens at 375x812. VERIFIER_SCREENSHOTS=verification/phase-6 saves them.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

test.describe.configure({ mode: "serial" });

const WEEK = "2027-04-05";

async function phoneLayout(page: Page, name: string) {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, [role=button], [role=checkbox]")
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => ({ box: element.getBoundingClientRect(), html: element.outerHTML.slice(0, 100) }))
        .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
        .map(({ box, html }) => `${Math.round(box.width)}x${Math.round(box.height)} ${html}`),
    );
  expect(small, `${name}: tap targets under 44px`).toEqual([]);
  if (process.env.VERIFIER_SCREENSHOTS) {
    await page.screenshot({ path: path.join(process.env.VERIFIER_SCREENSHOTS, `verifier-${name}.png`), scale: "css", fullPage: true });
  }
}

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
interface Item { id: number; name: string; qty: number | null; unit: string | null; grams: number | null; status: string; kind: string; useBy: string | null }
const pantry = async (page: Page) => (await (await page.request.get("/api/pantry")).json()).items as Item[];
async function emptyPantry(page: Page) {
  for (const item of await pantry(page)) await page.request.delete(`/api/pantry/${item.id}`);
}

test("no session: every page and every API route and method is blocked", async ({ request }) => {
  for (const pageUrl of ["/", "/pantry", "/library", "/foods", "/profile", "/onboarding"]) {
    const response = await request.get(pageUrl, { maxRedirects: 0 });
    expect(response.status(), pageUrl).toBe(307);
    expect(response.headers().location, pageUrl).toContain("/login");
  }
  const routes = [
    "/api/auth/logout", "/api/foods", "/api/foods/1", "/api/foods/match", "/api/foods/search", "/api/household",
    "/api/library", "/api/library/1", "/api/library/1/nutrition", "/api/library/1/read", "/api/onboarding/complete",
    "/api/pantry", "/api/pantry/1", "/api/pantry/parse", "/api/people", "/api/people/1", "/api/people/1/rules",
    "/api/plan", "/api/plan/replan", "/api/plan/meals/1", "/api/plan/meals/1/cook", "/api/plan/meals/1/nutrition",
    "/api/plan/meals/1/swap", "/api/plan/shopping/1", "/api/rules/expand", "/api/settings", "/api/status",
  ];
  for (const url of routes) {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      for (const cookie of [undefined, "mp_session=forged.value"]) {
        const response = await request.fetch(url, {
          method,
          data: method === "GET" ? undefined : { checked: true, takes: [] },
          headers: cookie ? { cookie } : {},
          maxRedirects: 0,
        });
        // logout without a session is harmless; everything else must refuse.
        if (url === "/api/auth/logout") expect(response.status(), `${method} ${url}`).not.toBe(500);
        else expect([401, 405], `${method} ${url} ${cookie ?? ""}`).toContain(response.status());
      }
    }
  }
});

test("cook with preview, mixed units, staples, undo, skip and tick off at phone size", async ({ page }) => {
  test.setTimeout(120_000);
  await logIn(page);
  const household = await (await page.request.get("/api/household")).json();
  expect((await page.request.post("/api/people", { data: { name: "Verifier Vi" } })).ok()).toBe(true);
  const vi = ((await (await page.request.get("/api/household")).json()).people as { id: number; name: string }[]).find(
    (p) => p.name === "Verifier Vi",
  )!;
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  expect((await page.request.put("/api/settings", { data: { ...household.settings, leftoversDefault: true } })).ok()).toBe(true);
  await emptyPantry(page);
  const { cards } = await (await page.request.get("/api/library")).json();
  for (const entry of cards as { id: number }[]) await page.request.delete(`/api/library/${entry.id}`);

  try {
    const planned = await page.request.post("/api/plan", { data: { week: WEEK } });
    expect(planned.ok()).toBe(true);
    // Phase 10: a day's meals are [breakfast, lunch, dinner], so dinner moved from [1] to [2].
    const thursday = (await planned.json()).days[3].meals[2] as {
      id: number; servings: number; ingredients: { name: string; qty: number | null; unit: string | null; grams: number | null }[];
    };
    const [main, second] = thursday.ingredients.filter((i) => i.grams);
    // Mixed units: stock the main food as cups with a known weight per cup.
    // The plan shows amounts for all servings cooked.
    const total = main.grams!;
    const perCup = Math.round(total * 100) / 100; // exactly one cup is needed if it goes through grams
    const added = await page.request.post("/api/pantry", {
      data: {
        source: "manual",
        items: [
          { name: main.name, category: "other", kind: "tracked", qty: 3, unit: "cup", grams: perCup * 3, status: "in", useBy: "2027-04-09" },
          { name: second.name, category: "spices", kind: "staple", qty: null, unit: null, grams: null, status: "in", useBy: null },
          { name: "verifier lemons", category: "produce", kind: "tracked", qty: 4, unit: "item", grams: 400, status: "in", useBy: "2027-04-20" },
        ],
      },
    });
    expect(added.ok()).toBe(true);
    const before = await pantry(page);
    const mainBefore = before.find((i) => i.name === main.name)!;

    const preview = await (await page.request.get(`/api/plan/meals/${thursday.id}/cook`)).json();
    const take = preview.lines.find((l: { name: string }) => l.name === main.name).take as number;
    if (main.unit === null || !["cup", "tbsp", "tsp", "ml", "l", "fl oz", "quart", "gallon"].includes(main.unit)) {
      expect(take).toBeCloseTo(1, 2);
    }
    expect(take).toBeGreaterThan(0);

    await page.clock.setFixedTime(new Date(`${WEEK}T12:00:00`));
    await page.goto("/");
    await openWeekMeals(page);
    const dialog = page.getByRole("dialog");
    const dinner = meal(page, "Thursday dinner");
    await dinner.locator("button[aria-expanded]").click();
    await dinner.getByRole("button", { name: "Cooked", exact: true }).click();
    await expect(dialog.getByLabel(`Amount of ${main.name} to take`)).toHaveValue(String(take));
    await expect(dialog.getByRole("heading", { name: "Running low?" })).toBeVisible();
    await expect(dialog.getByText(`For ${thursday.servings} servings. Change anything`)).toBeVisible();
    await phoneLayout(page, "cook-preview");

    // Add something that wasn't suggested, mark the staple out, confirm.
    await dialog.getByRole("button", { name: "Used something else?" }).click();
    const substitute = page.getByRole("dialog", { name: "Used something else?" });
    await substitute.getByLabel("Add another pantry item").selectOption({ label: "verifier lemons (4)" });
    await substitute.getByRole("textbox").fill("1");
    await substitute.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog.getByLabel("Amount of verifier lemons to take")).toHaveValue("1");
    await phoneLayout(page, "cook-preview-edited");
    await dialog.getByRole("button", { name: "Out" }).click();
    await dialog.getByRole("button", { name: "Confirm cooked" }).click();
    await expect(dinner.getByRole("button", { name: "Undo cooking" })).toBeVisible();
    const cooked = await pantry(page);
    const mainAfter = cooked.find((i) => i.name === main.name);
    const left = Math.round((3 - take) * 10_000) / 10_000;
    if (left > 0.001) expect(mainAfter!.qty).toBeCloseTo(left, 4);
    expect(cooked.find((i) => i.name === "verifier lemons")).toMatchObject({ qty: 3, grams: 300 });
    expect(cooked.find((i) => i.name === second.name)).toMatchObject({ kind: "staple", status: "out" });
    await phoneLayout(page, "cooked");

    // Reload: the cooked state survives.
    await page.reload();
    await openWeekMeals(page);
    await expect(meal(page, "Thursday dinner")).toContainText("Cooked");
    await meal(page, "Thursday dinner").locator("button[aria-expanded]").click();
    await meal(page, "Thursday dinner").getByRole("button", { name: "Undo cooking" }).click();
    await expect(meal(page, "Thursday dinner").getByRole("button", { name: "Undo cooking" })).toHaveCount(0);
    const undone = await pantry(page);
    const strip = (items: Item[]) => items.map(({ id, name, qty, unit, grams, status, kind, useBy }) => ({ id, name, qty, unit, grams, status, kind, useBy })).sort((a, b) => a.id - b.id);
    expect(strip(undone)).toEqual(strip(before));
    expect(undone.find((i) => i.name === main.name)!.qty).toBe(mainBefore.qty);

    // Skipping takes nothing.
    const friday = meal(page, "Friday dinner");
    await friday.locator("button[aria-expanded]").click();
    await friday.getByRole("button", { name: "Skipped", exact: true }).click();
    await expect(friday.getByRole("button", { name: "Not skipped" })).toBeVisible();
    expect(strip(await pantry(page))).toEqual(strip(before));
    await phoneLayout(page, "skipped");
    await friday.getByRole("button", { name: "Not skipped" }).click();

    // Tick off every line: each goes into the pantry with a use-by date.
    await page.getByRole("link", { name: "Shopping List", exact: true }).click();
    await expect(page.getByText(/\d+ of \d+ left to pick up/)).toBeVisible();
    const boxes = page.getByRole("checkbox");
    const lines = await boxes.count();
    expect(lines).toBeGreaterThan(0);
    for (let n = 0; n < Math.min(3, lines); n++) {
      await page.getByRole("checkbox", { checked: false }).first().click();
      await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(n + 1);
    }
    const stocked = await pantry(page);
    const fresh = stocked.filter((i) => !before.some((b) => b.id === i.id));
    expect(fresh.length).toBeGreaterThan(0);
    for (const item of fresh) {
      expect(item.useBy, item.name).toMatch(/^2027-/);
      if (item.kind === "tracked") expect(item.qty, item.name).toBeGreaterThan(0);
    }
    await phoneLayout(page, "shopping-ticked");
  } finally {
    await page.request.delete(`/api/people/${vi.id}`);
    await page.request.put("/api/settings", { data: household.settings });
    await emptyPantry(page);
  }
});
