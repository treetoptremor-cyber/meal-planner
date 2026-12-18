// Phase 12b screenshots: every state in the handoff's Proof-index.md that the app has, at
// 390x844, named after its proof. One server, one database, run in order from an empty app.
import { expect, type Page } from "@playwright/test";
import { E2E_PORT } from "../e2e/env";
import { addDays, ensureLibrary, ensurePantry, ensurePlan, planBatch, thisMonday, todayDate } from "./seed";
import { button, link, logIn, scrollHome, scrollToTop, SCENE_INIT, shot, test, withServerWithoutPassword } from "./support";

test.describe.configure({ mode: "serial" });

test("Access & setup: the login page and its problems", async ({ page, browser }) => {
  await page.goto("/login");
  await expect(page.getByLabel("Password")).toBeVisible();
  await shot(page, "login.png");

  await page.goto("/login?next=%2Fsave");
  await expect(page.getByText("Log in to finish saving your recipe.")).toBeVisible();
  await shot(page, "loginSave.png");

  // A wrong password comes back with focus in Password.
  await page.goto("/login");
  await page.getByLabel("Password").fill("not the password");
  await button(page, "Log in").click();
  await expect(page.getByText("That password isn't right. Try again.")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeFocused();
  await shot(page, "loginWrong.png");

  await page.goto("/login?error=wait");
  await expect(page.getByText(/Too many tries/)).toBeVisible();
  await shot(page, "loginWait.png");

  // The server can't be reached.
  await page.goto("/login");
  await page.route("**/api/auth/login", (route) => route.abort("connectionrefused"));
  await page.getByLabel("Password").fill("anything");
  await button(page, "Log in").click();
  await expect(page.getByText("The app can't check your password right now. Try again in a moment.")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeFocused();
  await shot(page, "loginOffline.png");
  await page.unroute("**/api/auth/login");

  await withServerWithoutPassword(E2E_PORT + 40, async (origin) => {
    const other = await browser.newPage({ baseURL: origin, viewport: { width: 390, height: 844 }, isMobile: true });
    await other.addInitScript(SCENE_INIT);
    await other.goto("/login");
    await expect(other.getByText(/Login isn't set up yet/)).toBeVisible();
    await shot(other, "loginSetup.png");
    await other.close();
  });
});

test("Access & setup: setting up the household", async ({ page }) => {
  await logIn(page);
  await page.goto("/onboarding");
  await expect(page.getByRole("heading", { name: "Who eats?" })).toBeVisible();
  await page.getByLabel("Add a person").fill("Alex");
  await button(page, "Add").click();
  await expect(page.getByLabel("Name of Alex")).toBeVisible();
  await page.getByLabel("Add a person").fill("Sam");
  await button(page, "Add").click();
  await expect(page.getByLabel("Name of Sam")).toBeVisible();
  await shot(page, "setup0.png");
  await button(page, "Next").click();

  await expect(page.getByRole("heading", { name: "Hard rules" })).toBeVisible();
  await button(page, "Peanuts").click();
  await expect(button(page, "Peanuts")).toHaveAttribute("aria-pressed", "true");
  await shot(page, "setup1.png");
  await button(page, "Next").click();

  await expect(page.getByRole("heading", { name: "Check the lists" })).toBeVisible();
  await shot(page, "setup2.png");
  await button(page, "Next").click();

  await expect(page.getByRole("heading", { name: "Tastes and targets" })).toBeVisible();
  await shot(page, "setup3.png");
  await button(page, "Next").click();

  await expect(page.getByRole("heading", { name: "Your kitchen" })).toBeVisible();
  await shot(page, "setup4.png");
  await button(page, "Finish setup").click();
  await expect(page).toHaveURL(/\/$/);
  void link;
});

/** The household has no allergy by default, as in most proofs; tests that need one add it. */
async function clearRules(page: Page) {
  const household = await (await page.request.get("/api/household")).json();
  for (const person of household.people) {
    for (const rule of person.hardRules) {
      await page.request.delete(`/api/people/${person.id}/rules`, { data: { key: rule.key } });
    }
  }
}

/** A server answer, as the page reads it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

/** Changes the plan the page reads, to reach states the planner makes only rarely. */
async function changePlan(page: Page, change: (plan: Json) => void) {
  await page.route("**/api/plan?week=*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    change(json);
    await route.fulfill({ response, json });
  });
}

const meal = (page: Page, slot: string) => page.getByRole("listitem", { name: new RegExp(`^\\w+ ${slot}$`) }).first();

test("Today & meal actions", async ({ page }) => {
  await logIn(page);
  await clearRules(page);
  await ensureLibrary(page.request);
  await ensurePantry(page.request);
  await ensurePlan(page.request);
  await page.goto("/today");
  await expect(meal(page, "lunch")).toBeVisible();
  await shot(page, "today.png");

  const lunch = meal(page, "lunch");
  await lunch.getByRole("button", { expanded: false }).first().click();
  // A run on a database an earlier run used starts from leftovers again.
  if (await button(lunch, "Use leftovers").isVisible()) await button(lunch, "Use leftovers").click();
  await expect(button(lunch, "Give it its own meal")).toBeVisible();
  await scrollToTop(lunch);
  await shot(page, "leftovers.png");
  await scrollToTop(button(lunch, "Give it its own meal"), 120);
  await shot(page, "ownMeal.png");

  await button(lunch, "Ate it").click();
  await expect(button(lunch, "Not eaten after all")).toBeVisible();
  await scrollToTop(lunch);
  await shot(page, "ateMeal.png");
  await button(lunch, "Not eaten after all").click();
  await expect(button(lunch, "Ate it")).toBeVisible();

  await button(lunch, "Skipped").click();
  await expect(button(lunch, "Not skipped")).toBeVisible();
  await scrollToTop(lunch);
  await shot(page, "skippedMeal.png");
  await button(lunch, "Not skipped").click();

  await button(lunch, "Give it its own meal").click();
  await expect(button(lunch, "Use leftovers")).toBeVisible();
  await scrollToTop(lunch);
  await shot(page, "useLeftovers.png");
  await shot(page, "mealOpen.png");
  await scrollToTop(lunch.getByText("Per serving"), 160);
  await shot(page, "mealNutrition.png");

  await lunch.getByRole("button", { name: "Where these numbers come from" }).click();
  await expect(page.getByRole("dialog", { name: "Where these numbers come from" })).toBeVisible();
  await shot(page, "usdaNote.png");
  await page.keyboard.press("Escape");

  await button(lunch, "Who's eating").click();
  await scrollToTop(lunch);
  await shot(page, "diners.png");
  await button(lunch, "Who's eating").click();

  await button(lunch, "Lock").click();
  await expect(button(lunch, "Unlock")).toBeVisible();
  await scrollToTop(lunch);
  await shot(page, "locked.png");
  await button(lunch, "Unlock").click();

  await button(lunch, "Cooked").click();
  await expect(button(lunch, "Confirm cooked")).toBeVisible();
  await scrollToTop(lunch);
  await shot(page, "cooking.png");
  await button(lunch, "Confirm cooked").click();
  await expect(button(lunch, "Undo cooking")).toBeVisible();
  await scrollToTop(lunch);
  await shot(page, "cookedMeal.png");
  await scrollToTop(lunch.getByText("How was it?"), 120);
  await shot(page, "rating.png");
  for (const [rating, file] of [["Loved it", "rating0.png"], ["It was fine", "rating1.png"], ["Not again", "rating2.png"]] as const) {
    await button(lunch, rating).click();
    await expect(button(lunch, rating)).toHaveAttribute("aria-pressed", "true");
    await shot(page, file);
  }
  await button(lunch, "Not again").click();
  await scrollToTop(lunch.getByText("Who ate").first(), 120);
  await shot(page, "whoAte.png");
  await button(lunch, "Undo cooking").click();
  await expect(button(lunch, "Cooked")).toBeVisible();

  // Breakfast: choosing one, and a new idea.
  const breakfast = meal(page, "breakfast");
  await breakfast.getByRole("button", { expanded: false }).first().click();
  await button(breakfast, "Choose a breakfast").click();
  await expect(breakfast.getByText("Search your library")).toBeVisible();
  await scrollToTop(breakfast);
  await shot(page, "chooseBreakfast.png");
  await button(breakfast, "Choose a breakfast").click();

  const dinner = meal(page, "dinner");
  await dinner.getByRole("button", { expanded: false }).first().click();
  await button(dinner, "Something new").click();
  await expect(dinner.getByText("AI", { exact: true }).first()).toBeVisible();
  await scrollToTop(dinner);
  await shot(page, "ideaMeal.png");
  await shot(page, "aiMeal.png");

  // States the planner reaches only rarely: no meal fits, and a video with an allergy to watch for.
  await page.unrouteAll();
  await changePlan(page, (plan) => {
    const today = plan.days.find((day: Json) => day.date === todayDate());
    const dinnerMeal = today.meals.find((entry: Json) => entry.slot === "dinner");
    Object.assign(dinnerMeal, { state: "needs_pick", title: null, problem: "No library meal fits the packed lunch and household rules.", ingredients: [], macros: null });
  });
  await page.goto("/today");
  const stuck = meal(page, "dinner");
  await stuck.getByRole("button", { expanded: false }).first().click();
  await expect(button(stuck, "Find a meal")).toBeVisible();
  await scrollToTop(stuck);
  await shot(page, "needsPick.png");
  await page.unrouteAll();
  await changePlan(page, (plan) => {
    for (const day of plan.days) {
      for (const entry of day.meals) {
        if (day.date === todayDate() && entry.slot === "dinner") {
          Object.assign(entry, { sourceUrl: "https://videos.example.com/watch?v=abc", sourceType: "youtube", checkLabels: true });
        }
      }
    }
  });
  await page.goto("/today");
  const video = meal(page, "dinner");
  await video.getByRole("button", { expanded: false }).first().click();
  await scrollToTop(video);
  await shot(page, "watch.png");
  await page.unrouteAll();
});

test("Extras", async ({ page }) => {
  await logIn(page);
  await page.goto("/today");
  const lunch = meal(page, "lunch");
  await expect(lunch).toBeVisible();
  await lunch.getByRole("button", { expanded: false }).first().click();
  // The library has no extras: the picker says so.
  await page.route("**/api/library", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.cards = json.cards.filter((card: Json) => !["side", "sauce", "dressing", "condiment", "bread", "baked", "snack", "dessert", "drink"].includes(card.course));
    await route.fulfill({ response, json });
  });
  await button(lunch, "Add an extra").click();
  await expect(lunch.getByText(/No extras in your library yet/)).toBeVisible();
  await scrollToTop(lunch.getByRole("region", { name: "Add an extra" }), 60);
  await shot(page, "extraEmpty.png");
  await page.unrouteAll();
  await button(lunch, "Cancel").click();

  await button(lunch, "Add an extra").click();
  const picker = lunch.getByRole("region", { name: "Add an extra" });
  await expect(picker.getByRole("button", { name: /^Add Lemony greens$/ })).toBeVisible();
  await scrollToTop(picker, 60);
  await shot(page, "extras.png");
  await picker.getByLabel("Search extras").fill("focaccia");
  await shot(page, "extraSearch.png");
  await picker.getByLabel("Search extras").fill("zzz");
  await expect(picker.getByText("No extras match that.")).toBeVisible();
  await shot(page, "extraNoMatch.png");
  await picker.getByLabel("Search extras").fill("greens");
  await picker.getByRole("button", { name: /^Add Lemony greens$/ }).click();

  const extra = lunch.getByRole("listitem", { name: "Extra: Lemony greens" });
  await extra.getByRole("button", { expanded: false }).click();
  await scrollToTop(extra, 40);
  await shot(page, "extraOpened.png");
  await button(extra, "Remove").click();
  await expect(button(extra, "Tap to remove")).toBeVisible();
  await shot(page, "extraRemove.png");
  await extra.getByRole("button", { name: "Tap to remove" }).click();
  await expect(extra).toHaveCount(0);

  // An extra for the day: made, eaten, and the pantry shortfall when taking it.
  const day = page.getByRole("button", { name: /^Add an extra to / }).first();
  await day.click();
  await page.getByRole("region", { name: /^Add an extra to / }).getByRole("button", { name: /^Add Lemony greens$/ }).click();
  const dayExtra = page.getByRole("listitem", { name: "Extra: Lemony greens" });
  await dayExtra.getByRole("button", { expanded: false }).click();
  await button(dayExtra, "Made it").click();
  await expect(button(dayExtra, "Confirm made")).toBeVisible();
  await scrollToTop(dayExtra, 40);
  await shot(page, "extraTake.png");
  await button(dayExtra, "Confirm made").click();
  await expect(button(dayExtra, "Undo made")).toBeVisible();
  await scrollToTop(dayExtra, 40);
  await shot(page, "extraMade.png");
  await button(dayExtra, "Ate it").click();
  await expect(button(dayExtra, "Not eaten after all")).toBeVisible();
  await scrollToTop(dayExtra, 40);
  await shot(page, "extraEaten.png");
  await button(dayExtra, "Not eaten after all").click();
  await button(dayExtra, "Undo made").click();
  await dayExtra.getByRole("button", { name: "Remove" }).click();
  await dayExtra.getByRole("button", { name: "Tap to remove" }).click();
});

test("This Week", async ({ page }) => {
  await logIn(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /^Week of / })).toBeVisible();
  await shot(page, "week.png");
  const dayHead = page.locator(".day-head").nth(3);
  await scrollToTop(dayHead, 8);
  await shot(page, "Week-expanded.png");

  // Notes the planner leaves, reached by changing what the page reads.
  await changePlan(page, (plan) => {
    plan.note = "Friday lunch needs a pick. No packed lunch fits everyone's rules.";
    plan.noBreakfasts = true;
  });
  await page.goto("/");
  await expect(page.getByText("Friday lunch needs a pick.")).toBeVisible();
  await shot(page, "weekNotes.png");
  await shot(page, "beforeBreakfast.png");
  await page.unrouteAll();
  await page.goto("/");

  // My breakfasts: empty first, then a few.
  const mine = button(page, /^My breakfasts \(\d+\)$/, false);
  await mine.click();
  const panel = page.getByRole("region", { name: "My breakfasts" });
  await expect(panel).toBeVisible();
  await scrollToTop(panel, 8);
  await shot(page, "breakfastNone.png");
  await button(panel, "Add a breakfast").click();
  await expect(panel.getByRole("region", { name: "Choose from the library" })).toBeVisible();
  await scrollToTop(panel.getByRole("region", { name: "Choose from the library" }), 40);
  await shot(page, "breakfastLibrary.png");
  await panel.getByLabel("Search your library").fill("pear");
  await panel.getByRole("button", { name: /^Add Pear & honey toast$/ }).click();
  await button(panel, "Add a breakfast").click();
  await panel.getByLabel("Search your library").fill("eggs");
  await panel.getByRole("button", { name: /^Add Eggs and toast$/ }).click();
  await expect(panel.getByRole("list", { name: "My breakfasts" })).toBeVisible();
  await scrollToTop(panel, 8);
  await shot(page, "breakfasts.png");
  await button(panel, "Add a breakfast").click();
  await panel.getByLabel("Type breakfasts in").fill("oatmeal with banana\neggs and toast");
  await scrollToTop(panel.getByLabel("Type breakfasts in"), 120);
  await shot(page, "breakfastType.png");
  await button(panel, "Read my breakfasts").click();
  await expect(panel.getByLabel("Breakfast 1 name")).toBeVisible();
  await scrollToTop(panel.getByLabel("Breakfast 1 name"), 120);
  await shot(page, "breakfastReview.png");
  await button(panel, "Cancel").click();
  await button(panel, "Close").click();
  await mine.click();

  // The week's preps, extras for the week, and the weeks either side.
  await scrollHome(page);
  const preps = page.getByRole("region", { name: "This week's preps" });
  if (await preps.count()) {
    await scrollToTop(preps, 8);
    await shot(page, "prepSummary.png");
  }
  await page.getByRole("button", { name: "Add an extra for the week" }).click();
  await page.getByRole("region", { name: "Add an extra for the week" }).getByRole("button", { name: /^Add Seeded focaccia$/ }).click();
  await expect(page.getByRole("listitem", { name: "Extra: Seeded focaccia" })).toBeVisible();
  await scrollToTop(page.locator("#week-extras"), 8);
  await shot(page, "weekExtras.png");
  const bread = page.getByRole("listitem", { name: "Extra: Seeded focaccia" });
  await bread.getByRole("button", { expanded: false }).click();
  await bread.getByRole("button", { name: "Remove" }).click();
  await bread.getByRole("button", { name: "Tap to remove" }).click();
  await scrollHome(page);
  await button(page, "Next week").click();
  await expect(page.getByText("Nothing planned for this week yet.")).toBeVisible();
  await shot(page, "followingWeek.png");
  await shot(page, "emptyWeek.png");
  await button(page, "Previous week").click();
  await button(page, "Previous week").click();
  await expect(page.getByText("Nothing planned for this week yet.")).toBeVisible();
  await shot(page, "previousWeek.png");
  await button(page, "Next week").click();

  // Re-plan, with its confirmation of what stays.
  await scrollToTop(button(page, "Re-plan unlocked"), 300);
  await shot(page, "replan.png");
  await button(page, "Re-plan unlocked").click();
  await expect(button(page, "Re-plan unlocked")).toBeEnabled();
});

