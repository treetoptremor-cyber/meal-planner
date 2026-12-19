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
  const dialog = page.getByRole("dialog");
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
  await button(lunch, "Give it its own meal").click();
  await expect(button(dialog, "Choose for me", false)).toBeVisible();
  await shot(page, "ownMeal.png");
  await page.keyboard.press("Escape");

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
  await button(dialog, "Choose for me", false).click();
  await expect(button(lunch, "Use leftovers")).toBeVisible();
  await scrollToTop(lunch, 80);
  await shot(page, "useLeftovers.png");
  await scrollToTop(lunch, 0);
  await shot(page, "mealOpen.png");
  await button(lunch, "Recipe notes").click();
  await expect(dialog).toBeVisible();
  await shot(page, "Food-notes.png");
  await page.keyboard.press("Escape");

  await lunch.getByRole("button", { name: "Where these numbers come from" }).click();
  await expect(page.getByRole("dialog", { name: "Where these numbers come from" })).toBeVisible();
  await shot(page, "usdaNote.png");
  await page.keyboard.press("Escape");

  await scrollToTop(lunch);
  await button(lunch, "Who's eating").click();
  await expect(button(dialog, "Done")).toBeVisible();
  await shot(page, "diners.png");
  await button(dialog, "Done").click();

  await button(lunch, "Lock").click();
  await expect(button(lunch, "Unlock")).toBeVisible();
  await scrollToTop(lunch);
  await shot(page, "locked.png");
  await button(lunch, "Unlock").click();

  await button(lunch, "Cooked").click();
  await expect(button(dialog, "Confirm cooked")).toBeVisible();
  await shot(page, "cooking.png");
  await button(dialog, "Used something else?").click();
  const substitute = page.getByRole("dialog", { name: "Used something else?" });
  const amount = substitute.getByRole("textbox");
  await amount.fill("1,2.5");
  await button(substitute, "Add").click();
  await expect(amount).toBeFocused();
  await expect(substitute.getByRole("alert")).toBeVisible();
  await amount.fill("1,5");
  await shot(page, "substitute.png");
  await button(substitute, "Add").click();
  const added = dialog.getByRole("list", { name: "From the pantry" }).getByRole("textbox").last();
  await expect(added).toHaveValue("1,5");
  await added.fill("0");
  await button(dialog, "Confirm cooked").click();
  await expect(button(lunch, "Undo cooking")).toBeVisible();
  await scrollToTop(lunch);
  await shot(page, "cookedMeal.png");
  await button(lunch, "How was it?").click();
  await shot(page, "rating.png");
  for (const [rating, file] of [["Loved it", "rating0.png"], ["It was fine", "rating1.png"], ["Not again", "rating2.png"]] as const) {
    await button(dialog, rating).click();
    await expect(button(dialog, rating)).toHaveAttribute("aria-pressed", "true");
    await shot(page, file);
  }
  await button(dialog, "Not again").click();
  await button(dialog, "Done").click();
  await button(lunch, "Who ate").click();
  await shot(page, "whoAte.png");
  await button(dialog, "Done").click();
  await button(lunch, "Undo cooking").click();
  await expect(button(lunch, "Cooked")).toBeVisible();

  // Breakfast: choosing one, and a new idea.
  const breakfast = meal(page, "breakfast");
  await breakfast.getByRole("button", { expanded: false }).first().click();
  await button(breakfast, "Choose a breakfast").click();
  await expect(dialog.getByLabel("Search your library")).toBeVisible();
  await shot(page, "chooseBreakfast.png");
  await page.keyboard.press("Escape");

  const dinner = meal(page, "dinner");
  await dinner.getByRole("button", { expanded: false }).first().click();
  await button(dinner, "Something new").click();
  await expect(button(dialog, "Write a new idea")).toBeVisible();
  await shot(page, "ideaMeal.png");
  await button(dialog, "Write a new idea").click();
  await expect(dinner.getByText("AI", { exact: true }).first()).toBeVisible();
  await scrollToTop(dinner);
  await shot(page, "aiMeal.png");

  await changePlan(page, plan => {
    const row = plan.days.find((day: Json) => day.date === todayDate()).meals.find((entry: Json) => entry.slot === "lunch");
    row.macros.unmatched = ["lemon dressing"];
    row.macros.incomplete = ["fiber"];
  });
  await page.goto("/today");
  await lunch.getByRole("button", { expanded: false }).first().click();
  await expect(lunch.getByText(/Not counted:/)).toBeVisible();
  await scrollToTop(lunch.getByText("Per serving"), 320);
  await shot(page, "mealNutrition.png");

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
          entry.ingredients = entry.ingredients.slice(0, 3);
          Object.assign(entry, { source: "library", kind: "idea", sourceUrl: "https://videos.example.com/watch?v=abc", sourceType: "youtube", checkLabels: true });
        }
      }
    }
  });
  await page.goto("/today");
  const video = meal(page, "dinner");
  await video.getByRole("button", { expanded: false }).first().click();
  await expect(video.getByRole("link", { name: "Watch the video" })).toBeVisible();
  await expect(video.locator(".notice-bad")).toContainText("Always check labels");
  await scrollToTop(video);
  await shot(page, "watch.png");
  await page.unrouteAll();
});

