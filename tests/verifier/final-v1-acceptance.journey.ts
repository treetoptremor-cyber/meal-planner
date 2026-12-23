import { finishReview, openWeekMeals, returnFromShopping } from "../e2e/plan-navigation";
// Verifier (final acceptance, all 14 steps of §5): the journey of V1_BUILD_PLAN.md from an empty
// database at 375×812 with every service mocked. One or more screenshots per step in
// verification/final/. Steps 1–11 follow final-acceptance.journey.ts; steps 12–14 use local recipe,
// file and shopping fixtures. The last two captures use the 780×844 notebook.
// Run: E2E_PORT=3113 npx playwright test --config tests/verifier/final-v1-journey.config.ts
import path from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { MealView, PlanState } from "@/lib/plan/types";
import { E2E_OWNER, E2E_PORT } from "../e2e/env";
import { goTo } from "../e2e/nav";
import { shelfPhoto } from "../fixtures/photos";

const NOW = "2027-06-08T12:00:00"; // a Tuesday
const WEEK = "2027-06-07";
const TODAY = "2027-06-08";
const APP = `http://localhost:${E2E_PORT}`;
const SITE = "https://final-journey-recipes.example.test";
const SHOTS = path.resolve(process.cwd(), process.env.JOURNEY_SHOTS ?? "verification/final");
const SESAME = /sesame|tahin|za.?atar|hummus|halva|gomasio|benne/i;

type Meal = MealView;
interface Item {
  id: number;
  name: string;
  qty: number | null;
  grams: number | null;
  unit: string | null;
  status: string;
}
interface Card {
  id: number;
  title: string;
  course: string;
  state: string;
  sourceUrl: string | null;
  mealTypes: string[];
  ingredients: { name: string }[];
}
type Totals = Record<string, number | null>;
interface DiaryState {
  entries: { id: number; totals: Totals; isEstimate: boolean }[];
  day: { entries: number; totals: Totals };
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const summary = (page: Page, name: string) => meal(page, name).locator("button[aria-expanded]").first();
// Phase 12a: the pages are in the menu now, and the week is reached by the name Déjeuner.
const nav = (page: Page, name: string) => ({ click: () => goTo(page, name) });
const home = (page: Page) => page.getByRole("link", { name: "Déjeuner", exact: true }).click();

const pantry = async (page: Page) => (await (await page.request.get("/api/pantry")).json()).items as Item[];
const library = async (page: Page) => (await (await page.request.get("/api/library")).json()).cards as Card[];
const planState = async (page: Page) =>
  (await (await page.request.get(`/api/plan?week=${WEEK}`)).json()) as PlanState;
const meals = async (page: Page) => (await planState(page)).days.flatMap((d) => d.meals);
const mealAt = async (page: Page, day: number, slot: "breakfast" | "lunch" | "dinner") =>
  (await planState(page)).days[day].meals.find((m) => m.slot === slot)!;
const diary = async (page: Page) => (await (await page.request.get(`/api/intake?date=${TODAY}`)).json()) as DiaryState;
const snapshot = (items: Item[]) =>
  items
    .map((i) => `${i.name}|${i.qty}|${i.unit}|${i.grams}|${i.status}`)
    .sort()
    .join("\n");
const noSesame = (m: Meal) => expect([m.title ?? "", ...m.ingredients.map((i) => i.name)].join(" "), `${m.date} ${m.slot}`).not.toMatch(SESAME);

/** No horizontal scroll, no visible tap target under 44 px, no sesame on screen, then a full-page screenshot. */
async function step(page: Page, name: string, prepScreen = false) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, summary, [role=button], [role=checkbox]")
    .evaluateAll((els) =>
      els
        .filter(
          (el) =>
            el.getClientRects().length > 0 &&
            getComputedStyle(el).visibility !== "hidden" &&
            !el.closest("details:not([open]) > :not(summary)"),
        )
        .map((el) => ({ box: el.getBoundingClientRect(), text: el.outerHTML.slice(0, 100) }))
        .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
        .map(({ text, box }) => `${Math.round(box.width)}x${Math.round(box.height)} ${text}`),
    );
  expect(small, `${name}: tap targets under 44 px`).toEqual([]);
  // The Prep screen and Plan my week's prep picker name the starter "Lemon tahini dressing"
  // template (with a warning): that is a template, not a meal.
  let text = (await page.locator("body").innerText()).replace(/Lemon tahini dressing/g, "");
  // Only the asserted, unselectable explanation may mention the allergy in this sheet.
  if (name === "14d-excluded") text = text.replace("Contains sesame · Household allergy", "");
  if (!prepScreen) expect(text, `${name}: sesame on screen`).not.toMatch(/(?<!no )sesame(?! allergy)|tahin|za.?atar|hummus|halva/i);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), scale: "css", fullPage: true, animations: "disabled" });
}