test("Pantry and Shopping List", async ({ page }) => {
  await logIn(page);
  await page.goto("/pantry");
  await expect(page.getByRole("heading", { name: "Pantry", exact: true })).toBeVisible();
  await shot(page, "pantry.png");
  const staples = page.getByRole("heading", { name: "Oils & condiments" });
  await scrollToTop(staples, 8);
  await shot(page, "staples.png");
  const oil = page.getByRole("list", { name: "Oils & condiments" }).getByRole("listitem").first();
  await oil.getByRole("button", { expanded: false }).click();
  await scrollToTop(oil, 8);
  await shot(page, "editStaple.png");
  await oil.getByRole("button", { expanded: true }).click();
  const radishes = page.getByRole("listitem").filter({ hasText: "Radishes" }).first();
  await radishes.getByRole("button", { expanded: false }).click();
  await scrollToTop(radishes, 8);
  await shot(page, "editItem.png");
  await radishes.getByRole("button", { name: "Delete" }).click();
  await expect(radishes.getByRole("button", { name: "Tap again to delete" })).toBeVisible();
  await shot(page, "deleteItem.png");
  await radishes.getByRole("button", { expanded: true }).click();

  // Past, today and soon in words; prepared food with what it was made from.
  await page.route("**/api/pantry", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    const day = (offset: number) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    };
    const [first, second, third] = json.items;
    Object.assign(first, { useBy: day(-2) });
    Object.assign(second, { useBy: day(0) });
    Object.assign(third, { useBy: day(2), madeFrom: { inputs: [{ name: "cabbage" }, { name: "salt" }], readyOn: day(20) } });
    await route.fulfill({ response, json });
  });
  await page.goto("/pantry");
  await expect(page.getByText(/· past/).first()).toBeVisible();
  await shot(page, "dates.png");
  await shot(page, "madeFrom.png");
  await page.unrouteAll();

  // Quick entry, and an empty pantry.
  await page.getByRole("button", { name: "By hand", exact: true }).click();
  await scrollToTop(page.getByRole("heading", { name: "Add food" }), 8);
  await shot(page, "addFood.png");
  await page.route("**/api/pantry", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    json.items = [];
    await route.fulfill({ response, json });
  });
  await page.goto("/pantry");
  await expect(page.getByText("Your pantry is empty. Add what you have above.")).toBeVisible();
  await shot(page, "emptyPantry.png");
  await page.unrouteAll();

  // The shopping list.
  await page.goto("/shopping");
  await expect(page.getByRole("heading", { name: "Shopping List", exact: true })).toBeVisible();
  await shot(page, "shop.png");
  const sections = page.locator("section h3");
  const aisles = await sections.count();
  for (const [index, file] of [[Math.min(3, aisles - 1), "aisles0.png"], [Math.min(6, aisles - 1), "aisles1.png"], [aisles - 1, "aisles2.png"]] as const) {
    await scrollToTop(sections.nth(index), 8);
    await shot(page, file);
  }
  const restock = page.getByRole("heading", { name: "Oils & condiments" });
  if (await restock.count()) {
    await scrollToTop(restock, 8);
    await shot(page, "restock.png");
  }
  await page.route("**/api/plan?week=*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.shopping = [];
    await route.fulfill({ response, json });
  });
  await page.goto("/shopping");
  await expect(page.getByText("Nothing to buy: your pantry covers this week.")).toBeVisible();
  await shot(page, "emptyShop.png");
  await page.unrouteAll();
});

