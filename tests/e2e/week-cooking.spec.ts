import { openWeekMeals } from "./plan-navigation";
// Phase 6 in the browser: the cooking preview, undo, skipping and ticking off shopping.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "./env";

test.describe.configure({ mode: "serial" });

/** A Monday far from the weeks other tests plan. */
const WEEK = "2027-03-01";

interface Meal {
  title: string;
  servings: number;
  ingredients: { name: string; grams: number | null }[];
}
interface Item {
  id: number;
  name: string;
  qty: number | null;
  unit: string | null;
  grams: number | null;
  status: string;
}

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

const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });

const pantry = async (page: Page) => (await (await page.request.get("/api/pantry")).json()).items as Item[];
async function emptyPantry(page: Page) {
  for (const item of await pantry(page)) await page.request.delete(`/api/pantry/${item.id}`);
}

test("the cooking and shopping routes need a session", async ({ request }) => {
  for (const [method, url] of [
    ["GET", "/api/plan/meals/1/cook"],
    ["POST", "/api/plan/meals/1/cook"],
    ["DELETE", "/api/plan/meals/1/cook"],
    ["PATCH", "/api/plan/shopping/1"],
  ]) {
    const response = await request.fetch(url, {
      method,
      data: method === "GET" ? undefined : { checked: true },
      maxRedirects: 0,
    });
    expect(response.status(), `${method} ${url}`).toBe(401);
  }
});

test("the cooking and shopping routes refuse bad input", async ({ page }) => {
  await logIn(page);
  for (const [label, response] of [
    ["bad meal id", await page.request.get("/api/plan/meals/abc/cook")],
    ["unknown meal", await page.request.post("/api/plan/meals/999999/cook", { data: {} })],
    ["negative take", await page.request.post("/api/plan/meals/1/cook", { data: { takes: [{ itemId: 1, qty: -5 }] } })],
    ["no body", await page.request.post("/api/plan/meals/1/cook")],
    ["unknown line", await page.request.patch("/api/plan/shopping/999999", { data: { checked: true } })],
    ["bad date", await page.request.patch("/api/plan/shopping/1", { data: { checked: true, today: "soon" } })],
  ] as const) {
    expect(response.status(), label).toBeGreaterThanOrEqual(400);
    expect(response.status(), label).toBeLessThan(500);
  }
});

