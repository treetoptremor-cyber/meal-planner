import { finishReview, openWeekMeals, returnFromShopping } from "../e2e/plan-navigation";
// Verifier (final acceptance): the §5 journey of V1_BUILD_PLAN.md from an empty database at
// 375×812 with mocked services. One screenshot per step in verification/final/.
// Run: npx playwright test --config tests/verifier/final-journey.config.ts
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";
import { goTo } from "../e2e/nav";
import { shelfPhoto } from "../fixtures/photos";

const NOW = "2027-06-08T12:00:00"; // a Tuesday
const WEEK = "2027-06-07";
const TODAY = "2027-06-08";
const SHOTS = path.resolve(process.cwd(), process.env.JOURNEY_SHOTS ?? "verification/final");
const SESAME = /sesame|tahin|za.?atar|hummus|halva|gomasio|benne/i;

interface Meal {
  id: number;
  slot: "breakfast" | "lunch" | "dinner";
  date: string;
  kind: string;
  title: string | null;
  eaters: number[];
  guests: number;
  servings: number;
  source: string | null;
  sourceUrl: string | null;
  state: string;
  ingredients: { name: string }[];
}
interface Item {
  id: number;
  name: string;
  qty: number | null;
  grams: number | null;
  unit: string | null;
  status: string;
}
type Totals = Record<string, number | null>;
interface DiaryState {
  entries: { id: number; totals: Totals; isEstimate: boolean }[];
  day: { entries: number; totals: Totals };
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const summary = (page: Page, name: string) => meal(page, name).locator("button[aria-expanded]");
// Phase 12a: the pages are in the menu now, and the week is reached by the name Déjeuner.
const nav = (page: Page, name: string) => ({ click: () => goTo(page, name) });
const home = (page: Page) => page.getByRole("link", { name: "Déjeuner", exact: true }).click();

const pantry = async (page: Page) => (await (await page.request.get("/api/pantry")).json()).items as Item[];
const planState = async (page: Page) =>
  (await (await page.request.get(`/api/plan?week=${WEEK}`)).json()) as {
    days: { date: string; meals: Meal[] }[];
    shopping: { name: string; checked: boolean }[];
  };
const meals = async (page: Page) => (await planState(page)).days.flatMap((d) => d.meals);
const mealAt = async (page: Page, day: number, slot: "breakfast" | "lunch" | "dinner") =>
  (await planState(page)).days[day].meals.find((m) => m.slot === slot)!;
const diary = async (page: Page) => (await (await page.request.get(`/api/intake?date=${TODAY}`)).json()) as DiaryState;
const snapshot = (items: Item[]) =>
  items
    .map((i) => `${i.name}|${i.qty}|${i.unit}|${i.grams}|${i.status}`)
    .sort()
    .join("\n");

/** No horizontal scroll, no visible tap target under 44 px, then a full-page screenshot. */
async function step(page: Page, name: string, prepScreen = false) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, summary, [role=button], [role=checkbox]")
    .evaluateAll((els) =>
      els
        .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden")
        .map((el) => ({ box: el.getBoundingClientRect(), text: el.outerHTML.slice(0, 100) }))
        .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
        .map(({ text, box }) => `${Math.round(box.width)}x${Math.round(box.height)} ${text}`),
    );
  expect(small, `${name}: tap targets under 44 px`).toEqual([]);
  // The Prep screen lists the tahini template by name, with a warning: that is not a meal.
  // Plan my week's prep picker (phase 10 screens 04a/04b) names the starter "Lemon tahini dressing"
  // template as a choice too; only that exact template name is ignored there.
  const text = (await page.locator("body").innerText()).replace(/Lemon tahini dressing/g, "");
  if (!prepScreen) expect(text, `${name}: sesame on screen`).not.toMatch(
    /(?<!no )sesame(?! allergy)|tahin|za.?atar|hummus|halva/i,
  );
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), scale: "css", fullPage: true });
}