test("Plan my week", async ({ page }) => {
  await logIn(page);
  const nextWeek = addDays(thisMonday(), 7);
  await planBatch(page.request, /farro/i, nextWeek, addDays(nextWeek, 1));
  await planBatch(page.request, /kraut|cabbage/i, nextWeek, addDays(nextWeek, 1));
  await page.goto("/plan");
  await button(page, "Next week").click();
  await expect(page.getByText("Nothing planned for this week yet.")).toBeVisible();
  // The preps already planned for that week need shopping before anything else is planned.
  await shot(page, "batchShop.png");
  await button(page, "Plan my week").click();
  await expect(page.getByRole("heading", { name: "Anything new?" })).toBeVisible();
  await shot(page, "newFood.png");
  await button(page, "Photo", false).click();
  await shot(page, "foodPhoto.png");
  await button(page, "By hand", false).click();
  await shot(page, "foodHand.png");
  await button(page, "Type", false).click();
  await page.getByLabel("What do you have?").fill("3 carrots, bunch of kale, cumin");
  await button(page, "Read items").click();
  await expect(page.getByRole("list", { name: "Items to save" })).toBeVisible();
  await shot(page, "reviewFood.png");
  await page.getByRole("button", { name: "Cancel" }).first().click();
  await page.route("**/api/pantry/parse", async (route) => route.fulfill({ json: { items: [], note: null } }));
  await page.getByLabel("What do you have?").fill("hello there");
  await button(page, "Read items").click();
  await expect(page.getByText(/No food found/)).toBeVisible();
  await shot(page, "noFood.png");
  await page.unrouteAll();
  await page.getByRole("button", { name: "Cancel" }).first().click();

  // The preps the week is built around.
  const preps = page.getByRole("heading", { name: "This week's preps" });
  await expect(page.getByRole("list", { name: "Preps to plan around" })).toBeVisible();
  await scrollToTop(preps, 8);
  await shot(page, "plan.png");
  const first = page.getByRole("list", { name: "Preps to plan around" }).getByRole("listitem").first();
  await scrollToTop(first, 8);
  await shot(page, "prepChoice.png");
  await scrollToTop(page.getByLabel("Add another prep"), 100);
  await shot(page, "addPrepSheet.png");

  // Planning, slowly, then a failure and its retry, then the meals.
  let attempts = 0;
  await page.route("**/api/plan", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    attempts += 1;
    if (attempts === 1) {
      await new Promise((resolve) => setTimeout(resolve, 9500));
      return route.continue();
    }
    if (attempts === 2) return route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } });
    return route.continue();
  });
  await button(page, "Make the plan").click();
  await expect(page.getByText(/Still working \(\d+ s\)/)).toBeVisible({ timeout: 20_000 });
  await shot(page, "planning.png");
  await shot(page, "planWaiting.png");
  await expect(button(page, "Re-plan unlocked")).toBeVisible({ timeout: 30_000 });
  await shot(page, "review.png");
  await shot(page, "Review-updated.png");
  await button(page, "Re-plan unlocked").click();
  await expect(button(page, "Re-plan unlocked")).toBeEnabled();
  await page.unrouteAll();
});