test("Extras", async ({ page }) => {
  await logIn(page);
  const dialog = page.getByRole("dialog");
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
  await expect(dialog.getByText(/No extras in your library yet/)).toBeVisible();
  await shot(page, "extraEmpty.png");
  await page.unrouteAll();
  await button(dialog, "Cancel").click();

  await button(lunch, "Add an extra").click();
  const picker = dialog;
  await expect(picker.getByRole("button", { name: /^Add Lemony greens$/ })).toBeVisible();
  await shot(page, "Extras.png");
  await picker.getByLabel("Search extras").fill("focaccia");
  await shot(page, "extraSearch.png");
  await picker.getByLabel("Search extras").fill("zzz");
  await expect(picker.getByText("No extras match that.")).toBeVisible();
  await shot(page, "extraNoMatch.png");
  await picker.getByLabel("Search extras").fill("greens");
  await picker.getByRole("button", { name: /^Add Lemony greens$/ }).click();

  const extra = lunch.getByRole("listitem", { name: "Extra: Lemony greens" });
  await extra.getByRole("button", { expanded: false }).click();
  await shot(page, "extraOpened.png");
  await button(dialog, "Remove").click();
  await expect(button(dialog, "Tap to remove")).toBeVisible();
  await shot(page, "extraRemove.png");
  await dialog.getByRole("button", { name: "Tap to remove" }).click();
  await expect(extra).toHaveCount(0);

  // An extra for the day: made, eaten, and the pantry shortfall when taking it.
  const day = page.getByRole("button", { name: /^Add an extra to / }).first();
  await day.click();
  await dialog.getByRole("button", { name: /^Add Lemony greens$/ }).click();
  const dayExtra = page.getByRole("listitem", { name: "Extra: Lemony greens" });
  await dayExtra.getByRole("button", { expanded: false }).click();
  await button(dialog, "Made it").click();
  await expect(button(dialog, "Confirm made")).toBeVisible();
  await shot(page, "extraTake.png");
  await button(dialog, "Confirm made").click();
  await expect(button(dialog, "Undo made")).toBeVisible();
  await shot(page, "extraMade.png");
  await button(dialog, "Ate it").click();
  await expect(button(dialog, "Not eaten after all")).toBeVisible();
  await shot(page, "extraEaten.png");
  await button(dialog, "Not eaten after all").click();
  await button(dialog, "Undo made").click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await dialog.getByRole("button", { name: "Tap to remove" }).click();
});

test("This Week", async ({ page }) => {
  await logIn(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /^Week of / })).toBeVisible();
  await shot(page, "week.png");
  await page.getByRole("button", { name: /^Thursday,/ }).click();
  await expect(button(page, "View meals & notes")).toBeVisible();
  await scrollToTop(page.locator(".week-day").first());
  await shot(page, "Week-expanded.png");

  await changePlan(page, plan => {
    plan.note = "Friday lunch needs a pick. No packed lunch fits everyone's rules.";
    plan.noBreakfasts = true;
  });
  await page.goto("/");
  await button(page, "Planning notes").click();
  await expect(page.getByText(/Friday lunch needs a pick/)).toBeVisible();
  await shot(page, "weekNotes.png");
  await button(page, "This Week").click();
  await button(page, "Before breakfasts").click();
  await shot(page, "beforeBreakfast.png");
  await page.unrouteAll();
  await page.goto("/");
  await button(page, "My breakfasts").click();
  await expect(page.getByText(/None yet. Without any/)).toBeVisible();
  await shot(page, "breakfastNone.png");
  await button(page, "Search your library").click();
  await page.getByLabel("Search your library").fill("pear");
  await shot(page, "breakfastLibrary.png");
  await button(page, "Add Pear & honey toast").click();
  await button(page, "Search your library").click();
  await page.getByLabel("Search your library").fill("eggs");
  await button(page, "Add Eggs and toast").click();
  await expect(page.getByRole("list", { name: "My breakfasts" })).toContainText("Eggs and toast");
  await shot(page, "breakfasts.png");
  await button(page, "Type breakfasts in").click();
  await page.getByLabel("Type breakfasts in").fill("oatmeal with banana\neggs and toast");
  await shot(page, "breakfastType.png");
  await button(page, "Read my breakfasts").click();
  await expect(page.getByLabel("Breakfast 1 name")).toBeVisible();
  await shot(page, "breakfastReview.png");
  await button(page, "Cancel").click();
  await button(page, "Close").click();
  await button(page, "This Week").click();

  // An unsafe breakfast can stay on the household list, but not on that person's morning.
  await page.route("**/api/breakfasts", async route => {
    const response = await route.fetch();
    const json = await response.json();
    json.mine[0] = { ...json.mine[0], title: "Peanut butter toast", keyIngredients: ["peanuts", "toast"], breaks: ["Alex: Peanuts"] };
    await route.fulfill({ response, json });
  });
  await button(page, "My breakfasts").click();
  await expect(page.getByText(/Not safe for Alex/)).toBeVisible();
  await page.getByRole("button", { name: /^Peanut butter toast/ }).click();
  await expect(page.getByText("Leave this one out")).toBeVisible();
  await shot(page, "breakfastAllergy.png");
  await button(page, "My breakfasts").click();
  await page.unrouteAll();
  await button(page, "This Week").click();
  await button(page, "Extras for the week").click();
  await button(page, "Add an extra for the week").click();
  await button(page, "Add Seeded focaccia").click();
  const bread = page.getByRole("listitem", { name: "Extra: Seeded focaccia" });
  await expect(bread).toBeVisible();
  await shot(page, "weekExtras.png");
  await bread.getByRole("button", { expanded: false }).click();
  await button(page, "Remove").click();
  await button(page, "Tap to remove").click();
  await button(page, "This Week").click();
  await button(page, "Next week").click();
  await expect(page.getByText("Nothing planned for this week yet.")).toBeVisible();
  await shot(page, "followingWeek.png");
  await button(page, "Previous week").click();
  await expect(button(page, "Planning notes")).toBeVisible();
  const previousWeek = addDays(thisMonday(), -7);
  const prior = await page.request.post("/api/plan", { data: { week: previousWeek, today: previousWeek } });
  expect(prior.ok(), await prior.text()).toBe(true);
  await button(page, "Previous week").click();
  await expect(page.getByRole("list", { name: "Dinners this week" }).getByRole("listitem")).toHaveCount(7);
  await expect(page.getByRole("heading", { name: "Previous week" })).toBeVisible();
  await shot(page, "previousWeek.png");
  await button(page, "Next week").click();
  await button(page, "Re-plan unlocked").click();
  await expect(page.getByText(/Locked meals stay/)).toBeVisible();
  await shot(page, "replan.png");
  await button(page, "Cancel").click();
  await changePlan(page, plan => { plan.planned = false; plan.days = []; });
  await page.goto("/");
  await expect(page.getByText("Nothing planned for this week yet.")).toBeVisible();
  await shot(page, "emptyWeek.png");
  await page.unrouteAll();
  await planBatch(page.request, /farro/i, thisMonday(), todayDate());
  await page.goto("/");
  await button(page, "This week's preps").click();
  await expect(page.getByRole("list", { name: "This week's preps" })).toBeVisible();
  await shot(page, "prepSummary.png");
});