test("cook, undo, skip, and tick off the shopping list", async ({ page }) => {
  await logIn(page);
  const household = await (await page.request.get("/api/household")).json();
  expect((await page.request.post("/api/people", { data: { name: "Cooking Cal" } })).ok()).toBe(true);
  const everyone = (await (await page.request.get("/api/household")).json()).people as { id: number; name: string }[];
  const cal = everyone.find((person) => person.name === "Cooking Cal")!;
  // So this file also runs on its own.
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  expect((await page.request.put("/api/settings", { data: { ...household.settings, leftoversDefault: true } })).ok()).toBe(
    true,
  );
  await emptyPantry(page);
  const { cards } = await (await page.request.get("/api/library")).json();
  for (const entry of cards as { id: number }[]) await page.request.delete(`/api/library/${entry.id}`);

  try {
    const planned = await page.request.post("/api/plan", { data: { week: WEEK } });
    expect(planned.ok()).toBe(true);
    const dinnerNow = (await planned.json()).days[1].meals[2] as Meal;
    const [main, second] = dinnerNow.ingredients.filter((item) => item.grams);
    // Twice what dinner needs of one food, and a staple that it uses.
    const have = Math.round(main.grams! * 2);
    const added = await page.request.post("/api/pantry", {
      data: {
        source: "manual",
        items: [
          {
            name: main.name,
            category: "other",
            kind: "tracked",
            qty: have,
            unit: "g",
            grams: have,
            status: "in",
            useBy: "2027-03-05",
          },
          {
            name: second.name,
            category: "spices",
            kind: "staple",
            qty: null,
            unit: null,
            grams: null,
            status: "in",
            useBy: null,
          },
        ],
      },
    });
    expect(added.ok()).toBe(true);

    await page.clock.setFixedTime(new Date(`${WEEK}T12:00:00`));
    await page.goto("/");
    await openWeekMeals(page);
    const sheet = page.getByRole("dialog");
    const dinner = meal(page, "Tuesday dinner");
    await dinner.locator("button[aria-expanded]").click();
    await dinner.getByRole("button", { name: "Cooked", exact: true }).click();
    const take = sheet.getByLabel(`Amount of ${main.name} to take`);
    await expect(take).toHaveValue(String(Math.round(main.grams! * 10_000) / 10_000));
    await expect(sheet.getByRole("heading", { name: "Running low?" })).toBeVisible();
    await checkPhoneLayout(page, "cook-1-preview");

    // Nothing is saved on cancel.
    await sheet.getByRole("button", { name: "Cancel" }).click();
    expect((await pantry(page)).find((item) => item.name === main.name)!.qty).toBe(have);

    // Change the amount, say the staple is low, and confirm.
    await dinner.getByRole("button", { name: "Cooked", exact: true }).click();
    await take.fill("lots");
    await sheet.getByRole("button", { name: "Confirm cooked" }).click();
    await expect(sheet.getByRole("alert")).toContainText("as a number");
    await take.fill("5");
    await sheet.getByRole("button", { name: "Low" }).click();
    await sheet.getByRole("button", { name: "Confirm cooked" }).click();
    await expect(dinner.getByRole("button", { name: "Undo cooking" })).toBeVisible();
    await expect(dinner).toContainText("· Cooked");
    const after = await pantry(page);
    expect(after.find((item) => item.name === main.name)!.qty).toBe(have - 5);
    expect(after.find((item) => item.name === second.name)!.status).toBe("low");
    await checkPhoneLayout(page, "cook-2-cooked");

    await dinner.getByRole("button", { name: "Undo cooking" }).click();
    await expect(dinner.getByRole("button", { name: "Cooked", exact: true })).toBeVisible();
    const undone = await pantry(page);
    expect(undone.find((item) => item.name === main.name)!.qty).toBe(have);
    expect(undone.find((item) => item.name === second.name)!.status).toBe("in");

    // Leftovers have nothing to cook.
    const lunch = meal(page, "Wednesday lunch");
    await lunch.locator("button[aria-expanded]").click();
    await expect(lunch.getByRole("button", { name: "Skipped", exact: true })).toBeVisible();
    await expect(lunch.getByRole("button", { name: "Cooked", exact: true })).toHaveCount(0);

    await dinner.getByRole("button", { name: "Skipped", exact: true }).click();
    await expect(dinner.getByRole("button", { name: "Not skipped" })).toBeVisible();
    await expect(lunch).toContainText("That dinner was skipped");
    expect((await pantry(page)).find((item) => item.name === main.name)!.qty).toBe(have);
    await checkPhoneLayout(page, "cook-3-skipped");
    await dinner.getByRole("button", { name: "Not skipped" }).click();
    await expect(lunch).not.toContainText("That dinner was skipped");

    // Ticking a line puts it in the pantry; unticking takes it out.
    await page.getByRole("link", { name: "Shopping List", exact: true }).click();
    const summary = page.getByText(/of \d+ left to pick up/);
    const before = Number((await summary.textContent())!.match(/\d+/)![0]);
    const boxes = page.getByRole("checkbox");
    await expect(boxes).toHaveCount(before);
    const count = (await pantry(page)).length;
    const first = boxes.first();
    const label = (await first.textContent())!;
    await first.click();
    const ticked = page.getByRole("checkbox", { checked: true });
    await expect(ticked).toHaveCount(1);
    await expect(ticked).toHaveText(`✓${label}`);
    await expect(summary).toHaveText(`${before - 1} of ${before} left to pick up`);
    expect(await pantry(page)).toHaveLength(count + 1);
    await checkPhoneLayout(page, "cook-4-shopping-ticked");
    await ticked.click();
    await expect(ticked).toHaveCount(0);
    expect(await pantry(page)).toHaveLength(count);
  } finally {
    await page.request.delete(`/api/people/${cal.id}`);
    await page.request.put("/api/settings", { data: household.settings });
    await emptyPantry(page);
  }
});