test("Plan my week: a plan that fails", async ({ page }) => {
  await logIn(page);
  await page.goto("/plan");
  await button(page, "Next week").click();
  await button(page, "Next week").click();
  await button(page, "Plan my week").click();
  await page.route("**/api/plan", async (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } }) : route.continue(),
  );
  await button(page, "Make the plan").click();
  await expect(button(page, "Try again")).toBeVisible();
  await shot(page, "planFailure.png");
  await page.unrouteAll();
});

test("Prep and batches", async ({ page }) => {
  await logIn(page);
  await planBatch(page.request, /farro/i, thisMonday(), todayDate());
  await planBatch(page.request, /kraut/i, thisMonday(), todayDate());
  await planBatch(page.request, /roasted root/i, thisMonday(), todayDate());
  await page.goto("/prep");
  await expect(page.getByRole("heading", { name: "Templates" })).toBeVisible();
  const planned = page.getByRole("list", { name: "Planned batches" });
  await scrollHome(page);
  await shot(page, "prep.png");
  await scrollToTop(planned, 40);
  await shot(page, "planned.png");
  const farro = planned.getByRole("listitem").filter({ hasText: /farro/i }).first();
  await button(farro, "Made it").click();
  await expect(farro.getByLabel(/How much did it make/)).toBeVisible();
  await scrollToTop(farro, 40);
  await shot(page, "made.png");
  await farro.getByLabel(/How much did it make/).fill("-3");
  await button(farro, "Add to pantry").click();
  await shot(page, "badWeight.png");
  await farro.getByLabel(/How much did it make/).fill("430");
  const something = farro.getByLabel("Add another pantry item");
  if (await something.count()) {
    await something.selectOption({ index: 1 });
    await scrollToTop(farro.getByLabel("Add another pantry item"), 200);
  }
  await shot(page, "batchSub.png");
  await page.route("**/api/prep/batches/*/make*", (route) => route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } }));
  await button(farro, "Add to pantry").click();
  await expect(page.getByText("Something went wrong. Please try again.")).toBeVisible();
  await shot(page, "batchError.png");
  await page.unrouteAll();
  await button(farro, "Cancel").click();

  const kraut = planned.getByRole("listitem").filter({ hasText: /sauerkraut/i }).first();
  await button(kraut, "Started it").click();
  await scrollToTop(kraut, 40);
  await shot(page, "started.png");
  await button(kraut, "Cancel").click();

  await scrollToTop(kraut, 40);
  await shot(page, "fermentPlan.png");
  const removable = planned.getByRole("button", { name: "Remove batch" }).first();
  await scrollToTop(removable, 200);
  await shot(page, "removeBatch.png");
  await removable.click();
  await shot(page, "batchRemoved.png");

  const templates = page.getByRole("list", { name: "Grains" });
  await scrollToTop(templates, 80);
  await shot(page, "template.png");
  const rice = templates.getByRole("listitem").first();
  await rice.getByRole("button", { expanded: false }).first().click();
  await scrollToTop(rice, 40);
  await shot(page, "templateEdit.png");
  await button(rice, "Edit").click();
  await scrollToTop(rice, 40);
  await shot(page, "yield.png");
  await button(rice, "Cancel").click();
  const ferments = page.getByRole("list", { name: "Ferments" });
  const sauerkraut = ferments.getByRole("listitem").first();
  await sauerkraut.getByRole("button", { expanded: false }).first().click();
  await button(sauerkraut, "Edit").click();
  await scrollToTop(sauerkraut.getByLabel("Days to ferment"), 120);
  await shot(page, "fermentEdit.png");
  await button(sauerkraut, "Cancel").click();
  await button(page, "New template").click();
  await scrollToTop(page.getByRole("heading", { name: "New template" }), 40);
  await shot(page, "newTemplate.png");
});

