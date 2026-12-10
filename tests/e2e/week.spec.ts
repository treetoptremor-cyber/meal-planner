// Phase 5 in the browser: planning, the week view, changing meals and the shopping list.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "./env";

test.describe.configure({ mode: "serial" });

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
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

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const title = (page: Page, name: string) => meal(page, name).getByTestId("meal-title");
const summary = (page: Page, name: string) => meal(page, name).locator("button[aria-expanded]");

async function empty(page: Page, url: "/api/pantry" | "/api/library", key: "items" | "cards") {
  const saved = (await (await page.request.get(url)).json())[key] as { id: number }[];
  for (const entry of saved) await page.request.delete(`${url}/${entry.id}`);
}

/** The week this file plans: two ahead, so the home page of other tests stays unplanned. */
async function toTestWeek(page: Page) {
  for (let step = 0; step < 2; step++) {
    const heading = page.getByRole("heading", { name: /^Week of / });
    const before = await heading.textContent();
    await button(page, "Next week").click();
    await expect(heading).not.toHaveText(before!);
  }
}

test("the plan API needs a session", async ({ request }) => {
  for (const [method, url] of [
    ["GET", "/api/plan?week=2026-12-14"],
    ["POST", "/api/plan"],
    ["POST", "/api/plan/replan"],
    ["PATCH", "/api/plan/meals/1"],
    ["POST", "/api/plan/meals/1/swap"],
    ["POST", "/api/plan/meals/1/nutrition"],
  ]) {
    const response = await request.fetch(url, {
      method,
      data: method === "GET" ? undefined : { week: "2026-12-14", locked: true },
      maxRedirects: 0,
    });
    expect(response.status(), `${method} ${url}`).toBe(401);
  }
});

test("the plan API refuses bad input", async ({ page }) => {
  await logIn(page);
  for (const [label, response] of [
    ["not a Monday", await page.request.get("/api/plan?week=2026-12-15")],
    ["no week", await page.request.get("/api/plan")],
    ["extra field", await page.request.post("/api/plan", { data: { week: "2026-12-14", x: 1 } })],
    ["bad meal id", await page.request.post("/api/plan/meals/abc/swap")],
    ["unknown meal", await page.request.post("/api/plan/meals/999999/swap")],
    ["negative guests", await page.request.patch("/api/plan/meals/1", { data: { guests: -1 } })],
    ["unplanned week", await page.request.post("/api/plan/replan", { data: { week: "2001-01-01" } })],
  ] as const) {
    expect(response.status(), label).toBeGreaterThanOrEqual(400);
    expect(response.status(), label).toBeLessThan(500);
  }
});