test("Pantry and Shopping List", async ({ page }) => {
  await logIn(page);
  const day = (offset: number) => addDays(todayDate(), offset);
  // Keep the clock-sensitive labels and the batch provenance in the same rendered pantry.
  const staple = { kind: "staple", status: "in", qty: null, unit: null, grams: null, useBy: null, source: "manual" };
  const item = { kind: "tracked", status: "in", qty: 1, unit: "bunch", grams: 160, category: "produce", source: "manual" };
  const entries = [
    { ...item, name: "Kale", useBy: day(-2) },
    { ...item, name: "Radishes", useBy: day(0) },
    { ...item, name: "Parsley", useBy: day(2) },
    { ...item, name: "Cooked farro", qty: 480, unit: "g", grams: 480, useBy: day(4), source: "prep", madeFrom: {
      batchId: 100001, recipeName: "Farro", kind: "grain", mainInput: "farro", madeOn: day(0), readyOn: null, ratio: 2.4,
      inputs: [{ name: "farro", qty: 200, unit: "g" }, { name: "water", qty: 800, unit: "ml" }],
    } },
    { ...staple, name: "Salt", category: "spices" },
    { ...staple, name: "Olive oil", category: "oils_condiments", status: "low" },
    { ...staple, name: "Cumin", category: "spices" },
  ].map((row, id) => ({ ...row, id: id + 1 }));
  await page.route("**/api/pantry", (route) => route.fulfill({ json: { items: entries, units: "metric" } }));
  await page.goto("/pantry");
  await expect(button(page, /^Cooked farro/)).toBeEnabled();
  await shot(page, "pantry.png");
  await button(page, "Staples").click();
  await shot(page, "staples.png");
  await button(page, "Edit").click();
  await button(page, /^Olive oil/).click();
  await expect(page.getByRole("heading", { name: "Edit staple" })).toBeVisible();
  await shot(page, "editStaple.png");
  await button(page, "Cancel").click();
  await button(page, /^Radishes/).click();
  await shot(page, "editItem.png");
  await button(page, "Delete").click();
  await expect(button(page, "Tap again to delete")).toBeVisible();
  await shot(page, "deleteItem.png");
  await button(page, "Pantry").click();
  await button(page, "Use by").click();
  for (const label of ["past", "today", "soon"]) await expect(page.getByText("· " + label)).toBeVisible();
  await shot(page, "dates.png");
  await button(page, /^Cooked farro/).click();
  await expect(page.getByRole("heading", { name: /Batch details/ })).toBeVisible();
  await shot(page, "madeFrom.png");
  await button(page, "Pantry").click();
  await button(page, "Add food").click();
  await button(page, "By hand").click();
  await expect(page.getByRole("dialog", { name: "Add food" })).toBeVisible();
  await shot(page, "addFood.png");
  await page.unrouteAll();
  await page.route("**/api/pantry", (route) => route.fulfill({ json: { items: [], units: "metric" } }));
  await page.route("**/api/prep?week=*", (route) => route.fulfill({ json: { templates: [], batches: [], units: "metric" } }));
  await page.goto("/pantry");
  await expect(page.getByRole("heading", { name: "Empty pantry" })).toBeVisible();
  await shot(page, "emptyPantry.png");
  await page.unrouteAll();

  // Populate every aisle and two checked rows. The grouped views use the same fixture.
  const shopping = [
    ["produce", "Lemons", 3, "item"], ["produce", "Radishes", 1, "bunch"], ["produce", "Pears", 4, "item"],
    ["meat_seafood", "Trout", 720, "g"], ["dairy_eggs", "Yogurt", 200, "g"], ["bakery", "Sourdough", 1, "item"],
    ["grains_pasta", "Pearled farro", 40, "g"], ["canned_jarred", "White beans", 2, "can"], ["frozen", "Peas", 300, "g"],
    ["spices", "Cumin", null, null], ["oils_condiments", "Olive oil", null, null], ["snacks", "Dark chocolate", 80, "g"],
    ["drinks", "Apple juice", 1, "l"], ["other", "Parchment", 1, "item"],
  ].map(([section, name, qty, unit], id) => ({ section, name, qty, unit, id: id + 1, checked: id === 1 || id === 2 }));
  await changePlan(page, (plan) => Object.assign(plan, { planned: true, shopping, units: "metric" }));
  await page.goto("/shopping");
  await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await shot(page, "shop.png");
  for (const [view, label] of [["aisles0", "Produce to Bakery"], ["aisles1", "Grains to Spices"], ["aisles2", "Oils to Other"], ["restock", "Restock"]]) {
    await page.goto("/shopping?view=" + view);
    await expect(page.getByRole("heading", { name: label })).toBeVisible();
    await expect(page.getByRole("checkbox").first()).toBeVisible();
    await shot(page, view + ".png");
  }
  await page.unrouteAll();
  await changePlan(page, (plan) => Object.assign(plan, { planned: false, shopping: [shopping[1], shopping[6]].map(row => ({ ...row, checked: false })) }));
  await page.goto("/shopping");
  await expect(page.getByRole("heading", { name: "Shopping for batch prep" })).toBeVisible();
  await shot(page, "batchShop.png");
  await page.unrouteAll();
  await changePlan(page, (plan) => Object.assign(plan, { planned: true, shopping: [] }));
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
  await page.goto(`/plan?week=${nextWeek}`);
  await expect(page.getByRole("heading", { name: "Anything new?" })).toBeVisible();
  await page.getByLabel("What do you have?").fill("3 carrots, bunch of kale, cumin");
  await shot(page, "newFood.png");
  await button(page, "Photo", false).click();
  await shot(page, "foodPhoto.png");
  await button(page, "By hand", false).click();
  await shot(page, "foodHand.png");
  await button(page, "Type", false).click();
  await page.getByLabel("What do you have?").fill("3 carrots, bunch of kale, cumin");
  await button(page, "Read items").click();
  await expect(page.getByRole("list", { name: "Items to save" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Check before saving" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Anything new?" })).toHaveCount(0);
  await shot(page, "reviewFood.png");
  await page.getByRole("button", { name: "Cancel" }).first().click();
  await page.route("**/api/pantry/parse", async (route) => route.fulfill({ json: { items: [], note: null } }));
  await page.getByLabel("What do you have?").fill("hello there");
  await button(page, "Read items").click();
  await expect(page.getByText(/No food found/)).toBeVisible();
  await expect(button(page, "By hand")).toBeVisible();
  await expect(button(page, "Make the plan")).toBeVisible();
  await shot(page, "noFood.png");
  await page.unrouteAll();
  await page.getByRole("button", { name: "Cancel" }).first().click();

  // The preps the week is built around.
  await button(page, /^This week's preps/).click();
  await expect(page.getByRole("group", { name: "Preps to plan around" })).toBeVisible();
  await shot(page, "plan.png");
  await button(page, "Prep details").click();
  await shot(page, "prepChoice.png");
  await button(page, "Done").click();
  await button(page, "Add a batch prep").click();
  await expect(page.getByRole("dialog", { name: "Add another prep" })).toBeVisible();
  await shot(page, "addPrepSheet.png");
  await page.keyboard.press("Escape");
  await button(page, "Review meals").click();
  await expect(page.getByText("Tap Plan my meals to begin.")).toBeVisible();
  await shot(page, "planWaiting.png");
  await button(page, "Back").click();

  await page.route("**/api/library", async route => {
    const response = await route.fetch();
    const json = await response.json();
    json.cards[0].check = { reason: "disagree", keywords: { course: "main", mealTypes: ["dinner"] }, ai: { course: "side", mealTypes: [] } };
    await route.fulfill({ response, json });
  });
  await page.route("**/api/library/*/check", async route => {
    const response = await page.request.get("/api/library");
    const json = await response.json();
    json.cards.forEach((card: Json) => { card.check = null; });
    await route.fulfill({ response, json });
  });
  await page.route("**/api/plan", async route => {
    await new Promise(resolve => setTimeout(resolve, 10000));
    await route.continue();
  });
  await button(page, "Plan my meals").click();
  await expect(page.getByText(/Still working \(\d+ s\)/)).toBeVisible({ timeout: 20_000 });
  await expect(button(page, "Save my week")).toBeDisabled();
  await shot(page, "planning.png");
  await expect(button(page, /^Check these/)).toBeVisible({ timeout: 30_000 });
  await shot(page, "review.png");
  await button(page, /^Check these/).click();
  await shot(page, "Check-these.png");
  await button(page.getByRole("dialog"), /Keywords/).click();
  await expect(page.getByText("Recipe reviewed")).toBeVisible();
  await button(page, "Next day").click();
  await shot(page, "Review-updated.png");
  await meal(page, "lunch").getByRole("button", { expanded: false }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shot(page, "Meal-options.png");
  await page.unrouteAll();
});

test("Plan my week: a plan that fails", async ({ page }) => {
  await logIn(page);
  await page.goto(`/plan?week=${addDays(thisMonday(), 14)}`);
  await page.route("**/api/plan", async (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } }) : route.continue(),
  );
  await button(page, "Make the plan").click();
  await expect(button(page, "Try again")).toBeVisible();
  await expect(button(page, "Back")).toBeVisible();
  await expect(button(page, "Dismiss")).toBeVisible();
  await shot(page, "planFailure.png");
  await button(page, "Back").click();
  await expect(button(page, "Make the plan")).toBeVisible();
  await page.unrouteAll();
});

