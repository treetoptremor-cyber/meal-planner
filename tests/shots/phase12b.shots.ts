// Phase 12b screenshots: every state in the handoff's Proof-index.md that the app has, at
// 390x844, named after its proof. One server, one database, run in order from an empty app.
import { expect, type Page } from "@playwright/test";
import { E2E_PORT } from "../e2e/env";
import { ensureLibrary, ensurePantry, ensurePlan, todayDate } from "./seed";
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
  await page.getByLabel("Name", { exact: true }).fill("Alex");
  await button(page, "Add").click();
  await expect(page.getByLabel("Name of Alex")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Sam");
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

/** Changes the plan the page reads, to reach states the planner makes only rarely. */
async function changePlan(page: Page, change: (plan: any) => void) {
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
  const substitute = lunch.getByRole("button", { name: "Used something else?" });
  if (await substitute.count()) {
    await substitute.click();
    await scrollToTop(substitute, 100);
    await shot(page, "substitute.png");
  }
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
    const today = plan.days.find((day: any) => day.date === todayDate());
    const dinnerMeal = today.meals.find((entry: any) => entry.slot === "dinner");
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
