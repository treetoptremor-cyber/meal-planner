import { finishReview, returnFromShopping } from "./plan-navigation";
// Phase 5 in the browser: planning, the week view, changing meals and the shopping list.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "./env";

test.describe.configure({ mode: "serial" });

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
  test.setTimeout(90_000);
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
  const settings = { ...household.settings, leftoversDefault: true, packedLunchDays: [], maxCookMinutesWeekday: 30 };
  expect((await page.request.put("/api/settings", { data: settings })).ok()).toBe(true);
  const pat = people.find((person) => person.name === "Peanut Pat")!;
  expect((await page.request.post(`/api/people/${pat.id}/rules`, { data: { text: "peanut", kind: "allergy" } })).ok()).toBe(
    true,
  );

  try {
    // A card to search for among My breakfasts.
    const saved = await page.request.post("/api/library", {
      data: { links: "https://recipes.example.com/lemon-chickpea-skillet" },
    });
    expect(saved.ok()).toBe(true);
    // Breakfast only, so the dinners below are AI ideas whatever earlier tests have cooked: what
    // has been cooked changes which day a saved dinner lands on.
    const [{ id: skillet }] = (await (await page.request.get("/api/library")).json()).cards as { id: number }[];
    const { card } = await (await page.request.get(`/api/library/${skillet}`)).json();
    const { title: name, summary: about, creator, cuisine, tags, cookMinutes, note, ingredients } = card;
    const edited = await page.request.put(`/api/library/${skillet}`, {
      data: {
        title: name,
        summary: about,
        creator,
        cuisine,
        tags,
        cookMinutes,
        note,
        mealTypes: ["breakfast"],
        ingredients: (ingredients as { name: string; qty: number | null; unit: string | null; grams: number | null }[]).map(
          ({ name, qty, unit, grams }) => ({ name, qty, unit, grams }),
        ),
      },
    });
    expect(edited.ok()).toBe(true);
    await page.goto("/");
    await toTestWeek(page);
    await expect(page.getByRole("link", { name: "Plan my week", exact: true })).toBeVisible();
    await checkPhoneLayout(page, "week-1-unplanned");

    // "Anything new?" reuses the pantry's typed input.
    await page.getByRole("link", { name: "Plan my week", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Anything new?" })).toBeVisible();
    // An empty reading preserves the typed list, whether the user returns directly or tries manual entry.
    await page.route("**/api/pantry/parse", (route) => route.fulfill({ json: { items: [], note: null } }), { times: 2 });
    const typed = page.getByLabel("What do you have?");
    await typed.fill("3 carrots, cumin");
    for (const action of ["Cancel", "By hand"]) {
      await button(page, "Read items").click();
      await expect(page.getByRole("heading", { name: "No food found" })).toBeVisible();
      await expect(button(page, "Make the plan")).toBeVisible();
      await button(page, action).click();
      if (action === "By hand") {
        await expect(button(page, "Add item")).toBeVisible();
        await button(page, "Type").click();
      }
      await expect(typed).toHaveValue("3 carrots, cumin");
    }
    await checkPhoneLayout(page, "week-2-anything-new");
    await button(page, "Read items").click();
    await expect(page.getByRole("heading", { name: "Check before saving" })).toBeVisible();
    await expect(button(page, "Make the plan")).toHaveCount(0);
    await page.getByRole("button", { name: /^Save \d+ items?$/ }).click();

    // My breakfasts: one searched from the library, one typed in.
    await button(page, "My breakfasts").click();
    await button(page, "Search your library").click();
    await page.getByLabel("Search your library").fill("chickpea");
    await page
      .getByRole("button", { name: /^Add .*chickpea/i })
      .first()
      .click();
    await expect(page.getByRole("list", { name: "My breakfasts" })).toContainText(/chickpea/i);
    await button(page, "Type breakfasts in").click();
    await page.getByLabel("Type breakfasts in").fill("oatmeal with banana");
    await button(page, "Read my breakfasts").click();
    await expect(page.getByLabel("Breakfast 1 name")).toHaveValue("Oatmeal with banana");
    await checkPhoneLayout(page, "week-2b-breakfast-review");
    // Cancelling saves nothing.
    await button(page, "Cancel").click();
    await expect(page.getByLabel("Type breakfasts in")).toHaveValue("oatmeal with banana");
    expect((await (await page.request.get("/api/breakfasts")).json()).mine).toHaveLength(1);
    await button(page, "Read my breakfasts").click();
    await button(page, "Save breakfasts").click();
    await expect(page.getByRole("list", { name: "My breakfasts" })).toContainText("Oatmeal with banana");
    await expect(page.getByRole("heading", { name: "Add a breakfast" })).toBeVisible();
    await checkPhoneLayout(page, "week-2c-my-breakfasts");
    await button(page, "Plan my week").click();
    await button(page, "Make the plan").click();
    await finishReview(page);

    await expect(page.getByRole("listitem", { name: /(breakfast|lunch|dinner)$/ })).toHaveCount(21);
    // A breakfast every day, rotating between the two of My breakfasts, never the same two mornings running.
    const morning: string[] = [];
    for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]) {
      await expect(meal(page, `${day} breakfast`)).not.toContainText("Leftovers from");
      morning.push((await title(page, `${day} breakfast`).textContent())!);
    }
    expect(new Set(morning).size).toBe(2);
    morning.forEach((name, index) => index && expect(name).not.toBe(morning[index - 1]));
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

    // Who's eating opens from the row's tools, then guests are counted in it.
    await dinner.getByRole("button", { name: "Who's eating" }).click();
    await button(page, "More guests").click();
    await expect(page.getByRole("dialog").getByTestId("guests")).toHaveText("1");
    await button(page, "Done").click();
    await expect(dinner.getByRole("heading", { name: `For ${eaters * 2 + 1} servings` })).toBeVisible();

    // This AI dinner now swaps only from the library.
    expect((await page.request.post("/api/save", {
      data: { confirmed: true, d: {
        title: "Garden rice", url: "https://recipes.example.test/garden-rice", keywords: "Dinner, Main",
        total_time: "15 minutes", yield: "2", ingredients: ["200 g rice", "100 g carrots"],
      } },
    })).ok()).toBe(true);
    const first = (await title(page, "Tuesday dinner").textContent())!;
    await dinner.getByRole("button", { name: "Swap" }).click();
    await page.getByRole("dialog", { name: "Swap" }).getByRole("button", { name: "Choose for me" }).click();
    await expect(title(page, "Tuesday dinner")).not.toHaveText(first);
    const second = (await title(page, "Tuesday dinner").textContent())!;
    await expect(title(page, "Wednesday lunch")).toHaveText(second);

    // Swapping a breakfast changes only that morning.
    const wednesday = (await title(page, "Wednesday breakfast").textContent())!;
    await summary(page, "Wednesday breakfast").click();
    await expect(meal(page, "Wednesday breakfast").getByRole("button", { name: "Give it its own meal" })).toHaveCount(0);
    await expect(meal(page, "Wednesday breakfast").getByRole("button", { name: "Use leftovers" })).toHaveCount(0);
    await checkPhoneLayout(page, "week-4b-breakfast");
    await meal(page, "Wednesday breakfast").getByRole("button", { name: "Swap" }).click();
    await page.getByRole("dialog", { name: "Swap" }).getByRole("button", { name: "Choose for me" }).click();
    await expect(title(page, "Wednesday breakfast")).not.toHaveText(wednesday);
    await expect(title(page, "Tuesday breakfast")).toHaveText(morning[1]);

    // Any one morning can be set from the library, by the same search.
    await summary(page, "Friday breakfast").click();
    const friday = meal(page, "Friday breakfast");
    await friday.getByRole("button", { name: "Choose a breakfast" }).click();
    await page.getByRole("dialog").getByLabel("Search your library").fill("chickpea");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Use this morning .*chickpea/i })
      .click();
    await expect(title(page, "Friday breakfast")).toHaveText(/chickpea/i);
    await expect(title(page, "Thursday breakfast")).not.toHaveText(/chickpea/i);
    await checkPhoneLayout(page, "week-4c-choose-breakfast");

    // A lunch moves off leftovers: its dinner cooks less.
    await summary(page, "Wednesday lunch").click();
    const lunch = meal(page, "Wednesday lunch");
    await lunch.getByRole("button", { name: "Give it its own meal" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Choose for me/ })
      .click();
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
    await button(page, "Re-plan unlocked").click();
    await expect(title(page, "Thursday dinner")).not.toHaveText(thursday);
    await expect(title(page, "Tuesday dinner")).toHaveText(second);
    await summary(page, "Tuesday dinner").click();
    await dinner.getByRole("button", { name: "Who's eating" }).click();
    await expect(page.getByRole("dialog").getByTestId("guests")).toHaveText("1");
    await button(page, "Done").click();

    await page.getByRole("link", { name: "Shopping List", exact: true }).click();
    const shopping = page.locator("main");
    await expect(shopping.getByRole("heading", { name: "Produce" })).toBeVisible();
    // The cumin just added is not something to buy.
    await expect(shopping).not.toContainText(/cumin/i);
    await checkPhoneLayout(page, "week-6-shopping");

    // The next week starts on this Sunday's leftovers.
    await returnFromShopping(page);
    const sundayDinner = (await title(page, "Sunday dinner").textContent())!;
    await button(page, "Next week").click();
    await expect(page.getByText("Nothing planned for this week yet.")).toBeVisible();
    await page.getByRole("link", { name: "Plan my week", exact: true }).click();
    await button(page, "Make the plan").click();
    await finishReview(page);
    await expect(meal(page, "Monday lunch")).toContainText("Leftovers from Sunday");
    await expect(title(page, "Monday lunch")).toHaveText(sundayDinner);
    await checkPhoneLayout(page, "week-7-monday-leftovers");
  } finally {
    await page.request.delete(`/api/people/${pat.id}`);
    await page.request.put("/api/settings", { data: household.settings });
    await empty(page, "/api/pantry", "items");
    await empty(page, "/api/library", "cards");
  }
});