test("Recipe library", async ({ page }) => {
  await logIn(page);
  await page.goto("/library");
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const cards = page.getByRole("list", { name: "Recipes" }).locator(":scope > li");
  await expect(cards.first()).toBeVisible();
  await shot(page, "libraryPage.png");
  await page.getByLabel("Search").fill("zzzz");
  await expect(page.getByText(/No cards match/)).toBeVisible();
  await shot(page, "noCards.png");
  await page.getByLabel("Search").fill("");
  await scrollToTop(page.getByLabel("Search"), 60);
  await shot(page, "filters.png");

  // Links added, one that reads and one left blank.
  await scrollToTop(page.getByLabel("Add recipes by link"), 60);
  await shot(page, "paste.png");
  await page.getByLabel("Add recipes by link").fill(`https://blog.example.com/a-page-that-is-not-there-with-a-very-long-address-to-wrap-${Date.now()}`);
  await button(page, "Add to library").click();
  await expect(page.getByRole("list", { name: "Added links" })).toBeVisible();
  await shot(page, "unread.png");
  const blank = cards.filter({ hasText: "Blank card" }).first();
  await blank.getByRole("button", { expanded: false }).click();
  await scrollToTop(blank, 40);
  await shot(page, "blankCard.png");
  await button(blank, "Edit").click();
  await scrollToTop(blank, 40);
  await shot(page, "editor.png");
  await button(blank, "Cancel").click();
  await button(blank, "Delete").click();
  await shot(page, "deleteCard.png");
  await button(blank, "Tap again to delete").click();

  const salad = cards.filter({ hasText: "Radish & herb salad" }).first();
  await salad.getByRole("button", { expanded: false }).click();
  await scrollToTop(salad, 40);
  await shot(page, "recipe.png");
  await shot(page, "perServing.png");
  await button(salad, "Edit").click();
  await scrollToTop(salad.getByLabel("Ingredient 1 name"), 120);
  await shot(page, "editIngredients.png");
  await button(salad, "Cancel").click();
  const extra = cards.filter({ hasText: "Lemony greens" }).first();
  await extra.getByRole("button", { expanded: false }).click();
  await scrollToTop(extra, 40);
  await shot(page, "extraCard.png");
  await page.route("**/api/library*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    if (Array.isArray(json.cards)) json.cards = [];
    await route.fulfill({ response, json });
  });
  await page.goto("/library");
  await expect(page.getByText("Your library is empty")).toBeVisible();
  await shot(page, "libEmpty.png");
  await page.unrouteAll();
});

test("Import, save button setup, saving a recipe", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await logIn(page);
  await page.goto("/library/import");
  await expect(page.getByRole("heading", { name: "Import a file" })).toBeVisible();
  await shot(page, "importFile.png");
  const lines = Array.from({ length: 6 }, (_, index) =>
    JSON.stringify({
      url: `https://recipes.example.com/shots-import-${index}-${Date.now()}`,
      title: `Shots import ${index + 1}`,
      ingredients: ["2 carrots", "1 onion", "1 cup rice"],
      category: "Dinner",
    }),
  ).join("\n");
  await page.getByLabel("Recipe file").setInputFiles({ name: "recipes.jsonl", mimeType: "application/jsonl", buffer: Buffer.from(`${lines}\nnot a recipe\n`) });
  await button(page, "Import").click();
  const summary = page.getByRole("region", { name: "This import" });
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await scrollToTop(summary, 40);
  await shot(page, "reading.png");
  await expect(summary.getByText(/The AI has read all/)).toBeVisible({ timeout: 60_000 });
  await scrollToTop(summary, 40);
  await shot(page, "importDone.png");
  const earlier = page.getByRole("list", { name: "Earlier imports" });
  if (await earlier.count()) {
    await scrollToTop(earlier, 100);
    await shot(page, "earlier.png");
  }
  await page.route("**/api/import", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } }) : route.continue()));
  await page.getByLabel("Recipe file").setInputFiles({ name: "again.jsonl", mimeType: "application/jsonl", buffer: Buffer.from(lines) });
  await button(page, "Import").click();
  await expect(page.getByRole("alert")).toBeVisible({ timeout: 15_000 });
  await shot(page, "importError.png");
  await page.unrouteAll();

  // The save button.
  await page.goto("/library/save-button");
  await expect(page.getByRole("heading", { name: "Set up the save button" })).toBeVisible();
  await shot(page, "saveSetup.png");
  await scrollToTop(page.getByRole("heading", { name: "iPhone and iPad" }), 8);
  await shot(page, "ios.png");
  await scrollToTop(page.getByRole("heading", { name: "Mac or PC" }), 8);
  await shot(page, "desktop.png");
  await button(page, "Copy the bookmark for a computer").click();
  await expect(page.getByText("Copied.").first()).toBeVisible();
  await shot(page, "copied.png");
  await scrollToTop(page.getByRole("heading", { name: "Android Chrome" }), 8);
  await shot(page, "android.png");
  await scrollToTop(page.getByRole("heading", { name: "Save key" }), 8);
  await shot(page, "saveKey.png");
  await button(page, "New save key").click();
  await shot(page, "keyConfirm.png");
  await button(page, "Tap again for a new key").click();
  await expect(page.getByText(/New key made/)).toBeVisible();
  await shot(page, "keyDone.png");

  // Saving a recipe, from the button: the key is the one the page was set up with.
  const key = await page.evaluate(async () => (await fetch("/api/save-key", { method: "POST" }).then((r) => r.json())).key as string);
  const recipe = { url: `https://recipes.example.com/shots-save-${Date.now()}`, title: "Radish & herb salad", ingredients: ["2 carrots", "1 onion"], keywords: ["Lunch"] };
  const fragment = (value: unknown) => `#${encodeURIComponent(JSON.stringify(value))}`;
  await page.goto(`/save${fragment({ k: "not-the-key", d: recipe })}`);
  await expect(page.getByRole("heading", { name: "Save this recipe?" })).toBeVisible();
  await shot(page, "saveAsk.png");
  await button(page, "Cancel").click();
  await expect(page.getByRole("heading", { name: "Not saved" })).toBeVisible();
  await shot(page, "cancelSave.png");
  await page.goto(`/save${fragment({ k: key, d: { ...recipe, title: "Radish & herb salad (saved)" } })}`);
  await expect(page.getByRole("heading", { name: /^Saved: / })).toBeVisible();
  await shot(page, "savedRecipe.png");
  await button(page, "Undo").click();
  await expect(page.getByRole("heading", { name: "Save undone" })).toBeVisible();
  await shot(page, "undone.png");
  await page.goto(`/save${fragment({ k: key, d: { ...recipe, title: "Radish & herb salad (saved)" } })}`);
  await expect(page.getByRole("heading", { name: /^Saved: / })).toBeVisible();
  await page.goto(`/save${fragment({ k: key, d: { ...recipe, title: "Radish & herb salad (saved)" } })}`);
  await expect(page.getByRole("heading", { name: "Already saved" })).toBeVisible();
  await shot(page, "already.png");
  await page.goto(`/save${fragment({ k: key, d: { url: "javascript:alert(1)", title: "x", ingredients: [] } })}`);
  await expect(page.getByRole("heading", { name: "Not saved" })).toBeVisible();
  await shot(page, "notSaved.png");
  await page.goto(`/save${fragment({ k: key, d: { url: recipe.url + "-empty", title: "Empty", ingredients: [] } })}`);
  await shot(page, "noLines.png");
  await page.goto("/save");
  await shot(page, "nothing.png");
  await page.route("**/api/save", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.continue();
  });
  await page.goto(`/save${fragment({ k: key, d: { ...recipe, url: recipe.url + "-slow", title: "Slow soup" } })}`);
  await shot(page, "savingRecipe.png");
  await page.unrouteAll();
});