test("plan a week, change meals, and shop", async ({ page }) => {
  await logIn(page);
  await empty(page, "/api/pantry", "items");
  await empty(page, "/api/library", "cards");
  const added = await page.request.post("/api/people", { data: { name: "Peanut Pat" } });
  expect(added.ok()).toBe(true);
  // So this file also runs on its own.
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  const household = await (await page.request.get("/api/household")).json();
  const people = household.people as { id: number; name: string }[];
  // Earlier tests may have changed this; the flow below is about leftovers.
  const settings = { ...household.settings, leftoversDefault: true };
  expect((await page.request.put("/api/settings", { data: settings })).ok()).toBe(true);
  const pat = people.find((person) => person.name === "Peanut Pat")!;
  expect(
    (await page.request.post(`/api/people/${pat.id}/rules`, { data: { text: "peanut", kind: "allergy" } })).ok(),
  ).toBe(true);

  try {
    await page.goto("/");
    await toTestWeek(page);
    await expect(button(page, "Plan my week")).toBeVisible();
    await checkPhoneLayout(page, "week-1-unplanned");

    // "Anything new?" reuses the pantry's typed input.
    await button(page, "Plan my week").click();
    await expect(page.getByRole("heading", { name: "Anything new?" })).toBeVisible();
    await button(page, "Type").click();
    await page.getByLabel("What do you have?").fill("3 carrots, cumin");
    await checkPhoneLayout(page, "week-2-anything-new");
    await button(page, "Read items").click();
    await expect(page.getByRole("heading", { name: "Check before saving" })).toBeVisible();
    await expect(button(page, "Make the plan")).toHaveCount(0);
    await page.getByRole("button", { name: /^Save \d+ items?$/ }).click();
    await button(page, "Make the plan").click();

    await expect(page.getByRole("listitem", { name: /(lunch|dinner)$/ })).toHaveCount(14);
    await expect(meal(page, "Tuesday dinner")).toContainText("AI");
    await expect(meal(page, "Tuesday dinner")).toContainText("Always check labels");
    await expect(page.getByText("meals marked AI are made-up examples")).toBeVisible();
    // The first week has no Sunday before it.
    await expect(meal(page, "Monday lunch")).not.toContainText("Leftovers from");
    await expect(meal(page, "Wednesday lunch")).toContainText("Leftovers from Tuesday");
    await expect(title(page, "Wednesday lunch")).toHaveText((await title(page, "Tuesday dinner").textContent())!);
    await checkPhoneLayout(page, "week-3-planned");

    const eaters = people.length;
    await summary(page, "Tuesday dinner").click();
    const dinner = meal(page, "Tuesday dinner");
    await expect(dinner.getByRole("heading", { name: `For ${eaters * 2} servings` })).toBeVisible();
    await expect(dinner.getByRole("list", { name: "Ingredients" })).toContainText(/\d/);
    await expect(dinner.getByRole("heading", { name: "Per serving" })).toBeVisible();
    await expect(dinner).toContainText("kcal");
    await checkPhoneLayout(page, "week-4-meal");

    await dinner.getByRole("button", { name: "More guests" }).click();
    await expect(dinner.getByTestId("guests")).toHaveText("1");
    await expect(dinner.getByRole("heading", { name: `For ${eaters * 2 + 1} servings` })).toBeVisible();

    const first = (await title(page, "Tuesday dinner").textContent())!;
    await dinner.getByRole("button", { name: "Swap" }).click();
    await expect(title(page, "Tuesday dinner")).not.toHaveText(first);
    const second = (await title(page, "Tuesday dinner").textContent())!;
    await expect(title(page, "Wednesday lunch")).toHaveText(second);

    // A lunch moves off leftovers: its dinner cooks less.
    await summary(page, "Wednesday lunch").click();
    const lunch = meal(page, "Wednesday lunch");
    await lunch.getByRole("button", { name: "Give it its own meal" }).click();
    await expect(lunch).not.toContainText("Leftovers from");
    await expect(dinner.getByRole("heading", { name: `For ${eaters + 1} servings` })).toBeVisible();
    await checkPhoneLayout(page, "week-5-own-lunch");
    await lunch.getByRole("button", { name: "Use leftovers" }).click();
    await expect(dinner.getByRole("heading", { name: `For ${eaters * 2 + 1} servings` })).toBeVisible();

    await dinner.getByRole("button", { name: "Lock", exact: true }).click();
    await expect(dinner.getByRole("button", { name: "Unlock" })).toBeVisible();
    await expect(dinner.getByRole("button", { name: "Swap" })).toBeDisabled();
    const thursday = (await title(page, "Thursday dinner").textContent())!;
    await button(page, "Re-plan unlocked").click();
    await expect(title(page, "Thursday dinner")).not.toHaveText(thursday);
    await expect(title(page, "Tuesday dinner")).toHaveText(second);
    await expect(dinner.getByTestId("guests")).toHaveText("1");

    await page.getByRole("button", { name: /^Shopping list \(\d+\)$/ }).click();
    const shopping = page.locator("main");
    await expect(shopping.getByRole("heading", { name: "Produce" })).toBeVisible();
    // The cumin just added is not something to buy.
    await expect(shopping).not.toContainText(/cumin/i);
    await checkPhoneLayout(page, "week-6-shopping");

    // The next week starts on this Sunday's leftovers.
    await button(page, "Meals").click();
    const sundayDinner = (await title(page, "Sunday dinner").textContent())!;
    await button(page, "Next week").click();
    await button(page, "Plan my week").click();
    await button(page, "Make the plan").click();
    await expect(meal(page, "Monday lunch")).toContainText("Leftovers from Sunday");
    await expect(title(page, "Monday lunch")).toHaveText(sundayDinner);
    await checkPhoneLayout(page, "week-7-monday-leftovers");
  } finally {
    await page.request.delete(`/api/people/${pat.id}`);
    await page.request.put("/api/settings", { data: household.settings });
    await empty(page, "/api/pantry", "items");
  }
});