// A recipe page written by us, with directions planted where the save button must not look.
const RECIPE = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", name: "Fixture site" },
    {
      "@type": "Recipe",
      name: "Final Journey Lemon Chicken",
      description: "PLANTED description",
      recipeIngredient: ["1 lb chicken thighs", "2 cups green beans", "1 lemon", "Step 2: PLANTED roast everything"],
      recipeInstructions: [{ "@type": "HowToStep", text: "PLANTED roast for thirty minutes" }],
      recipeYield: "4 servings",
      totalTime: "PT35M",
      recipeCategory: "Dinner",
      recipeCuisine: "American",
      keywords: "Main, Dinner",
      author: { "@type": "Person", name: "Fixture Cook" },
    },
  ],
};
const RECIPE_URL = `${SITE}/lemon-chicken`;

async function serveSite(context: BrowserContext) {
  await context.route(`${SITE}/**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      headers: { "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; connect-src 'none'" },
      body:
        `<!doctype html><html><head><title>Lemon chicken</title><link rel="canonical" href="${RECIPE_URL}">` +
        `<script type="application/ld+json">${JSON.stringify(RECIPE)}</script></head><body><h1>Lemon chicken</h1></body></html>`,
    }),
  );
}

async function tapSaveButton(page: Page, script: string): Promise<Page> {
  const opened = page.context().waitForEvent("page");
  await page.evaluate(script);
  const tab = await opened;
  await tab.waitForLoadState();
  return tab;
}

// The recipe file for step 13: 20 recipes, one a dressing and one with no ingredients. Written by us.
const fileLine = (n: number, title: string, keywords: string[], ingredients: string[] | undefined, more: object = {}) =>
  JSON.stringify({
    url: `${SITE}/file/${n}-${title.toLowerCase().replace(/\W+/g, "-")}?utm_source=x`,
    title,
    ...(ingredients ? { ingredients } : {}),
    keywords,
    yield: "4 servings",
    total_time: "PT30M",
    ...more,
  });
const FILE_MAINS: [string, string][] = [
  ["File Bean Chili", "2 cups black beans"],
  ["File Turkey Skillet", "1 lb ground turkey"],
  ["File Cod Roast", "1 lb cod"],
  ["File Lentil Stew", "2 cups lentils"],
  ["File Beef Bake", "1 lb ground beef"],
  ["File Tofu Stir", "14 oz tofu"],
  ["File Potato Hash", "6 eggs"],
  ["File Pork Chops", "4 pork chops"],
  ["File Shrimp Pasta", "1 lb shrimp"],
  ["File Mushroom Risotto", "2 cups arborio rice"],
  ["File Squash Soup", "1 butternut squash"],
  ["File Chicken Tacos", "1 lb chicken breast"],
  ["File Salmon Bowl", "1 lb salmon"],
  ["File Pea Frittata", "8 eggs"],
  ["File Barley Pilaf", "1 cup pearl barley"],
  ["File Veggie Curry", "1 head cauliflower"],
];
const FILE_TEXT = [
  ...FILE_MAINS.map(([title, main], n) => fileLine(n, title, ["Main", "Dinner"], [main, "2 onions", "1 cup spinach"])),
  fileLine(16, "File Oat Breakfast", ["Breakfast"], ["2 cups rolled oats", "2 bananas"]),
  fileLine(17, "File Picnic Sandwich", ["Lunch", "Sandwich"], ["8 slices bread", "4 oz cheddar"]),
  fileLine(18, "File Tarragon Dressing", ["Dressing"], ["1 bunch tarragon", "3 tbsp olive oil", "1 lemon"], {
    instructions: "PLANTED whisk it all",
    description: "PLANTED a lovely dressing",
    raw: { recipeInstructions: "PLANTED" },
  }),
  fileLine(19, "File Cut Short Pie", ["Dessert"], undefined),
].join("\n");
const recipeFile = { name: "final-journey.jsonl", mimeType: "application/x-ndjson", buffer: Buffer.from(FILE_TEXT) };

test("§5 final acceptance journey, all 14 steps (mocked, phone size)", async ({ page, context }) => {
  test.setTimeout(420_000);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.clock.setFixedTime(new Date(NOW));
  expect(FILE_TEXT.split("\n")).toHaveLength(20);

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

  // 4. Two breakfasts into My breakfasts, one searched in the library and one typed, then
  // generate a week: every day has a breakfast, and they rotate.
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
    noSesame(m);
    if (m.kind === "idea") expect(m.source, `${m.date} ${m.slot} source`).toMatch(/library|ai|prep/);
  }
  const fromLibrary = planned.filter((m) => m.source === "library");
  expect(fromLibrary.length, "library cards are used first").toBeGreaterThan(0);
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
  noSesame(await mealAt(page, 2, "breakfast"));
  const thuBefore = await mealAt(page, 3, "dinner");
  await summary(page, "Thursday dinner").click();
  await meal(page, "Thursday dinner").getByRole("button", { name: "Swap" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Choose for me" }).click();
  await expect(meal(page, "Thursday dinner").getByTestId("meal-title")).not.toHaveText(thuBefore.title!);
  noSesame(await mealAt(page, 3, "dinner"));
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
  noSesame(await mealAt(page, 4, "lunch"));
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
    const item = meal(page, `${day} ${slot}`);
    await summary(page, `${day} ${slot}`).click();
    beforeCook[day] = snapshot(await pantry(page));
    await item.getByRole("button", { name: "Cooked", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Take from the pantry" })).toBeVisible();
    await expect(dialog.getByRole("list", { name: "From the pantry" }).getByRole("listitem").first()).toBeVisible();
    if (day === "Monday") await step(page, "07a-cook-preview");
    await dialog.getByRole("button", { name: "Confirm cooked" }).click();
    await expect(item.getByRole("button", { name: "Undo cooking" })).toBeVisible();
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

  // 11. Switch a grain template to another grain, plan the batch, make it, and confirm the
  // pantry shows the result.
  await nav(page, "Prep").click();
  await expect(heading(page, "Templates")).toBeVisible();
  const grains = page.getByRole("list", { name: "Grains", exact: true });
  await grains.getByRole("button", { name: /^White rice/ }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Main ingredient").selectOption("farro");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Farro");
  await step(page, "11a-swap-grain", true);
  await page.getByRole("button", { name: "Save template" }).click();
  // Three batches, so the week's meals can use some and a prep bowl in step 12 still has enough.
  await page.getByLabel("Batches").fill("3");
  await page.getByRole("button", { name: "Plan this batch" }).click();
  const batches = page.getByRole("list", { name: "Planned batches", exact: true });
  await expect(batches).toContainText(/farro/i);
  await step(page, "11b-planned", true);
  const beforeMake = await pantry(page);
  await batches.getByRole("button", { name: /^Farro/ }).click();
  await button(page, "Made it").click();
  await expect(dialog.getByRole("button", { name: "Add to pantry" })).toBeEnabled();
  await step(page, "11c-made-it", true);
  await dialog.getByRole("button", { name: "Add to pantry" }).click();
  await expect(page.getByRole("list", { name: "Made batches", exact: true })).toContainText(/Farro/);
  const afterMake = await pantry(page);
  const cookedFarro = afterMake.find((i) => i.name === "cooked farro");
  expect(cookedFarro, "cooked farro in the pantry").toBeTruthy();
  expect(cookedFarro!.grams!).toBeGreaterThan(0);
  expect(afterMake.length).toBeGreaterThanOrEqual(beforeMake.length);
  await nav(page, "Pantry").click();
  await expect(page.getByRole("listitem").filter({ hasText: "cooked farro" })).toContainText("Use by");
  await step(page, "11d-pantry");

  // 12. Save a recipe from a fixture page with the save button, undo it, and save it again.
  await serveSite(context);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: APP });
  await page.goto("/library/save-button");
  await button(page, /^Mac or PC/).click();
  await page.getByRole("button", { name: "Copy the bookmark for a computer", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copied." })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^javascript:/);
  const script = decodeURIComponent(copied.replace(/^javascript:/, ""));
  await step(page, "12a-save-button-setup");
  const savedCards = async () => (await library(page)).filter((c) => c.title === "Final Journey Lemon Chicken");

  await page.goto(RECIPE_URL);
  let tab = await tapSaveButton(page, script);
  await tab.clock.setFixedTime(new Date(NOW));
  await expect(tab.getByRole("heading", { name: "Saved: Final Journey Lemon Chicken" })).toBeVisible();
  expect(new URL(tab.url()).hash, "the data is cleared from the address").toBe("");
  await step(tab, "12b-saved");
  expect(await savedCards()).toHaveLength(1);
  await tab.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(tab.getByRole("heading", { name: "Save undone" })).toBeVisible();
  expect(await savedCards(), "Undo deletes the card").toHaveLength(0);
  await step(tab, "12c-undone");
  await tab.close();

  tab = await tapSaveButton(page, script);
  await expect(tab.getByRole("heading", { name: "Saved: Final Journey Lemon Chicken" })).toBeVisible();
  await step(tab, "12d-saved-again");
  await tab.close();
  const saved = await savedCards();
  expect(saved).toHaveLength(1);
  expect(saved[0].course).toBe("main");
  expect(saved[0].mealTypes).toContain("dinner");
  expect(saved[0].sourceUrl).toBe(RECIPE_URL);
  const savedJson = JSON.stringify(await library(page));
  expect(savedJson, "no planted directions stored").not.toContain("PLANTED");

  // 12 (cont.). A prep bowl needs a base and a protein (plan §4 phase 11), so a protein is made
  // too, next to step 11's farro: chickpeas from the Beans and lentils templates.
  await page.goto("/");
  await nav(page, "Prep").click();
  await expect(heading(page, "Templates")).toBeVisible();
  const legumes = page.getByRole("list", { name: "Beans and lentils", exact: true });
  const chickpeas = legumes.getByRole("listitem").filter({ hasText: /^Chickpeas/ });
  await chickpeas.first().getByRole("button", { name: /^Chickpeas/ }).click();
  await page.getByLabel("Batches").fill("3");
  await page.getByRole("button", { name: "Plan this batch" }).click();
  await expect(batches).toContainText(/chickpea/i);
  await batches.getByRole("button", { name: /^Chickpeas/ }).click();
  await button(page, "Made it").click();
  await dialog.getByRole("button", { name: "Add to pantry" }).click();
  await expect(page.getByRole("list", { name: "Made batches", exact: true })).toContainText(/Chickpeas/);
  expect((await pantry(page)).find((i) => i.name === "cooked chickpeas"), "cooked chickpeas in the pantry").toBeTruthy();
  await step(page, "12e-protein-made", true);

  // Generate the week again (Re-plan unlocked), switch Wednesday's lunch to its own meal, and it
  // is a prep bowl made from step 11's farro. (Friday's lunch, switched in step 5, already becomes
  // a farro and chickpea bowl in the re-plan, and bowls on consecutive days must differ, so the day
  // switched here is Wednesday, which has no bowl next to it.)
  await home(page);
  await openWeekMeals(page);
  await expect(meal(page, "Wednesday lunch")).toBeVisible();
  const replanned = page.waitForResponse((r) => r.url().includes("/api/plan/replan") && r.request().method() === "POST");
  await button(page, "Re-plan unlocked").click();
  await button(page, "Re-plan unlocked").click();
  expect((await replanned).ok()).toBe(true);
  await expect(button(page, "Re-plan unlocked")).toBeEnabled({ timeout: 30_000 });
  const regenerated = await meals(page);
  expect(regenerated).toHaveLength(21);
  for (const m of regenerated) noSesame(m);
  expect(regenerated.filter((m) => m.slot !== "lunch" || m.kind === "idea").every((m) => m.title)).toBe(true);
  const fridayLunch = await mealAt(page, 4, "lunch");
  console.log(`VERIFIER step 12 Friday lunch after re-plan: ${fridayLunch.title} (${fridayLunch.source})`);
  await step(page, "12f-week-regenerated");
  const ownLunch = meal(page, "Wednesday lunch");
  await summary(page, "Wednesday lunch").click();
  await expect(ownLunch).toContainText("Leftovers from Tuesday");
  await ownLunch.getByRole("button", { name: "Give it its own meal" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Choose for me/ }).click();
  await expect(ownLunch).not.toContainText("Leftovers from");
  await expect.poll(async () => (await mealAt(page, 2, "lunch")).kind).toBe("idea");
  const bowl = await mealAt(page, 2, "lunch");
  console.log(`VERIFIER step 12 Wednesday lunch: ${JSON.stringify({ title: bowl.title, source: bowl.source, ingredients: bowl.ingredients.map((i) => i.name) })}`);
  expect(bowl.source, "Wednesday lunch is a prep bowl").toBe("prep");
  expect(bowl.title).toMatch(/^Prep bowl:/);
  expect(bowl.ingredients.map((i) => i.name), "made from step 11's farro").toContain("cooked farro");
  noSesame(bowl);
  await expect(ownLunch.getByTestId("meal-title")).toContainText(/Prep bowl:.*farro/i);
  await step(page, "12g-prep-bowl-lunch");

  // 13. Import a fixture file of 20 recipes with a dressing and a line with no ingredients.
  await nav(page, "Library").click();
  await page.getByRole("link", { name: "Import a file", exact: true }).click();
  await expect(heading(page, "Import a file")).toBeVisible();
  await page.getByLabel("Recipe file").setInputFiles(recipeFile);
  await button(page, "Import").click();
  const report = page.getByRole("region", { name: "This import" });
  await expect(report).toBeVisible({ timeout: 30_000 });
  const reportRow = (label: string) => report.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd[1]");
  await expect(reportRow("New recipes")).toHaveText("20");
  await expect(report.getByText("The AI has read all 19 recipes.")).toBeVisible({ timeout: 60_000 });
  await step(page, "13a-imported-and-read");

  const imported = (await library(page)).filter((c) => c.title.startsWith("File "));
  expect(imported).toHaveLength(20);
  const dressing = imported.find((c) => c.title === "File Tarragon Dressing")!;
  expect(dressing.course, "the dressing is an extra").toBe("dressing");
  const blank = imported.find((c) => c.title === "File Cut Short Pie")!;
  expect(blank.state, "the line with no ingredients is a blank card").toBe("blank");
  expect(imported.filter((c) => c.title !== "File Cut Short Pie").every((c) => c.state === "read"), "every other card read").toBe(true);
  expect(JSON.stringify(await library(page)), "no planted fields stored").not.toContain("PLANTED");

  await page.goto("/library");
  const list = page.getByRole("list", { name: "Recipes" }).locator(":scope > li");
  await button(page, "Meal · Cuisine · Time").click();
  await button(page, "Extras").click();
  await expect(list.filter({ hasText: "File Tarragon Dressing" })).toHaveCount(1);
  await expect(list.filter({ hasText: "File Bean Chili" })).toHaveCount(0);
  await step(page, "13b-dressing-is-extra");
  await button(page, "All").click();
  await page.getByLabel("Search").fill("Cut Short");
  await expect(list).toHaveCount(1);
  await expect(list).toContainText("No ingredients yet");
  await step(page, "13c-blank-card");

  // Import the same file again: nothing changes.
  const before = JSON.stringify(await library(page));
  await page.goto("/library/import");
  await page.getByLabel("Recipe file").setInputFiles(recipeFile);
  await button(page, "Import").click();
  await expect(reportRow("Already in your library")).toHaveText("20", { timeout: 30_000 });
  await expect(reportRow("New recipes")).toHaveText("0");
  await expect(report.getByText("Nothing new for the AI to read.")).toBeVisible();
  expect(JSON.stringify(await library(page)), "library unchanged by the second import").toBe(before);
  await step(page, "13d-reimported-nothing-new");

  // Add the dressing to Saturday's dinner: it is on the shopping list.
  await home(page);
  await openWeekMeals(page);
  await summary(page, "Saturday dinner").click();
  const satDinner = meal(page, "Saturday dinner");
  await satDinner.getByRole("button", { name: "Add an extra", exact: true }).click();
  await page.getByLabel("Search extras").fill("tarragon");
  await button(page, "Add File Tarragon Dressing").click();
  await expect(satDinner.getByRole("listitem", { name: "Extra: File Tarragon Dressing" })).toBeVisible();
  await satDinner.getByRole("listitem", { name: "Extra: File Tarragon Dressing" }).scrollIntoViewIfNeeded();
  await step(page, "13e-dressing-on-dinner");
  const shopping = (await planState(page)).shopping;
  expect(shopping.some((s) => /tarragon/i.test(s.name)), `tarragon on the list: ${shopping.map((s) => s.name).join(", ")}`).toBe(true);
  await page.getByRole("link", { name: "Shopping List", exact: true }).click();
  await expect(page.getByText(/tarragon/i).first()).toBeVisible();
  const tarragon = page.getByRole("checkbox", { name: /tarragon/i });
  await tarragon.scrollIntoViewIfNeeded();
  await expect(tarragon).toBeInViewport();
  await step(page, "13f-shopping-has-dressing");

  // 14. Give three imported cards known per-serving weights through the real card editor API.
  // Only setup uses writes via the API. All portion, swap and shopping actions use the UI.
  const api = page.request;
  await expect(await api.put("/api/settings", { data: { units: "metric" } })).toBeOK();
  const seed = async (original: string, title: string, slot: string, ingredients: [string, number][]) => {
    const id = imported.find(c => c.title === original)!.id;
    await expect(await api.put(`/api/library/${id}`, { data: {
      title, summary: "", creator: null, cuisine: null, tags: [], note: "", course: "main",
      mealTypes: [slot], cookMinutes: 10, servings: 1,
      ingredients: ingredients.map(([name, grams]) => ({ name, qty: grams, unit: "g", grams })),
    } })).toBeOK();
  };
  const salad = "Radish and fennel salad";
  await seed("File Picnic Sandwich", salad, "lunch", [["radishes", 80], ["fennel", 170]]);
  await returnFromShopping(page);
  await summary(page, "Wednesday lunch").click();
  await ownLunch.getByRole("button", { name: "Swap", exact: true }).click();
  await dialog.getByRole("button", { name: /^Radish and fennel salad/ }).click();
  await expect(ownLunch.getByTestId("meal-title")).toHaveText(salad);
  const initialLunch = await mealAt(page, 2, "lunch");
  expect(initialLunch.servings).toBe(2);
  expect(initialLunch.portion?.baseGrams).toBe(250);
  expect(initialLunch.ingredients.map(i => i.grams)).toEqual([160, 340]);
  const buy = async (name: string) => (await planState(page)).shopping.find(s => s.name === name);
  expect(await buy("radishes")).toMatchObject({ qty: 160, unit: "g", checked: false });
  const radishes = ownLunch.getByRole("list", { name: "Ingredients" }).locator("li").filter({ hasText: /radishes/i });
  await expect(radishes).toContainText("160 g");
  await ownLunch.getByRole("button", { name: "Portion size" }).click();
  await dialog.getByLabel("Amount per person").fill("300");
  await step(page, "14a-portion-draft");
  await dialog.getByRole("button", { name: "Save portion" }).click();
  await expect(ownLunch).toContainText("Portion · 300 g");
  await expect(radishes).toContainText("192 g");
  await radishes.scrollIntoViewIfNeeded();
  const resized = await mealAt(page, 2, "lunch");
  expect(resized.portion?.current).toMatchObject({ amount: 300, unit: "g", grams: 300, baseGrams: 250 });
  expect(resized.ingredients.map(i => i.grams)).toEqual([192, 408]);
  await step(page, "14b-scaled-lunch");
  await page.getByRole("link", { name: "Shopping List", exact: true }).click();
  expect(await buy("radishes")).toMatchObject({ qty: 195, unit: "g", checked: false });
  const purchase = page.getByRole("checkbox", { name: /radishes.*195 g/i });
  await purchase.scrollIntoViewIfNeeded();
  await expect(purchase).toBeVisible();
  await step(page, "14c-scaled-shopping");

  // The batch made in step 11 expires on Saturday. Sunday still needs its own 480 g
  // cooked, with 160 g dry on hand. A neutral title tests the ingredient allergy check.
  const sunday = await mealAt(page, 6, "dinner");
  expect(sunday.eaters).toContain(sam.id);
  expect(sunday.date).toBe("2027-06-13");
  expect(cookedFarro).toMatchObject({ useBy: "2027-06-12" });
  const alternative = "Farro with leeks";
  await seed("File Tofu Stir", "Ginger noodles", "dinner", [["noodles", 200], ["sesame", 5]]);
  await seed("File Barley Pilaf", alternative, "dinner", [["cooked farro", 480 / sunday.servings], ["leeks", 50]]);
  await expect(await api.post("/api/pantry", { data: { source: "manual", items: [
    { name: "farro", qty: 160, grams: 160, unit: "g", category: "grains_pasta", kind: "tracked", status: "in", useBy: null },
  ] } })).toBeOK();
  await returnFromShopping(page);
  const dinner = meal(page, "Sunday dinner");
  await summary(page, "Sunday dinner").click();
  await dinner.getByRole("button", { name: "Swap", exact: true }).click();
  const unsafe = dialog.getByRole("region", { name: "Excluded" }).locator(".swap-exclusion").filter({ hasText: "Ginger noodles" });
  await expect(unsafe).toContainText("Contains sesame · Household allergy");
  await expect(dialog.getByRole("button", { name: /Ginger noodles/ })).toHaveCount(0);
  await unsafe.scrollIntoViewIfNeeded();
  await step(page, "14d-excluded");
  await dialog.getByRole("button", { name: /^Farro with leeks/ }).click();
  await expect(dialog).toBeHidden();
  await expect(dinner.getByTestId("meal-title")).toHaveText(alternative);
  await dinner.getByTestId("meal-title").scrollIntoViewIfNeeded();
  const swapped = await mealAt(page, 6, "dinner");
  expect(swapped).toMatchObject({ id: sunday.id, date: sunday.date, eaters: sunday.eaters, title: alternative, source: "library" });
  expect(swapped.ingredients).toContainEqual(expect.objectContaining({ name: "cooked farro", grams: 480 }));
  for (const m of await meals(page)) noSesame(m);
  await step(page, "14e-chosen-dinner");
  await page.getByRole("link", { name: "Shopping List", exact: true }).click();
  expect(await buy("farro")).toMatchObject({ qty: 40, unit: "g", dryWeight: { onHand: 160, short: 40 } });
  await button(page, "Dry weight for farro").click();
  await expect(page.getByText(/840 g cooked needed, less 360 g prepared and in date/)).toBeVisible();
  await expect(page.getByText("480 g cooked ÷ 2.4 = 200 g dry.")).toBeVisible();
  const more = page.getByText(/160 g dry in the pantry, so you need 40 g more/);
  await expect(more).toBeVisible();
  await more.scrollIntoViewIfNeeded();
  await step(page, "14f-dry-farro");

  await page.setViewportSize({ width: 780, height: 844 });
  for (const [url, left, right, shot] of [
    ["/today", /Tuesday, June 8/, "Your week", "14g-today-week"],
    ["/pantry", "Pantry", "Shopping List", "14h-pantry-shopping"],
  ] as const) {
    await page.goto(url);
    const leaves = page.locator(".leaf");
    await expect(leaves).toHaveCount(2);
    // The accessible page names are visually hidden. Check the actual content on both sides.
    await expect(leaves.first().getByRole("heading", { name: left, exact: true })).toHaveCount(1);
    await expect(leaves.last().getByRole("heading", { name: right, exact: true })).toHaveCount(1);
    if (url === "/today") {
      await expect(leaves.first().getByRole("listitem", { name: "Tuesday breakfast" })).toBeInViewport();
      const days = leaves.last().getByRole("list", { name: "Dinners this week" }).getByRole("listitem");
      await expect(days).toHaveCount(7);
      await expect(days.first()).toBeInViewport();
    } else {
      await expect(leaves.first().getByRole("heading", { name: "Ready to use" })).toBeInViewport();
      await expect(leaves.last().getByRole("checkbox").first()).toBeInViewport();
      await expect(leaves.last().getByRole("checkbox", { name: /farro.*40 g/i })).toHaveCount(1);
    }
    const boxes = await leaves.evaluateAll(nodes => nodes.map(node => {
      const { x, y, width } = node.getBoundingClientRect();
      return { x, y, width };
    }));
    expect(Math.abs(boxes[0].width - 390)).toBeLessThanOrEqual(1);
    expect(Math.abs(boxes[1].width - 390)).toBeLessThanOrEqual(1);
    expect(boxes[1].x).toBeCloseTo(boxes[0].x + boxes[0].width, 0);
    expect(boxes[1].y).toBeCloseTo(boxes[0].y, 0);
    await step(page, shot);
  }

  expect(await page.content()).not.toMatch(/e2e-test-session-secret|e2e-owner@example|AI_API_KEY|FDC_API_KEY/);
  expect(problems).toEqual([]);
});