test("Foods", async ({ page }) => {
  await logIn(page);
  await page.goto("/foods");
  await expect(page.getByRole("heading", { name: "Foods", exact: true })).toBeVisible();
  const lookUp = page.getByRole("button", { name: /^Look up \d+ pantry/ });
  if (await lookUp.count()) await lookUp.click();
  await expect(page.getByRole("list", { name: "Matched" })).toBeVisible({ timeout: 15_000 });
  await shot(page, "exampleFoods.png");
  await scrollHome(page);
  await shot(page, "foods.png");
  const matched = page.getByRole("list", { name: "Matched" });
  const carrots = matched.getByRole("listitem").filter({ hasText: /carrots/i }).first();
  await carrots.getByRole("button", { expanded: false }).first().click();
  await scrollToTop(carrots, 40);
  await shot(page, "match.png");
  await carrots.getByLabel("Search for a different food").fill("carrots");
  await button(carrots, "Search").click();
  await expect(page.getByRole("list", { name: "Search results" })).toBeVisible();
  await scrollToTop(page.getByRole("list", { name: "Search results" }), 80);
  await shot(page, "foodSearch.png");
  await shot(page, "foodResult.png");
  const details = carrots.getByText(/^All nutrients per 100 g/);
  if (await details.count()) {
    await details.click();
    await scrollToTop(details, 40);
    await shot(page, "nutrients.png");
  }
  await button(carrots, "Nothing fits").click();
  const unmatched = page.getByRole("list", { name: "Needs a match" });
  await expect(unmatched).toBeVisible();
  await scrollToTop(unmatched, 40);
  await shot(page, "noMatch.png");
  const again = unmatched.getByRole("listitem").filter({ hasText: /carrots/i }).first();
  await again.getByRole("button", { expanded: false }).first().click();
  await page.getByRole("list", { name: "Search results" }).count();
  await again.getByLabel("Search for a different food").fill("carrots");
  await button(again, "Search").click();
  await page.getByRole("list", { name: "Search results" }).getByRole("button").first().click();
  await expect(page.getByRole("list", { name: "Matched" }).getByText("Checked by you").first()).toBeVisible();
  await page.route("**/api/foods", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.foods = [];
    json.pantryToMatch = 0;
    await route.fulfill({ response, json });
  });
  await page.goto("/foods");
  await expect(page.getByText("Nothing to match yet.")).toBeVisible();
  await shot(page, "emptyFoods.png");
  await page.unrouteAll();
});