test("Prep and batches", async ({ page }) => {
  await logIn(page);
  await ensurePantry(page.request);
  await planBatch(page.request, /farro/i, thisMonday(), todayDate());
  await planBatch(page.request, /kraut/i, thisMonday(), todayDate());
  await page.goto("/prep");
  await expect(page.getByRole("heading", { name: "Templates" })).toBeVisible();
  const planned = page.getByRole("list", { name: "Planned batches" });
  await shot(page, "prep.png");
  await button(planned, /^Farro/i).first().click();
  await expect(button(page, "Made it")).toBeVisible();
  await shot(page, "planned.png");
  await button(page, "Made it").click();
  const sheet = page.getByRole("dialog");
  const weight = sheet.getByLabel(/How much did it make/);
  await expect(weight).toBeVisible();
  await shot(page, "made.png");
  await weight.fill("-3");
  await button(sheet, "Add to pantry").click();
  await expect(weight).toHaveAttribute("aria-invalid", "true");
  await shot(page, "badWeight.png");
  await weight.fill("430");
  await button(sheet, "Used something else?").click();
  await expect(sheet.getByRole("heading", { name: "What did you use?" })).toBeVisible();
  await shot(page, "batchSub.png");
  await button(sheet, "Close").click();
  await page.route("**/api/prep/batches/*/make*", (route) => route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } }));
  await button(sheet, "Add to pantry").click();
  await expect(button(sheet, "Try again")).toBeVisible();
  await button(sheet, "Try again").scrollIntoViewIfNeeded();
  await shot(page, "batchError.png");
  await page.unrouteAll();
  await button(sheet, "Cancel").click();
  await button(page, "Prep").click();
  await button(planned, /^Sauerkraut/i).first().click();
  await shot(page, "fermentPlan.png");
  await button(page, "Started it").click();
  await expect(sheet.getByLabel(/How much will it make/)).toBeVisible();
  await shot(page, "started.png");
  await button(sheet, "Cancel").click();
  await button(page, "Remove batch").click();
  await expect(page.getByRole("heading", { name: "Remove batch" })).toBeVisible();
  await shot(page, "removeBatch.png");
  await button(page, "Remove batch").click();
  await expect(page.getByRole("heading", { name: "Batch removed" })).toBeVisible();
  await shot(page, "batchRemoved.png");
  await button(page, "Prep").click();

  const templates = page.getByRole("list", { name: "Grains", exact: true });
  await button(templates, /^Farro/).click();
  await expect(button(page, "Plan this batch")).toBeVisible();
  await shot(page, "template.png");
  await button(page, "Edit").click();
  await expect(page.getByRole("heading", { name: "Edit template" })).toBeVisible();
  await shot(page, "templateEdit.png");
  await button(page, "Cancel").click();
  await button(page, "Back").click();
  await button(page.getByRole("list", { name: "Ferments" }), /^Sauerkraut/).click();
  await button(page, "Edit").click();
  await expect(page.getByLabel("Days to ferment", { exact: true })).toHaveValue("21");
  await shot(page, "fermentEdit.png");
  await button(page, "Yield and keeping time").click();
  await expect(page.getByRole("heading", { name: "Yield and keeping time" })).toBeVisible();
  await shot(page, "yield.png");
  await button(page, "Cancel").click();
  await button(page, "Back").click();
  await button(page, "New template").click();
  await expect(page.getByRole("heading", { name: "New template" })).toBeVisible();
  await shot(page, "newTemplate.png");
});