test("§5 final acceptance journey (mocked, phone size)", async ({ page }) => {
  test.setTimeout(240_000);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.clock.setFixedTime(new Date(NOW));

  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email").fill(E2E_OWNER);
  await button(page, "Sign in for testing").click();

  // 1. Onboard 2 people, Sam with a sesame allergy.
  await page.getByRole("link", { name: "Set up your household" }).click();
  for (const name of ["Sam", "Alex"]) {
    await page.getByLabel("Add a person").fill(name);
    await button(page, "Add").click();
    await expect(page.getByLabel(`Name of ${name}`)).toBeVisible();
  }
  await button(page, "Next").click();
  await expect(heading(page, "Hard rules")).toBeVisible();
  await button(page, "Sesame").click();
  await expect(page.getByText(/Allergy · \d+ foods blocked/)).toBeVisible();
  await button(page, "Next").click();
  await expect(heading(page, "Check the lists")).toBeVisible();
  for (const title of ["Tastes and targets", "Your kitchen"]) {
    await button(page, "Next").click();
    await expect(heading(page, title)).toBeVisible();
  }
  await button(page, "Finish setup").click();
  await expect(page.getByText("Cooking for Sam, Alex.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Cooking for Sam, Alex.")).toBeVisible();
  const household = (await (await page.request.get("/api/household")).json()) as {
    people: { id: number; name: string; isPrimary: boolean; hardRules: { label: string; terms: string[] }[] }[];
  };
  expect(household.people.map((p) => p.name).sort()).toEqual(["Alex", "Sam"]);
  expect(household.people.filter((p) => p.isPrimary)).toHaveLength(1);
  const sam = household.people.find((p) => p.name === "Sam")!;
  const alex = household.people.find((p) => p.name === "Alex")!;
  expect(sam.hardRules.find((r) => /sesame/i.test(r.label))!.terms.map((t) => t.toLowerCase())).toContain("tahini");
  expect(alex.hardRules).toEqual([]);
  await step(page, "01-onboarded");

  // 2. Pantry from a photo, then from a typed list.
  await nav(page, "Pantry").click();
  await button(page, "Add food").click();
  await button(page, "Photo").click();
  await page.getByLabel("Photos").setInputFiles([{ name: "shelf.png", mimeType: "image/png", buffer: shelfPhoto(3, 400, 300) }]);
  await button(page, "Read photo").click();
  const savePhoto = page.getByRole("button", { name: /^Save \d+ items?$/ });
  await expect(savePhoto).toBeVisible();
  expect(await pantry(page), "nothing saved before confirming").toEqual([]);
  await step(page, "02a-photo-review");
  await savePhoto.click();
  await expect.poll(async () => (await pantry(page)).length).toBeGreaterThan(0);
  const fromPhoto = (await pantry(page)).length;
  await button(page, "Add food").click();
  await button(page, "Type").click();
  await page.getByLabel("What do you have?").fill("3 carrots, 1 bag of spinach, 1 lb ground turkey, 2 lb rice, cumin");
  await button(page, "Read items").click();
  await page.getByRole("button", { name: /^Save 5 items$/ }).click();
  await expect.poll(async () => (await pantry(page)).length).toBe(fromPhoto + 5);
  const names = (await pantry(page)).map((i) => i.name.toLowerCase()).join("|");
  for (const want of ["carrot", "spinach", "turkey", "rice", "cumin"]) expect(names).toContain(want);
  await step(page, "02b-pantry");

  // 3. Add 3 library links at once.
  await nav(page, "Library").click();
  const links = [
    "https://recipes.example.com/lemon-chickpea-skillet",
    "https://blog.example.com/weeknight-tofu",
    "https://recipes.example.com/lentil-apple-salad",
  ];
  await button(page, "Add recipes by link").click();
  await page.getByLabel("Add recipes by link").fill(links.join("\n"));
  await button(page, "Add to library").click();
  await expect(page.getByRole("list", { name: "Added links" })).toBeVisible();
  await button(page, "Back to Library").click();
  const cards = page.getByRole("list", { name: "Recipes" }).getByRole("listitem");
  await expect(cards).toHaveCount(3);
  const sources = [];
  for (let index = 0; index < links.length; index++) {
    await cards.nth(index).getByRole("button").first().click();
    sources.push(await page.locator('a[target="_blank"]').first().getAttribute("href"));
    await button(page, "Back to Library").click();
  }
  expect(sources.sort()).toEqual([...links].sort());
  await step(page, "03-library");

  // 4. (Phase 10) Two breakfasts into My breakfasts, one searched in the library and one typed,
  // then generate a week: every day has a breakfast, and they rotate.
  await home(page);
  await page.getByRole("link", { name: "Plan my week", exact: true }).click();
  await button(page, "My breakfasts").click();
  await button(page, "Search your library").click();
  await page.getByLabel("Search your library").fill("lentil");
  await page.getByRole("button", { name: /^Add .*lentil/i }).first().click();
  const mine = page.getByRole("list", { name: "My breakfasts" });
  await expect(mine).toContainText(/lentil/i);
  await button(page, "Type breakfasts in").click();
  await page.getByLabel("Type breakfasts in").fill("eggs and toast");
  await button(page, "Read my breakfasts").click();
  await expect(page.getByLabel("Breakfast 1 name")).toHaveValue("Eggs and toast");
  await step(page, "04a-breakfast-review");
  await button(page, "Save breakfasts").click();
  await expect(mine).toContainText("Eggs and toast");
  await expect(mine.getByRole("listitem")).toHaveCount(2);
  const myTitles = ((await (await page.request.get("/api/breakfasts")).json()).mine as { title: string }[]).map((b) => b.title);
  expect(myTitles).toHaveLength(2);
  await step(page, "04b-my-breakfasts");
  await button(page, "Plan my week").click();
  await button(page, "Make the plan").click();
  await finishReview(page);
  await expect(page.getByRole("listitem", { name: /(breakfast|lunch|dinner)$/ })).toHaveCount(21, { timeout: 30_000 });
  const planned = await meals(page);
  expect(planned).toHaveLength(21);
  const mornings = planned.filter((m) => m.slot === "breakfast").sort((a, b) => a.date.localeCompare(b.date));
  expect(new Set(mornings.map((m) => m.date)).size, "a breakfast on each of the 7 days").toBe(7);
  for (const m of mornings) {
    expect(m.kind, `${m.date} breakfast is its own meal`).toBe("idea");
    expect(myTitles, `${m.date} breakfast comes from My breakfasts`).toContain(m.title);
  }
  mornings.forEach((m, i) => i && expect(m.title, `${m.date} repeats yesterday's breakfast`).not.toBe(mornings[i - 1].title));
  expect(new Set(mornings.map((m) => m.title)).size).toBe(2);
  for (const m of planned) {
    const words = [m.title ?? "", ...m.ingredients.map((i) => i.name)].join(" ");
    expect(words, `${m.date} ${m.slot}`).not.toMatch(SESAME);
    if (m.kind === "idea") expect(m.source, `${m.date} ${m.slot} source`).toMatch(/library|ai/);
  }
  const fromLibrary = planned.filter((m) => m.source === "library");
  expect(fromLibrary.length, "library cards are used first").toBeGreaterThan(0);
  // Lunches and dinners from the library link back to a pasted link; the typed breakfast is a
  // manual card with no link (checked above to come from My breakfasts).
  for (const m of fromLibrary.filter((x) => x.slot !== "breakfast")) expect(links).toContain(m.sourceUrl);
  expect(planned.find((m) => m.date === WEEK && m.slot === "lunch")!.kind, "first-week Monday lunch").toBe("idea");
  await step(page, "04-week");

  // 5. Swap Wednesday breakfast and Thursday dinner, switch Friday lunch off leftovers, take
  // Alex off Saturday dinner.
  const wedBefore = await mealAt(page, 2, "breakfast");
  await summary(page, "Wednesday breakfast").click();
  await meal(page, "Wednesday breakfast").getByRole("button", { name: "Swap" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Choose for me" }).click();
  await expect(meal(page, "Wednesday breakfast").getByTestId("meal-title")).not.toHaveText(wedBefore.title!);
  const wedAfter = await mealAt(page, 2, "breakfast");
  expect([wedAfter.title ?? "", ...wedAfter.ingredients.map((i) => i.name)].join(" ")).not.toMatch(SESAME);
  const thuBefore = await mealAt(page, 3, "dinner");
  await summary(page, "Thursday dinner").click();
  await meal(page, "Thursday dinner").getByRole("button", { name: "Swap" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Choose for me" }).click();
  await expect(meal(page, "Thursday dinner").getByTestId("meal-title")).not.toHaveText(thuBefore.title!);
  expect((await mealAt(page, 3, "dinner")).servings).toBe(4);
  const shopBefore = JSON.stringify((await planState(page)).shopping);

  await summary(page, "Friday lunch").click();
  const lunch = meal(page, "Friday lunch");
  await expect(lunch).toContainText("Leftovers from Thursday");
  await lunch.getByRole("button", { name: "Give it its own meal" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Choose for me/ }).click();
  await expect(lunch).not.toContainText("Leftovers from");
  await expect.poll(async () => (await mealAt(page, 3, "dinner")).servings).toBe(2);
  expect((await mealAt(page, 4, "lunch")).kind).toBe("idea");
  expect(JSON.stringify((await planState(page)).shopping), "shopping list recalculated").not.toBe(shopBefore);

  const satBefore = await mealAt(page, 5, "dinner");
  await summary(page, "Saturday dinner").click();
  const saturday = meal(page, "Saturday dinner");
  await saturday.getByRole("button", { name: "Who's eating" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Alex", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Alex", exact: true })).toHaveAttribute("aria-pressed", "false");
  await button(page, "Done").click();
  await expect.poll(async () => (await mealAt(page, 5, "dinner")).servings).toBe(satBefore.servings - 1);
  expect((await mealAt(page, 5, "dinner")).eaters).not.toContain(alex.id);
  await step(page, "05-changes");

  // 6. Shopping list: check off 3 items; each lands in the pantry with an amount.
  await page.getByRole("link", { name: "Shopping List", exact: true }).click();
  const had = await pantry(page);
  for (let n = 1; n <= 3; n++) {
    await page.getByRole("checkbox", { checked: false }).first().click();
    await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(n);
  }
  const after = await pantry(page);
  expect(after.length).toBe(had.length + 3);
  for (const item of after.filter((i) => !had.some((h) => h.id === i.id)))
    expect(item.grams ?? item.qty, `${item.name} has an amount`).toBeGreaterThan(0);
  expect((await planState(page)).shopping.filter((s) => s.checked)).toHaveLength(3);
  await step(page, "06-shopping");

  // 7. Cook Monday dinner and Tuesday breakfast; the pantry changes.
  await returnFromShopping(page);
  const beforeCook: Record<string, string> = {};
  const tuesdayBreakfast = await mealAt(page, 1, "breakfast");
  for (const [day, slot] of [["Monday", "dinner"], ["Tuesday", "breakfast"]] as const) {
    const dinner = meal(page, `${day} ${slot}`);
    await summary(page, `${day} ${slot}`).click();
    beforeCook[day] = snapshot(await pantry(page));
    await dinner.getByRole("button", { name: "Cooked", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Take from the pantry" })).toBeVisible();
    await expect(dialog.getByRole("list", { name: "From the pantry" }).getByRole("listitem").first()).toBeVisible();
    if (day === "Monday") await step(page, "07a-cook-preview");
    await dialog.getByRole("button", { name: "Confirm cooked" }).click();
    await expect(dinner.getByRole("button", { name: "Undo cooking" })).toBeVisible();
    expect(snapshot(await pantry(page)), `${day}: pantry updated`).not.toBe(beforeCook[day]);
  }
  const afterTuesday = snapshot(await pantry(page));
  for (const i of await pantry(page)) expect(i.qty ?? 0, `${i.name} not negative`).toBeGreaterThanOrEqual(0);
  await step(page, "07b-cooked");

  // 8. Day view (Tuesday) shows macros, Tuesday's breakfast included.
  await nav(page, "Notes").click();
  await expect(heading(page, "Notes")).toBeVisible();
  await button(page, /^Totals/).click();
  await expect(page.getByTestId("total-kcal")).toContainText(/[1-9][\d,]* kcal/);
  await button(page, "Notes").click();
  const eaten = page.getByRole("list", { name: "Eaten" });
  await expect(eaten.locator(":scope > li")).toHaveCount(1);
  await eaten.getByRole("button").first().click();
  await expect(page.getByTestId("entry-totals")).toContainText("protein");
  await button(page, "Notes").click();
  await expect(eaten.locator(":scope > li").first()).toContainText(tuesdayBreakfast.title!);
  const day8 = await diary(page);
  expect(day8.entries).toHaveLength(1);
  expect(day8.day.totals.kcal).toBeGreaterThan(0);
  await step(page, "08-day-macros");

  // 9. Quick-log a snack.
  await button(page, "Quick log").click();
  await page.getByLabel(/^Quick log/).fill("a banana");
  await button(page, "Add").click();
  await expect(eaten.getByRole("listitem", { name: "a banana" })).toBeVisible();
  await expect(eaten.locator(":scope > li")).toHaveCount(2);
  const day9 = await diary(page);
  expect(day9.entries).toHaveLength(2);
  for (const key of Object.keys(day9.day.totals)) {
    const sum = day9.entries.reduce((s, e) => s + (e.totals[key] ?? 0), 0);
    expect(day9.day.totals[key] ?? 0, `day ${key} = sum of entries`).toBeCloseTo(sum, 1);
  }
  expect(day9.day.totals.kcal!).toBeGreaterThan(day8.day.totals.kcal!);
  await step(page, "09-snack");

  // 10. Undo Tuesday's breakfast: the pantry returns exactly to its state before it was cooked.
  expect(snapshot(await pantry(page))).toBe(afterTuesday);
  await home(page);
  await openWeekMeals(page);
  await summary(page, "Tuesday breakfast").click();
  const tuesday = meal(page, "Tuesday breakfast");
  await tuesday.getByRole("button", { name: "Undo cooking" }).click();
  await expect(tuesday.getByRole("button", { name: "Cooked", exact: true })).toBeVisible();
  expect(snapshot(await pantry(page))).toBe(beforeCook.Tuesday);
  await expect(meal(page, "Monday dinner")).toContainText("· Cooked");
  await step(page, "10-undone");
  const day10 = await diary(page);
  expect(day10.entries, "undo removes the cooked meal's log, keeps the snack").toHaveLength(1);


  // 11. (Phase 9) Switch a grain template to another grain, plan the batch, make it, and
  // confirm the pantry shows the result.
  await nav(page, "Prep").click();
  await expect(heading(page, "Templates")).toBeVisible();
  const grains = page.getByRole("list", { name: "Grains", exact: true });
  await grains.getByRole("button", { name: /^White rice/ }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Main ingredient").selectOption("farro");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Farro");
  await step(page, "11a-swap-grain", true);
  await page.getByRole("button", { name: "Save template" }).click();
  await page.getByRole("button", { name: "Plan this batch" }).click();
  const batches = page.getByRole("list", { name: "Planned batches", exact: true });
  await expect(batches).toContainText(/farro/i);
  await step(page, "11b-planned", true);
  const beforeMake = await pantry(page);
  await batches.getByRole("button", { name: /^Farro/ }).click();
  await button(page, "Made it").click();
  await step(page, "11c-made-it", true);
  await dialog.getByRole("button", { name: "Add to pantry" }).click();
  await expect(page.getByRole("list", { name: "Made batches", exact: true })).toContainText(/Farro/);
  const afterMake = await pantry(page);
  const cooked = afterMake.find((i) => i.name === "cooked farro");
  expect(cooked, "cooked farro in the pantry").toBeTruthy();
  expect(cooked!.grams!).toBeGreaterThan(0);
  expect(afterMake.length).toBeGreaterThanOrEqual(beforeMake.length);
  await nav(page, "Pantry").click();
  await expect(page.getByRole("listitem").filter({ hasText: "cooked farro" })).toContainText("Use by");
  await step(page, "11d-pantry");

  expect(await page.content()).not.toMatch(/e2e-test-session-secret|e2e-owner@example|OPENAI_API_KEY|FDC_API_KEY/);
  expect(problems).toEqual([]);
});