test("Notes", async ({ page }) => {
  await logIn(page);
  await page.goto("/notes");
  await expect(page.getByRole("heading", { name: "Notes", exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Whose notes" })).toBeVisible();
  await page.getByLabel(/^Quick log/).fill("2 eggs and toast");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("list", { name: "Eaten" }).getByRole("listitem").first()).toBeVisible();
  await page.getByLabel(/^Quick log/).fill("burrito bowl from a restaurant");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("listitem", { name: "burrito bowl from a restaurant" })).toBeVisible();
  await scrollHome(page);
  await shot(page, "notes.png");
  await shot(page, "totals.png");
  const eaten = page.getByRole("list", { name: "Eaten" });
  await scrollToTop(eaten, 60);
  await shot(page, "estimate.png");
  await scrollToTop(page.getByRole("listitem", { name: "2 eggs and toast" }), 40);
  await shot(page, "breakdown.png");
  const micro = page.getByText("Micronutrients", { exact: true });
  if (await micro.count()) {
    await micro.click();
    await scrollToTop(micro, 40);
    await shot(page, "micro.png");
  }
  await scrollToTop(page.getByRole("list", { name: "Last 7 days" }), 60);
  await shot(page, "seven.png");
  await scrollToTop(page.getByLabel(/^Quick log/), 100);
  await shot(page, "quick.png");
  // Whose notes: the person is switched apart from the day.
  await scrollHome(page);
  await page.getByRole("group", { name: "Whose notes" }).getByRole("button").nth(1).click();
  await shot(page, "notesSam.png");
  await button(page, "Previous day").click();
  await shot(page, "notesPrev.png");
  await button(page, "Next day").click();
  await button(page, "Next day").click();
  await expect(page.getByText("Nothing logged.")).toBeVisible();
  await shot(page, "notesNext.png");
  await shot(page, "notesEmpty.png");
  // Barcode lookup by typed number.
  await page.getByRole("button", { name: "Scan a barcode" }).click();
  await scrollToTop(page.getByRole("heading", { name: "Scan a barcode" }), 40);
  await shot(page, "scanner.png");
  await page.getByLabel("Or type the number under it").fill("4006381333931");
  await button(page, "Look up").click();
  await expect(page.getByText("isn't in the USDA database")).toBeVisible();
  await shot(page, "barcodeMissing.png");
  await page.getByLabel("Or type the number under it").fill("036000291452");
  await button(page, "Look up").click();
  await expect(page.getByText("Example oat bar (Sample Foods)")).toBeVisible();
  await shot(page, "barcodeGrams.png");
  await page.getByLabel("How many").fill("2");
  await shot(page, "barcodeAmount.png");
  await button(page, "Add to notes").click();
  const bar = page.getByRole("listitem", { name: "Example oat bar (Sample Foods)" });
  await scrollToTop(bar, 40);
  await shot(page, "scanned.png");
  await bar.getByRole("button", { name: "Where these numbers come from" }).click();
  await shot(page, "usdaLabel.png");
  await page.getByRole("button", { name: "Done" }).click();
  // A load that fails.
  await page.route("**/api/intake?*", (route) => route.abort("failed"));
  await page.goto("/notes");
  await expect(page.getByRole("button", { name: "Load again" })).toBeVisible();
  await shot(page, "notesLoading.png");
  await page.unrouteAll();
});

test("Profile", async ({ page }) => {
  await logIn(page);
  await page.goto("/profile");
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
  await shot(page, "profile.png");
  const alex = page.getByRole("button", { name: /^Alex/ }).first();
  await alex.click();
  await scrollToTop(alex, 8);
  await shot(page, "person.png");
  await scrollToTop(page.getByRole("heading", { name: "Hard rules" }).first(), 8).catch(() => undefined);
  await shot(page, "hard.png");
  await scrollToTop(page.getByRole("heading", { name: /Tastes and targets/ }).first(), 8).catch(() => undefined);
  await shot(page, "tastes.png");
  await scrollToTop(page.getByRole("heading", { name: /Kitchen/ }).first(), 8);
  await shot(page, "kitchen.png");
  await scrollToTop(page.getByRole("heading", { name: /Packed lunches/ }).first(), 8);
  await shot(page, "packed.png");
  await scrollHome(page);
  await page.getByRole("button", { name: /^Sam/ }).first().click();
  await shot(page, "sam.png");
  await scrollToTop(page.getByRole("heading", { name: "Add a person" }), 40);
  await shot(page, "addPeople.png");
  await page.getByRole("button", { name: "Metric" }).first().click().catch(() => undefined);
  await shot(page, "profileSaved.png");
});

test("Navigation, shared states and page errors", async ({ page }) => {
  test.setTimeout(90_000);
  await logIn(page);
  await page.goto("/today");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("dialog", { name: "Kitchen notebook" });
  await expect(menu).toBeVisible();
  await shot(page, "menu.png");
  await menu.getByRole("button", { name: /Table scene/ }).click();
  await expect(page.getByRole("dialog", { name: "Table scene" })).toBeVisible();
  await shot(page, "Table-scenes.png");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Recipe library" }).click();
  await expect(page.getByRole("dialog", { name: "Recipe library" })).toBeVisible();
  await shot(page, "Library.png");
  await page.keyboard.press("Escape");

  // Saving, and a save that fails, on Today.
  const meal = page.getByRole("listitem", { name: /dinner/i }).first();
  await meal.getByRole("button", { expanded: false }).first().click();
  await page.route("**/api/plan/meals/*", async (route) => {
    if (route.request().method() === "GET") return route.continue();
    await new Promise((resolve) => setTimeout(resolve, 2500));
    return route.fulfill({ status: 500, json: { error: "Couldn't reach the app. Check your connection and try again." } });
  });
  const lock = meal.getByRole("button", { name: /^(Lock|Unlock)/ }).first();
  await lock.click();
  await expect(page.getByText("Saving…").first()).toBeVisible();
  await shot(page, "saving.png");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 15_000 });
  await shot(page, "saveFailed.png");
  await page.unrouteAll();
  await page.getByRole("button", { name: "Dismiss" }).click();

  // A list that did not load.
  await page.route("**/api/breakfasts", (route) => route.abort("failed"));
  await page.goto("/");
  await page.getByRole("button", { name: /^My breakfasts/ }).click();
  await expect(page.getByText("My breakfasts didn't load.")).toBeVisible();
  await shot(page, "notLoaded.png");
  await page.unrouteAll();

  // The design page for fields, controls and notices.
  await page.goto("/design");
  await shot(page, "controls.png");
  await scrollToTop(page.getByText("Not counted: lemon dressing."), 60);
  await shot(page, "notices.png");

  // Page errors.
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await shot(page, "missing.png");
  await page.getByRole("link", { name: "Go to your week" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  // A page that breaks while it is on screen: what it reads can't be drawn.
  await page.route("**/api/prep?week=*", (route) => route.fulfill({ json: { week: "2026-12-14", weekPlanned: false, templates: null, batches: null, units: "us" } }));
  await page.goto("/prep");
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await page.unrouteAll();
  await shot(page, "errorPage.png");
});

test("More states: batches in progress, library reading, import, copy failure, camera", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await logIn(page);

  // Batches: the pantry being checked, a take that is not a number, freezer, saving, saved.
  await planBatch(page.request, /farro/i, thisMonday(), todayDate());
  await planBatch(page.request, /kraut/i, thisMonday(), todayDate());
  await page.goto("/prep");
  const planned = page.getByRole("list", { name: "Planned batches" });
  const farro = planned.getByRole("listitem").filter({ hasText: /farro/i }).first();
  await page.route("**/api/prep/batches/*/make*", async (route) => {
    if (route.request().method() === "GET") await new Promise((resolve) => setTimeout(resolve, 3000));
    return route.continue();
  });
  await button(farro, "Made it").click();
  await expect(page.getByText("Checking your pantry…").first()).toBeVisible();
  await scrollToTop(farro, 40);
  await shot(page, "batchWorking.png");
  await expect(farro.getByLabel(/How much did it make/)).toBeVisible({ timeout: 15_000 });
  await page.unrouteAll();
  const take = farro.getByRole("list", { name: "From the pantry" }).getByRole("textbox").first();
  if (await take.count()) {
    await take.fill("-1");
    await button(farro, "Add to pantry").click();
    await scrollToTop(farro.getByRole("alert").first(), 200);
    await shot(page, "batchBadTake.png");
    await take.fill("");
  }
  const dry = farro.getByRole("button", { name: "Already cooked" });
  if (await dry.count()) {
    await dry.click();
    await scrollToTop(dry, 200);
    await shot(page, "alreadyCooked.png");
  }
  const freezer = farro.getByRole("button", { name: "Freezer", exact: true });
  if (await freezer.isEnabled()) {
    await freezer.click();
    await scrollToTop(freezer, 200);
    await shot(page, "batchFreezer.png");
    await farro.getByRole("button", { name: "Fridge", exact: true }).click();
  }
  await farro.getByLabel(/How much did it make/).fill("430");
  await page.route("**/api/prep/batches/*/make*", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 3000));
    return route.continue();
  });
  await button(farro, "Add to pantry").click();
  await expect(page.getByText("Adding it to your pantry…")).toBeVisible();
  await shot(page, "batchAdding.png");
  await expect(page.getByRole("list", { name: "Made batches" })).toBeVisible({ timeout: 15_000 });
  await page.unrouteAll();
  await scrollToTop(page.getByRole("list", { name: "Made batches" }), 60);
  await shot(page, "batchSaved.png");
  await shot(page, "madeBatch.png");

  // A ferment: an invalid yield, a failed start, a slow start, then started.
  const kraut = planned.getByRole("listitem").filter({ hasText: /sauerkraut/i }).first();
  await button(kraut, "Started it").click();
  await kraut.getByLabel(/How much will it make/).fill("abc");
  await button(kraut, "Add to pantry").click();
  await scrollToTop(kraut.getByLabel(/How much will it make/), 200);
  await shot(page, "startedError.png");
  await kraut.getByLabel(/How much will it make/).fill("800");
  await page.route("**/api/prep/batches/*/make*", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } }) : route.continue()));
  await button(kraut, "Add to pantry").click();
  await expect(page.getByText("Something went wrong. Please try again.")).toBeVisible();
  await shot(page, "startFailed.png");
  await page.unrouteAll();
  await page.route("**/api/prep/batches/*/make*", async (route) => {
    if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 3000));
    return route.continue();
  });
  await button(kraut, "Add to pantry").click();
  await expect(page.getByText("Adding it to your pantry…")).toBeVisible();
  await shot(page, "startWorking.png");
  await expect(page.getByRole("list", { name: "Made batches" }).getByText(/sauerkraut/i)).toBeVisible({ timeout: 15_000 });
  await page.unrouteAll();
  await scrollToTop(page.getByRole("list", { name: "Made batches" }), 60);
  await shot(page, "fermenting.png");
  await page.goto("/");
  const preps = page.getByRole("heading", { name: "This week's preps" });
  if (await preps.count()) {
    await scrollToTop(preps, 20);
    await shot(page, "prepSummary.png");
  }

  // The pantry in the cook panel: something else used.
  await page.goto("/today");
  const dinner = page.getByRole("listitem", { name: /dinner/i }).first();
  await dinner.getByRole("button", { expanded: false }).first().click();
  if (await button(dinner, "Cooked").count()) {
    await button(dinner, "Cooked").click();
    const other = dinner.getByLabel("Add another pantry item");
    if (await other.count()) {
      await other.selectOption({ index: 1 });
      await scrollToTop(dinner.getByLabel("Add another pantry item"), 300);
      await shot(page, "substitute.png");
    }
    await dinner.getByRole("button", { name: "Cancel" }).click();
  }

  // Library: a card still being opened, a card to check, the original lines.
  await page.goto("/library");
  const cards = page.getByRole("list", { name: "Recipes" }).locator(":scope > li");
  const salad = cards.filter({ hasText: "Radish & herb salad" }).first();
  // "Opening…" shows only for the slim cards of a library of hundreds, so it is not reached here.
  await salad.getByRole("button", { expanded: false }).click();
  await expect(salad.getByText("For one serving")).toBeVisible();
  const lines = salad.getByText("As the recipe lists them").first();
  if (await lines.count()) {
    await lines.click();
    await scrollToTop(lines, 40);
    await shot(page, "originalLines.png");
  }
  await page.route("**/api/library*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    if (Array.isArray(json.cards)) json.cards = json.cards.map((card: Json, index: number) => (index === 0 ? { ...card, check: card.check ?? { reason: "The quantities look odd.", ingredient: 0 } } : card));
    await route.fulfill({ response, json });
  });
  await page.goto("/library");
  await expect(page.getByText("Check this one").first()).toBeVisible().catch(() => undefined);
  await shot(page, "checkCard.png");
  await page.unrouteAll();

  // Import: earlier imports, reading stopped.
  await page.goto("/library/import");
  const earlier = page.getByRole("list", { name: "Earlier imports" });
  if (await earlier.count()) {
    await scrollToTop(earlier, 100);
    await shot(page, "earlier.png");
  }
  const lines2 = Array.from({ length: 4 }, (_, index) =>
    JSON.stringify({ url: `https://recipes.example.com/shots-paused-${index}-${Date.now()}`, title: `Paused import ${index + 1}`, ingredients: ["1 onion"], category: "Dinner" }),
  ).join("\n");
  await page.route("**/api/import/*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return route.continue();
  });
  await page.getByLabel("Recipe file").setInputFiles({ name: "slow.jsonl", mimeType: "application/jsonl", buffer: Buffer.from(lines2) });
  await button(page, "Import").click();
  await shot(page, "uploading.png");
  const stop = button(page, "Stop reading");
  if (await stop.isVisible({ timeout: 20_000 }).catch(() => false)) {
    await stop.click();
    await expect(button(page, "Carry on reading")).toBeVisible();
    await shot(page, "paused.png");
  }
  await page.unrouteAll();

  // Save button: a copy that fails, and a new key that fails.
  await page.goto("/library/save-button");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) }, configurable: true });
  });
  await button(page, "Copy the bookmark for a computer").click();
  await expect(page.getByText(/Couldn't copy it for you/)).toBeVisible();
  await shot(page, "copyError.png");
  const show = page.getByText("Show the script").first();
  if (await show.count()) {
    await show.click();
    await scrollToTop(show, 60);
    await shot(page, "script.png");
  }
  await scrollToTop(page.getByText("Or as a Safari bookmark"), 40);
  await shot(page, "bookmark.png");
  await page.route("**/api/save-key", (route) => route.abort("failed"));
  await scrollToTop(page.getByRole("heading", { name: "Save key" }), 8);
  await button(page, "New save key").click();
  await button(page, "Tap again for a new key").click();
  await expect(page.getByText(/Couldn't make a new key/)).toBeVisible();
  await shot(page, "keyFailed.png");
  await page.unrouteAll();

  // Notes: the camera cannot start; Profile: foods blocked.
  await page.goto("/notes");
  await page.getByRole("button", { name: "Scan a barcode" }).click();
  const useCamera = page.getByRole("button", { name: "Use the camera" });
  if (await useCamera.count()) await useCamera.click();
  await expect(page.getByText(/camera/i).first()).toBeVisible();
  await shot(page, "noCamera.png");
  await page.goto("/profile");
  await page.getByRole("button", { name: /^Alex/ }).first().click();
  const blocked = page.getByText(/Foods blocked|Blocked foods|Never eats|Foods this person can't eat/i).first();
  if (await blocked.count()) await scrollToTop(blocked, 40);
  await shot(page, "blocked.png");

  // The extra picker's own name, the shopping list's last section, and the review states.
  await page.goto("/shopping");
  const sections = page.locator("section h3");
  const total = await sections.count();
  if (total) {
    await scrollToTop(sections.nth(total - 1), 8);
    await shot(page, "aisles2.png");
  }
  await browser.contexts();
});