test("Recipe library", async ({ page }) => {
  await logIn(page);
  await ensureLibrary(page.request);
  await page.goto("/library");
  const cards = page.getByRole("list", { name: "Recipes" }).locator(":scope > li");
  await expect(cards.first()).toBeVisible();
  await shot(page, "libraryPage.png");
  await button(page, "Meal · Cuisine · Time").click();
  await shot(page, "filters.png");
  await page.getByLabel("Search").fill("zzzz");
  await expect(page.getByText("No cards match.")).toBeVisible();
  await shot(page, "noCards.png");
  await button(page, "Clear search and filters").click();
  const back = button(page, "Back to Library");
  await back.click();
  await button(page, "Add recipes by link").click();
  await page.getByLabel("Add recipes by link").fill(`https://blog.example.com/a-page-that-is-not-there-${Date.now()}`);
  await shot(page, "paste.png");
  await button(page, "Add to library").click();
  await expect(page.getByRole("list", { name: "Added links" })).toContainText("Saved as a blank card");
  await back.click();
  await cards.filter({ hasText: "Blank card" }).first().getByRole("button").click();
  await expect(page.getByText(/Couldn't read this link/)).toBeVisible();
  await shot(page, "unread.png");
  await back.click();

  const salad = cards.filter({ hasText: "Radish & herb salad" }).first();
  await salad.getByRole("button").click();
  await expect(button(page, "For one serving")).toBeVisible();
  await shot(page, "recipe.png");
  await button(page, "For one serving").click();
  await shot(page, "perServing.png");
  await button(page, "Original lines").click();
  await shot(page, "originalLines.png");
  await button(page, "As the recipe lists them").click();
  await button(page, "Edit").click();
  await shot(page, "editor.png");
  await button(page, "Ingredients for one serving").click();
  await expect(page.getByLabel("Ingredient 1 name")).toBeVisible();
  await shot(page, "editIngredients.png");
  await button(page, "Cancel").click();
  await button(page, "Delete").click();
  await expect(button(page, "Tap again to delete")).toBeVisible();
  await shot(page, "deleteCard.png");
  await back.click();
  await cards.filter({ hasText: "Lemony greens" }).first().getByRole("button").click();
  await button(page, "Edit").click();
  await expect(page.getByLabel("Kind of extra")).toBeVisible();
  await shot(page, "extraCard.png");

  // Exercise list refreshes in a big, a disputed, a blank and an empty library.
  for (const state of ["slim", "check", "blank", "empty"]) {
    await page.route("**/api/library", async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      const card = json.cards.find((item: Json) => item.title === "Radish & herb salad");
      if (state === "slim") card.slim = true;
      if (state === "check") card.check = {
        reason: "disagree", keywords: { course: "main", mealTypes: ["lunch"] }, ai: { course: "side", mealTypes: [] },
      };
      if (state === "blank") Object.assign(card, {
        sourceType: "import", state: "blank", ingredients: [], lines: [], macros: null, check: null, readProblem: "No ingredients yet",
      });
      json.cards = state === "empty" ? [] : [card];
      await route.fulfill({ response, json });
    });
    if (state === "slim") await page.route("**/api/library/*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1800));
      await route.continue();
    });
    await page.goto("/library");
    if (state === "empty") {
      await expect(page.getByText("Your library is empty")).toBeVisible();
      await shot(page, "libEmpty.png");
    } else {
      await expect(cards).toHaveCount(1);
      await salad.getByRole("button").click();
      if (state === "slim") {
        await expect(page.getByText("Opening…")).toBeVisible();
        await shot(page, "opening.png");
        await expect(button(page, "For one serving")).toBeVisible();
      } else {
        await expect(page.getByRole("heading", { name: state === "blank" ? "Blank card · fill it in" : "Check this one" })).toBeVisible();
        await shot(page, state === "blank" ? "blankCard.png" : "checkCard.png");
      }
    }
    await page.unrouteAll();
  }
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
  await page.route("**/api/import/*/run", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.continue();
  });
  await page.getByLabel("Recipe file").setInputFiles({ name: "recipes.jsonl", mimeType: "application/jsonl", buffer: Buffer.from(`${lines}\nnot a recipe\n`) });
  await button(page, "Import").click();
  const summary = page.getByRole("region", { name: "This import" });
  await expect(summary).toBeVisible({ timeout: 30_000 });
  await scrollToTop(summary, 40);
  await expect(summary.getByLabel("Recipes read")).toBeVisible();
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
  const interrupted = page.getByRole("alert").filter({ hasText: "Nothing is lost" });
  await expect(interrupted).toBeVisible({ timeout: 15_000 });
  await scrollToTop(interrupted, 300);
  await shot(page, "importError.png");
  await page.unrouteAll();

  // The save button.
  await page.goto("/library/save-button");
  await expect(page.getByRole("heading", { name: "Set up the save button" })).toBeVisible();
  await shot(page, "saveSetup.png");
  const setup = button(page, "Set up the save button");
  await button(page, /^iPhone and iPad.*Shortcut/).click();
  await shot(page, "ios.png");
  await setup.click();
  await button(page, /^iPhone and iPad.*bookmark/).click();
  await shot(page, "bookmark.png");
  await setup.click();
  await button(page, /^Mac or PC/).click();
  await shot(page, "desktop.png");
  await button(page, "Copy the bookmark for a computer").click();
  await expect(page.getByText("Copied.")).toBeVisible();
  await setup.click();
  await button(page, /^Android Chrome/).click();
  await shot(page, "android.png");
  await setup.click();
  await button(page, "Save key").click();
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
  await page.route("**/api/save", route => route.abort("failed"), { times: 1 });
  await page.goto(`/save${fragment({ k: key, d: { ...recipe, url: recipe.url + "-retry" } })}`);
  await expect(button(page, "Try again")).toBeVisible();
  await expect(link(page, "Go to your library")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Not saved" })).toBeVisible();
  await shot(page, "notSaved.png");
  await button(page, "Try again").click();
  await expect(page.getByRole("heading", { name: /^Saved: / })).toBeVisible();
  await page.goto(`/save${fragment({ k: key, d: { url: recipe.url + "-empty", title: "Empty", ingredients: [] } })}`);
  await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
  await shot(page, "noLines.png");
  await page.evaluate(() => sessionStorage.removeItem("meal-planner:saved"));
  await page.goto("/save");
  await expect(page.getByRole("heading", { name: "Nothing to save" })).toBeVisible();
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
  await shot(page, "foods.png");
  await button(page, "Example values").click();
  await shot(page, "exampleFoods.png");
  await button(page, "Foods").click();
  const lookUp = page.getByRole("button", { name: /^Look up \d+ pantry/ });
  if (await lookUp.count()) await lookUp.click();
  const matched = page.getByRole("list", { name: "Matched" });
  const carrots = matched.getByRole("listitem").filter({ hasText: /carrots/i }).first();
  await carrots.getByRole("button").click();
  await button(page, "All nutrients per 100 g").click();
  await expect(page.getByText("Calories", { exact: true })).toBeVisible();
  await shot(page, "nutrients.png");
  await button(page, "Back to match").click();
  await button(page, "Nothing fits").click();
  const unmatched = page.getByRole("list", { name: "Needs a match" });
  await unmatched.getByRole("listitem").filter({ hasText: /carrots/i }).first().getByRole("button").click();
  const search = page.getByLabel("Search for a different food");
  await search.fill("lemon dressing");
  await button(page, "Search").click();
  await expect(page.getByText("No foods found. Try a simpler name.")).toBeVisible();
  await shot(page, "noMatch.png");
  await search.fill("carrots");
  await button(page, "Search").click();
  const results = page.getByRole("list", { name: "Search results" });
  await expect(results).toBeVisible();
  await shot(page, "foodSearch.png");
  await results.getByRole("button").first().click();
  await expect(button(page, "This is right")).toBeVisible();
  await shot(page, "foodResult.png");
  await button(page, "This is right").click();
  await expect(carrots).toContainText("Checked by you");
  await carrots.getByRole("button").click();
  await expect(page.getByText("Checked by you")).toBeVisible();
  await shot(page, "match.png");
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

test("Notes", async ({ page, context }) => {
  await logIn(page);
  const { people } = await (await page.request.get("/api/household")).json();
  const [alex, sam] = people;
  const targets = { kcal: 2100, protein: 90, carbs: 255, fat: 75, fiber: 30 };
  expect((await page.request.patch(`/api/people/${alex.id}`, { data: { macroTargets: targets } })).ok()).toBe(true);
  const day = "2026-12-17";
  await page.clock.setFixedTime(new Date(`${day}T12:00:00`));
  for (const [person, date] of [[sam.id, day], [alex.id, "2026-12-16"]]) {
    expect((await page.request.post("/api/intake", { data: { person, date, text: "a banana" } })).ok()).toBe(true);
  }
  await page.goto("/notes");
  const eggs = "2 eggs and toast";
  const bowl = "burrito bowl from a restaurant";
  const row = (name: string) => page.getByRole("listitem", { name, exact: true }).getByRole("button");
  for (const text of [eggs, bowl]) {
    await button(page, "Quick log").click();
    await page.getByLabel(/^Quick log/).fill(text);
    if (text === eggs) await shot(page, "quick.png");
    await button(page, "Add").click();
    await expect(row(text).first()).toBeVisible();
  }
  await shot(page, "notes.png");
  for (const [locator, file] of [
    [button(page, /^Totals/), "totals"],
    [row(bowl).first(), "estimate"],
    [row(eggs).first(), "breakdown"],
    [button(page, "Micronutrients"), "micro"],
    [button(page, "Last 7 days"), "seven"],
  ] as const) {
    await locator.click();
    await expect(button(page, "Notes")).toBeVisible();
    if (file === "totals") await expect(page.getByRole("progressbar")).toHaveCount(5);
    if (file === "estimate") await expect(page.getByText("Estimate", { exact: true })).toBeVisible();
    if (file === "breakdown") await expect(page.getByRole("list", { name: "Breakdown" })).toBeVisible();
    await shot(page, file + ".png");
    await button(page, "Notes").click();
  }
  await button(page, sam.name).click();
  await expect(button(page, sam.name)).toHaveAttribute("aria-pressed", "true");
  await shot(page, "notesSam.png");
  await button(page, alex.name).click();
  await expect(button(page, alex.name)).toHaveAttribute("aria-pressed", "true");
  await button(page, "Previous day").click();
  await expect(page.getByTestId("diary-date")).toContainText("16");
  await shot(page, "notesPrev.png");
  await button(page, "Next day").click();
  await expect(page.getByTestId("diary-date")).toContainText("17");
  await button(page, "Next day").click();
  await expect(page.getByTestId("diary-date")).toContainText("18");
  await shot(page, "notesNext.png");

  await context.grantPermissions(["camera"]);
  await button(page, "Scan a barcode").click();
  const barcode = page.getByLabel("Or type the number under it");
  await barcode.fill("4006381333931");
  await shot(page, "scanner.png");
  await button(page, "Use the camera").click();
  await expect.poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.readyState), { timeout: 20000 }).toBeGreaterThan(1);
  await shot(page, "camera.png");
  await button(page, "Look up").click();
  await expect(page.getByText("isn't in the USDA database")).toBeVisible();
  await expect(button(page, "Quick log")).toBeVisible();
  await shot(page, "barcodeMissing.png");
  await barcode.fill("036000291452");
  await button(page, "Look up").click();
  const bar = "Example oat bar (Sample Foods)";
  await expect(page.getByText(bar)).toBeVisible();
  await page.getByLabel("How many").fill("2");
  await shot(page, "barcodeAmount.png");
  await button(page, "Grams").click();
  await expect(page.getByLabel("Grams", { exact: true })).toHaveValue("80");
  await shot(page, "barcodeGrams.png");
  await button(page, "Add to notes").click();
  await row(bar).first().click();
  await shot(page, "scanned.png");
  await button(page, "Where these numbers come from").click();
  await shot(page, "usdaLabel.png");
  await button(page, "Done").click();
  await button(page, "Notes").click();
  await page.evaluate(() => Object.defineProperty(navigator, "mediaDevices", { value: undefined }));
  await button(page, "Scan a barcode").click();
  await button(page, "Use the camera").click();
  await expect(page.getByText(/camera isn't available/)).toBeVisible();
  await shot(page, "noCamera.png");

  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/intake?*", async (route) => {
    await pending;
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), person: null, people: [] } });
  });
  await page.goto("/notes");
  await expect(page.getByText("Loading your notes…")).toBeVisible();
  await shot(page, "notesLoading.png");
  release();
  await expect(link(page, "Set up your household")).toBeVisible();
  await shot(page, "notesEmpty.png");
});

test("Profile", async ({ page }) => {
  await logIn(page);
  const { people } = await (await page.request.get("/api/household")).json();
  const alex = people.find((member: { name: string }) => member.name === "Alex");
  if (!alex.hardRules.some((rule: { key: string }) => rule.key === "peanut")) {
    expect((await page.request.post(`/api/people/${alex.id}/rules`, { data: { text: "peanut", kind: "allergy" } })).ok()).toBe(true);
    await page.request.post("/api/rules/expand");
  }
  await page.goto("/profile");
  await expect(button(page, /^Alex/)).toBeEnabled();
  await shot(page, "profile.png");
  await button(page, /^Alex/).click();
  await shot(page, "person.png");
  await button(page, /^Hard rules/).click();
  await shot(page, "hard.png");
  await button(page, /^Review Peanut/).click();
  await expect(page.getByRole("heading", { name: "Foods blocked" })).toBeVisible();
  await shot(page, "blocked.png");
  await button(page, "Profile").click();
  await button(page, /^Alex/).click();
  await button(page, "Tastes and targets").click();
  await shot(page, "tastes.png");
  await button(page, "Profile").click();
  await button(page, /^Kitchen and units/).click();
  await shot(page, "kitchen.png");
  await button(page, /^Metric/).click();
  await button(page, "Save kitchen settings").click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await scrollHome(page);
  await shot(page, "profileSaved.png");
  await button(page, "Profile").click();
  await button(page, /^Packed lunches/).click();
  await shot(page, "packed.png");
  await button(page, "Profile").click();
  await button(page, /^Sam/).click();
  await shot(page, "sam.png");
  await button(page, "Close").click();
  await button(page, "Add a person").click();
  await shot(page, "addPeople.png");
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
  await expect(button(page, "Load again")).toBeVisible();
  await shot(page, "notLoaded.png");
  await page.unrouteAll();
  await button(page, "Load again").click();
  await expect(button(page, "Search your library")).toBeEnabled();

  // The design page for fields, controls and notices.
  await page.goto("/design");
  await shot(page, "controls.png");
  await scrollToTop(page.getByRole("region", { name: "Warnings and errors" }), 8);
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

  // A real batch and a real ferment, with only the response delay and the failed save intercepted.
  const farroId = await planBatch(page.request, /farro/i, thisMonday(), todayDate());
  const krautId = await planBatch(page.request, /kraut/i, thisMonday(), todayDate());
  expect(farroId).toBeTruthy();
  expect(krautId).toBeTruthy();
  const stock = await page.request.post("/api/pantry", { data: { source: "manual", items: [
    { name: "Farro", category: "grains_pasta", qty: 300, unit: "g", grams: 300, kind: "tracked", status: "in", useBy: null },
    { name: "Cabbage", category: "produce", qty: 800, unit: "g", grams: 800, kind: "tracked", status: "in", useBy: null },
  ] } });
  expect(stock.ok()).toBe(true);
  const makeUrl = "**/api/prep/batches/*/make*";
  const dialog = page.getByRole("dialog");
  const delay = (method: string) => page.route(makeUrl, async (route) => {
    if (route.request().method() === method) await new Promise((resolve) => setTimeout(resolve, 2200));
    await route.continue();
  });
  await delay("GET");
  await page.goto("/pantry");
  const batchRow = (id: number | null) => page.locator(".row").filter({ has: page.locator(`a[href="/prep?batch=${id}"]`) });
  await button(batchRow(farroId), "Made it").click();
  await expect(dialog.getByText("Checking your pantry…")).toBeVisible();
  await shot(page, "batchWorking.png");
  await expect(dialog.getByLabel(/How much did it make/)).toBeVisible({ timeout: 15_000 });
  await page.unrouteAll();
  const take = dialog.getByRole("list", { name: "From the pantry" }).getByRole("textbox").first();
  await take.fill("-1");
  await button(dialog, "Add to pantry").click();
  await expect(take).toHaveAttribute("aria-invalid", "true");
  await shot(page, "batchBadTake.png");
  await take.fill("160");
  await button(dialog, "Already cooked").first().click();
  await shot(page, "alreadyCooked.png");
  await button(dialog, "Dry / raw").first().click();
  await button(dialog, "Freezer").click();
  await shot(page, "batchFreezer.png");
  await button(dialog, "Fridge").click();
  await dialog.getByLabel(/How much did it make/).fill("430");
  await delay("POST");
  await button(dialog, "Add to pantry").click();
  await expect(dialog.getByText("Adding it to your pantry…")).toBeVisible();
  await shot(page, "batchAdding.png");
  await expect(dialog).toHaveCount(0, { timeout: 15_000 });
  await page.unrouteAll();
  await expect(page.getByRole("list", { name: "Ready to use" }).getByText(/cooked farro/i).first()).toBeVisible();
  await scrollHome(page);
  await shot(page, "batchSaved.png");
  await page.goto(`/prep?batch=${farroId}`);
  await expect(button(page, /Undo making Farro/i)).toBeVisible();
  await shot(page, "madeBatch.png");

  await page.goto("/pantry");
  await button(batchRow(krautId), "Started it").click();
  await dialog.getByLabel(/How much will it make/).fill("abc");
  await button(dialog, "Add to pantry").click();
  await expect(dialog.getByLabel(/How much will it make/)).toHaveAttribute("aria-invalid", "true");
  await shot(page, "startedError.png");
  await dialog.getByLabel(/How much will it make/).fill("800");
  await page.route(makeUrl, (route) => route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } }));
  await button(dialog, "Add to pantry").click();
  await expect(button(dialog, "Try again")).toBeVisible();
  await button(dialog, "Try again").scrollIntoViewIfNeeded();
  await shot(page, "startFailed.png");
  await page.unrouteAll();
  await delay("POST");
  await button(dialog, "Try again").click();
  await expect(dialog.getByText("Adding it to your pantry…")).toBeVisible();
  await shot(page, "startWorking.png");
  await expect(dialog).toHaveCount(0, { timeout: 15_000 });
  await page.unrouteAll();
  await expect(page.getByRole("list", { name: "Batch preps" }).getByText(/sauerkraut/i).first()).toBeVisible();
  await scrollHome(page);
  await shot(page, "fermenting.png");
  await page.clock.setFixedTime(new Date(addDays(todayDate(), 22) + "T12:00:00"));
  await page.goto("/pantry");
  await button(page.getByRole("list", { name: "Ready to use" }), /^sauerkraut/i).first().click();
  await expect(page.getByRole("heading", { name: "Ferment · Ready" })).toBeVisible();
  await shot(page, "fermentReady.png");
  await page.clock.setFixedTime(new Date());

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
  // The default AI mock runs a batch. Simulate a provider using ordinary requests so reading can be paused.
  await page.route("**/api/import/*/lines", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1800));
    await route.continue();
  });
  await page.route("**/api/import/*/finish", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.import.read.mode = "calls";
    await route.fulfill({ response, json });
  });
  await page.route("**/api/import/*/run", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2400));
    await route.continue();
  });
  await page.getByLabel("Recipe file").setInputFiles({ name: "slow.jsonl", mimeType: "application/jsonl", buffer: Buffer.from(lines2) });
  await button(page, "Import").click();
  await expect(page.getByRole("progressbar", { name: "Upload" })).toBeVisible();
  await shot(page, "uploading.png");
  await button(page, "Stop reading").click();
  await expect(button(page, "Carry on reading")).toBeVisible();
  await scrollToTop(page.getByRole("region", { name: "This import" }), 40);
  await shot(page, "paused.png");
  await page.unrouteAll({ behavior: "wait" });

  // The displayed script contains a per-installation key. Use a non-secret placeholder in this fixture.
  await page.route("**/library/save-button", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/(initialKey.{1,8}?)\b[\w-]{24}\b/g, "$1preview-only");
    await route.fulfill({ response, body });
  });
  await page.goto("/library/save-button");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) }, configurable: true });
  });
  await button(page, /^iPhone and iPad.*Shortcut/).click();
  await page.getByText("Show the script").click();
  await expect(button(page, "Back")).toBeVisible();
  await shot(page, "script.png");
  await button(page, "Copy the Shortcut script").click();
  await expect(page.getByText(/Couldn't copy it for you/)).toBeVisible();
  await shot(page, "copyError.png");
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {} }, configurable: true }));
  await button(page, "Copy the Shortcut script").click();
  await expect(page.getByText("Copied.")).toBeVisible();
  await shot(page, "copied.png");
  await button(page, "Back").click();
  await button(page, "Set up the save button").click();
  await page.route("**/api/save-key", (route) => route.abort("failed"));
  await button(page, "Save key").click();
  await button(page, "New save key").click();
  await button(page, "Tap again for a new key").click();
  await expect(page.getByText(/Couldn't make a new key/)).toBeVisible();
  await shot(page, "keyFailed.png");
  await page.unrouteAll();

  await browser.contexts();
});
