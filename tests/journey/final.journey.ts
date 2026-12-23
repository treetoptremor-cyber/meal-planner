import { openWeekMeals, finishReview, returnFromShopping } from "../e2e/plan-navigation";
// §5, in order, on a phone, starting from an empty database. Run with `npm run e2e:journey`.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER, E2E_PORT } from "../e2e/env";
import { goTo } from "../e2e/nav";
import { shelfPhoto } from "../fixtures/photos";

/** A recipe page of our own, served on a made-up address for the save button to read. */
const RECIPE_SITE = "https://journey-kitchen.example.test";
const RECIPE_PAGE = `<!doctype html><html><head><title>Fennel and carrot soup</title>
<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Recipe",
  name: "Fennel and carrot soup",
  description: "PLANTED description",
  recipeIngredient: ["2 fennel bulbs", "4 carrots", "1 onion"],
  recipeInstructions: [{ "@type": "HowToStep", text: "PLANTED simmer everything" }],
  recipeYield: "4 servings",
  totalTime: "PT35M",
  recipeCategory: "Dinner",
  keywords: "Main, Dinner",
})}</script></head><body><h1>Fennel and carrot soup</h1></body></html>`;

/** A recipe file of 20 recipes of our own: 18 dinners, a dressing, and a line with no ingredients. */
const RECIPE_FILE = [
  ...Array.from({ length: 18 }, (_, index) => ({
    url: `https://journey-file.example.test/supper-${index + 1}`,
    title: `Supper number ${index + 1}`,
    ingredients: [["1 lb ground turkey", "2 cups lentils", "1 lb cod", "2 cups chickpeas", "6 eggs", "1 lb pork loin"][index % 6], "2 carrots"],
    keywords: ["Main", "Dinner"],
    yield: "4 servings",
    total_time: "PT35M",
  })),
  {
    url: "https://journey-file.example.test/chive-dressing",
    title: "Chive dressing",
    ingredients: ["1 bunch chives", "2 limes"],
    keywords: ["Dressing"],
    yield: "4 servings",
  },
  { url: "https://journey-file.example.test/cut-short", title: "A recipe that was cut short" },
]
  .map((recipe) => JSON.stringify(recipe))
  .join("\n");

/** A Tuesday, so "today" in the diary has a Monday behind it. */
const NOW = "2027-06-08T12:00:00";
const WEEK = "2027-06-07";

interface Meal {
  id: number;
  slot: "breakfast" | "lunch" | "dinner";
  date: string;
  title: string;
  eaters: number[];
  servings: number;
  ingredients: { name: string }[];
}
interface Item {
  id: number;
  name: string;
  qty: number | null;
  status: string;
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const summary = (page: Page, name: string) => meal(page, name).locator("button[aria-expanded]");
// The pages are in the menu now.
const nav = (page: Page, name: string) => ({ click: () => goTo(page, name) });
/** The week is the home page, reached by the app's name. */
const home = (page: Page) => page.getByRole("link", { name: "Déjeuner", exact: true }).click();

const pantry = async (page: Page) => ((await (await page.request.get("/api/pantry")).json()).items as Item[]);
const meals = async (page: Page) =>
  ((await (await page.request.get(`/api/plan?week=${WEEK}`)).json()).days as { meals: Meal[] }[]).flatMap(
    (day) => day.meals,
  );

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
    await page.screenshot({ path: path.join(process.env.SCREENSHOTS_DIR, `${name}.png`), scale: "css", fullPage: true });
  }
}

test("the whole week, from an empty app", async ({ page }) => {
  test.setTimeout(240_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await button(page, "Sign in for testing").click();

  // 1. Two people, one with a sesame allergy.
  await page.getByRole("link", { name: "Set up your household" }).click();
  await expect(heading(page, "Who eats?")).toBeVisible();
  for (const name of ["Sam", "Alex"]) {
    await page.getByLabel("Add a person").fill(name);
    await button(page, "Add").click();
    await expect(page.getByLabel(`Name of ${name}`)).toBeVisible();
  }
  await button(page, "Next").click();
  await expect(heading(page, "Hard rules")).toBeVisible();
  await button(page, "Sesame").click();
  await expect(page.getByText(/Allergy · \d+ foods blocked/)).toBeVisible();
  for (const title of ["Check the lists", "Tastes and targets", "Your kitchen"]) {
    await button(page, "Next").click();
    await expect(heading(page, title)).toBeVisible();
  }
  await button(page, "Finish setup").click();
  await expect(page.getByText("Cooking for Sam, Alex.")).toBeVisible();
  await checkPhoneLayout(page, "journey-01-set-up");

  // 2. The pantry, from a photo and from a typed list.
  await nav(page, "Pantry").click();
  await button(page, "Add food").click();
  await button(page, "Photo").click();
  await page
    .getByLabel("Photos")
    .setInputFiles([{ name: "shelf.png", mimeType: "image/png", buffer: shelfPhoto(1, 400, 300) }]);
  await button(page, "Read photo").click();
  await page.getByRole("button", { name: /^Save \d+ items?$/ }).click();
  await expect.poll(async () => (await pantry(page)).length).toBeGreaterThan(0);
  const fromPhoto = (await pantry(page)).length;
  await button(page, "Add food").click();
  await button(page, "Type").click();
  await page.getByLabel("What do you have?").fill("3 carrots, 1 bag of spinach, 1 lb ground turkey, 2 lb rice, cumin");
  await button(page, "Read items").click();
  await page.getByRole("button", { name: /^Save \d+ items?$/ }).click();
  await expect.poll(async () => (await pantry(page)).length).toBeGreaterThan(fromPhoto);
  await checkPhoneLayout(page, "journey-02-pantry");

  // 3. Three recipe links.
  await nav(page, "Library").click();
  await button(page, "Add recipes by link").click();
  await page
    .getByLabel("Add recipes by link")
    .fill(
      [
        "https://recipes.example.com/lemon-chickpea-skillet",
        "https://blog.example.com/weeknight-tofu",
        "https://recipes.example.com/lentil-apple-salad",
      ].join("\n"),
    );
  await button(page, "Add to library").click();
  await expect(page.getByRole("list", { name: "Added links" })).toBeVisible();
  await button(page, "Back to Library").click();
  await expect(page.getByRole("list", { name: "Recipes" }).getByRole("listitem")).toHaveCount(3);
  await checkPhoneLayout(page, "journey-03-library");

  // 4. A week, with two breakfasts of my own: one searched in the library, one typed in.
  await home(page);
  await page.getByRole("link", { name: "Plan my week", exact: true }).click();
  await button(page, "My breakfasts").click();
  await button(page, "Search your library").click();
  await page.getByLabel("Search your library").fill("lentil");
  await page.getByRole("button", { name: /^Add .*lentil/i }).first().click();
  await expect(page.getByRole("list", { name: "My breakfasts" })).toContainText(/lentil/i);
  await button(page, "Type breakfasts in").click();
  await page.getByLabel("Type breakfasts in").fill("oatmeal with banana");
  await button(page, "Read my breakfasts").click();
  await expect(page.getByLabel("Breakfast 1 name")).toHaveValue("Oatmeal with banana");
  await button(page, "Save breakfasts").click();
  await expect(page.getByRole("list", { name: "My breakfasts" })).toContainText("Oatmeal with banana");
  await button(page, "Plan my week").click();
  await button(page, "Make the plan").click();
  await finishReview(page);
  await expect(page.getByRole("listitem", { name: /(breakfast|lunch|dinner)$/ })).toHaveCount(21);
  const planned = await meals(page);
  // A breakfast every day, from the two, never the same two mornings running.
  const mornings = planned.filter((entry) => entry.slot === "breakfast").sort((a, b) => a.date.localeCompare(b.date));
  expect(mornings).toHaveLength(7);
  expect(new Set(mornings.map((entry) => entry.title)).size).toBeGreaterThanOrEqual(2);
  mornings.forEach((entry, index) => index && expect(entry.title).not.toBe(mornings[index - 1].title));
  // Both eat every meal, so no meal may hold sesame.
  for (const entry of planned) {
    const words = [entry.title, ...entry.ingredients.map((ingredient) => ingredient.name)].join(" ");
    expect(words, `${entry.date} ${entry.slot}`).not.toMatch(/sesame|tahini/i);
  }
  await checkPhoneLayout(page, "journey-04-week");

  // 5. Swap a dinner and a breakfast, give a lunch its own meal, take one person off a dinner.
  await summary(page, "Wednesday breakfast").click();
  const morning = meal(page, "Wednesday breakfast").getByTestId("meal-title");
  const breakfastBefore = (await morning.textContent())!;
  await meal(page, "Wednesday breakfast").getByRole("button", { name: "Swap" }).click();
  await page.getByRole("dialog", { name: "Swap" }).getByRole("button", { name: "Choose for me" }).click();
  await expect(morning).not.toHaveText(breakfastBefore);

  await summary(page, "Thursday dinner").click();
  const title = meal(page, "Thursday dinner").getByTestId("meal-title");
  const before = (await title.textContent())!;
  await meal(page, "Thursday dinner").getByRole("button", { name: "Swap" }).click();
  await page.getByRole("dialog", { name: "Swap" }).getByRole("button", { name: "Choose for me" }).click();
  await expect(title).not.toHaveText(before);

  await summary(page, "Friday lunch").click();
  const lunch = meal(page, "Friday lunch");
  await expect(lunch).toContainText("Leftovers from Thursday");
  await lunch.getByRole("button", { name: "Give it its own meal" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Choose for me/ }).click();
  await expect(lunch).not.toContainText("Leftovers from");

  await summary(page, "Saturday dinner").click();
  const saturday = meal(page, "Saturday dinner");
  await saturday.getByRole("button", { name: "Who's eating" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Alex", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Alex", exact: true })).toHaveAttribute("aria-pressed", "false");
  await checkPhoneLayout(page, "journey-05-changes");
  await button(page, "Done").click();

  // 6. Tick three things off the shopping list.
  await page.getByRole("link", { name: "Shopping List", exact: true }).click();
  const had = (await pantry(page)).length;
  const ticked = page.getByRole("checkbox", { checked: true });
  for (let count = 1; count <= 3; count++) {
    await page.getByRole("checkbox", { checked: false }).first().click();
    await expect(ticked).toHaveCount(count);
  }
  expect((await pantry(page)).length).toBeGreaterThan(had);
  await checkPhoneLayout(page, "journey-06-shopping");

  // 7. Cook Monday's dinner and Tuesday's breakfast, and see the pantry change.
  await returnFromShopping(page);
  for (const [day, slot] of [["Monday", "dinner"], ["Tuesday", "breakfast"]]) {
    const dinner = meal(page, `${day} ${slot}`);
    // Cards open before the shopping list was shown are closed again now.
    await summary(page, `${day} ${slot}`).click();
    const stock = await pantry(page);
    await dinner.getByRole("button", { name: "Cooked", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Take from the pantry" })).toBeVisible();
    const lines = dialog.getByRole("list", { name: "From the pantry" }).getByRole("listitem");
    if (day === "Monday") {
      // Say what was used, in case the app had nothing to suggest.
      if ((await lines.count()) === 0) {
        await dialog.getByRole("button", { name: "Used something else?" }).click();
        const substitute = page.getByRole("dialog", { name: "Used something else?" });
        await substitute.getByRole("textbox").fill("1");
        await substitute.getByRole("button", { name: "Add", exact: true }).click();
      }
      await lines.first().getByRole("textbox").fill("1");
      await checkPhoneLayout(page, "journey-07a-cook-preview");
    }
    const used = await lines.count();
    await dialog.getByRole("button", { name: "Confirm cooked" }).click();
    await expect(dinner.getByRole("button", { name: "Undo cooking" })).toBeVisible();
    if (day === "Monday") {
      expect(used).toBeGreaterThan(0);
      expect(await pantry(page)).not.toEqual(stock);
    }
  }
  await checkPhoneLayout(page, "journey-07b-cooked");

  // 8. The day's macros.
  await nav(page, "Notes").click();
  await expect(heading(page, "Notes")).toBeVisible();
  await expect(page.getByTestId("diary-date")).toHaveAttribute("aria-current", "date");
  await button(page, /^Totals/).click();
  await expect(page.getByTestId("total-kcal")).toContainText(/[1-9][\d,]* kcal/);
  await button(page, "Notes").click();
  const eaten = page.getByRole("list", { name: "Eaten" });
  await eaten.getByRole("button").first().click();
  await expect(page.getByTestId("entry-totals")).toContainText("protein");
  await button(page, "Notes").click();
  await checkPhoneLayout(page, "journey-08-day");

  // 9. A snack.
  await button(page, "Quick log").click();
  await page.getByLabel(/^Quick log/).fill("a banana");
  await button(page, "Add").click();
  await expect(eaten.getByRole("listitem", { name: "a banana" })).toBeVisible();
  await checkPhoneLayout(page, "journey-09-snack");

  // 10. Undo Tuesday's cooking.
  await home(page);
  await openWeekMeals(page);
  const cooked = await pantry(page);
  await summary(page, "Tuesday breakfast").click();
  const tuesday = meal(page, "Tuesday breakfast");
  await tuesday.getByRole("button", { name: "Undo cooking" }).click();
  await expect(tuesday.getByRole("button", { name: "Cooked", exact: true })).toBeVisible();
  expect((await pantry(page)).length).toBeGreaterThanOrEqual(cooked.length);
  await expect(meal(page, "Monday dinner")).toContainText("· Cooked");
  await checkPhoneLayout(page, "journey-10-undone");
  await nav(page, "Notes").click();
  await expect(eaten.getByRole("listitem", { name: "a banana" })).toBeVisible();
  // Tuesday's breakfast is gone from the day. (Only the entries, not their breakdowns.)
  await expect(eaten.locator(":scope > li")).toHaveCount(1);

  // 11. Switch a grain template to another grain, plan the batch, make it, and see it in the
  // pantry.
  await nav(page, "Prep").click();
  await expect(heading(page, "Templates")).toBeVisible();
  await page.getByRole("list", { name: "Grains", exact: true }).getByRole("button", { name: /^Quinoa/ }).click();
  await button(page, "Edit").click();
  await page.getByLabel("Main ingredient").selectOption("bulgur");
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Bulgur");
  await expect(page.getByLabel("Makes (grams)")).toHaveValue("392");
  await checkPhoneLayout(page, "journey-11a-swap-grain");
  await button(page, "Save template").click();
  await button(page, "Plan this batch").click();
  const batches = page.getByRole("list", { name: "Planned batches" });
  await batches.getByRole("button", { name: /^Bulgur/ }).click();
  await expect(page.getByText(/Still to buy: bulgur/)).toBeVisible();
  await checkPhoneLayout(page, "journey-11b-planned");

  // Buy it from the week's list, then make it.
  await nav(page, "Shopping List").click();
  await page.getByRole("checkbox", { name: /bulgur/ }).click();
  await expect(page.getByRole("checkbox", { name: /bulgur/ })).toBeChecked();
  const dryGrams = async () => (await pantry(page)).find((item) => item.name === "bulgur");
  expect(await dryGrams()).toBeTruthy();
  await nav(page, "Prep").click();
  await batches.getByRole("button", { name: /^Bulgur/ }).click();
  await button(page, "Made it").click();
  await expect(page.getByRole("dialog").getByRole("list", { name: "From the pantry" })).toContainText("bulgur");
  // Into the freezer, so it still keeps for the week step 12 plans.
  await page.getByRole("dialog").getByRole("button", { name: "Freezer", exact: true }).click();
  await checkPhoneLayout(page, "journey-11c-made-it");
  await page.getByRole("dialog").getByRole("button", { name: "Add to pantry" }).click();
  await expect(page.getByRole("list", { name: "Made batches" })).toContainText("Bulgur");
  expect(await dryGrams()).toBeUndefined();

  await nav(page, "Pantry").click();
  const result = page.getByRole("listitem").filter({ hasText: "cooked bulgur" });
  await expect(result).toContainText("Made from bulgur");
  await expect(result).toContainText("Use by");
  await checkPhoneLayout(page, "journey-11d-pantry");

  // 12. Save a recipe with the save button, undo it, and save it again.
  const origin = `http://localhost:${E2E_PORT}`;
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await page.context().route(`${RECIPE_SITE}/**`, (route) => route.fulfill({ contentType: "text/html", body: RECIPE_PAGE }));
  await nav(page, "Library").click();
  await page.getByRole("link", { name: "Set up the save button" }).click();
  await button(page, /^Mac or PC/).click();
  await button(page, "Copy the bookmark for a computer").click();
  await expect(page.getByRole("status").filter({ hasText: "Copied." })).toBeVisible();
  const script = decodeURIComponent((await page.evaluate(() => navigator.clipboard.readText())).replace(/^javascript:/, ""));
  const titles = async () =>
    ((await (await page.request.get("/api/library")).json()).cards as { title: string }[]).map((card) => card.title);

  const site = await page.context().newPage();
  const tapSaveButton = async () => {
    const opened = page.context().waitForEvent("page");
    await site.evaluate(script);
    return opened;
  };
  await site.goto(`${RECIPE_SITE}/fennel-and-carrot-soup`);
  let saved = await tapSaveButton();
  await expect(saved.getByRole("heading", { name: "Saved: Fennel and carrot soup" })).toBeVisible();
  expect(await titles()).toContain("Fennel and carrot soup");
  await button(saved, "Undo").click();
  await expect(saved.getByRole("heading", { name: "Save undone" })).toBeVisible();
  expect(await titles()).not.toContain("Fennel and carrot soup");
  await saved.close();
  saved = await tapSaveButton();
  await expect(saved.getByRole("heading", { name: "Saved: Fennel and carrot soup" })).toBeVisible();
  await expect(saved.getByText("3 ingredients · Dinner")).toBeVisible();
  await checkPhoneLayout(saved, "journey-12a-saved");
  expect((await titles()).filter((title) => title === "Fennel and carrot soup")).toHaveLength(1);
  await saved.close();
  await site.close();
  await page.bringToFront();

  // A protein to go in a bowl with the bulgur from step 11. White beans, because none of the
  // meals the placeholder AI writes uses them, so next week's dinners leave them alone.
  await nav(page, "Prep").click();
  await page.getByRole("list", { name: "Beans and lentils", exact: true }).getByRole("button", { name: /^White beans/ }).click();
  await button(page, "Plan this batch").click();
  await expect(batches).toContainText(/white beans/i);
  const dryBeans = { name: "white beans", category: "grains_pasta", kind: "tracked", qty: 500, unit: "g", grams: 500, status: "in", useBy: null };
  expect((await page.request.post("/api/pantry", { data: { source: "manual", items: [dryBeans] } })).ok()).toBe(true);
  await batches.getByRole("button", { name: /^White beans/ }).click();
  await button(page, "Made it").click();
  await expect(page.getByRole("dialog").getByRole("list", { name: "From the pantry" })).toContainText("white beans");
  await page.getByRole("dialog").getByRole("button", { name: "Freezer", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Add to pantry" }).click();
  await expect(page.getByRole("list", { name: "Made batches" })).toContainText("White beans");

  // Generate next week, plan around both preps, and switch a lunch to its own meal.
  await home(page);
  await button(page, "Next week").click();
  await expect(heading(page, "Week of Jun 14, 2027")).toBeVisible();
  await page.getByRole("link", { name: "Plan my week", exact: true }).click();
  await button(page, /^This week's preps/).click();
  await expect(page.getByRole("group", { name: "Preps to plan around" })).toContainText(/bulgur/i);
  await button(page, "Plan my meals").click();
  await finishReview(page);
  await expect(page.getByRole("listitem", { name: /(breakfast|lunch|dinner)$/ })).toHaveCount(21);
  await button(page, "This week's preps").click();
  const weekPreps = page.getByRole("list", { name: "This week's preps" });
  for (const name of [/bulgur/i, /white beans/i]) {
    // Frozen food waits until it is asked for.
    const prep = weekPreps.getByRole("listitem").filter({ hasText: name });
    await prep.getByRole("button", { name: "Plan around it" }).click();
    await expect(prep.getByRole("button", { name: "Plan around it" })).toHaveCount(0);
  }
  await button(page, "This Week").click();
  await openWeekMeals(page);
  await summary(page, "Wednesday lunch").click();
  const bowl = meal(page, "Wednesday lunch");
  await expect(bowl).toContainText("Leftovers from Tuesday");
  await bowl.getByRole("button", { name: "Give it its own meal" }).click();
  await button(page, /^Choose for me/).click();
  await expect(bowl.getByTestId("meal-title")).toHaveText(/^Prep bowl: .*bulgur/i);
  await expect(bowl.getByTestId("meal-title")).toContainText(/white beans/i);
  await expect(bowl).toContainText("From your prep");
  await checkPhoneLayout(page, "journey-12b-prep-bowl");

  // 13. Import a file of 20 recipes, and add its dressing to a dinner.
  await nav(page, "Library").click();
  await page.getByRole("link", { name: "Import a file", exact: true }).click();
  const file = { name: "recipes.jsonl", mimeType: "application/x-ndjson", buffer: Buffer.from(RECIPE_FILE) };
  await page.getByLabel("Recipe file").setInputFiles(file);
  await button(page, "Import").click();
  const imported = page.getByRole("region", { name: "This import" });
  const count = (label: string) => imported.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd[1]");
  await expect(count("New recipes")).toHaveText("20", { timeout: 30_000 });
  await expect(imported.getByText("The AI has read all 19 recipes.")).toBeVisible({ timeout: 60_000 });
  await checkPhoneLayout(page, "journey-13a-imported");

  const library = async () => {
    const { cards } = await (await page.request.get("/api/library")).json();
    return (cards as { id: number; title: string; course: string; state: string }[])
      .map(({ id, title, course, state }) => ({ id, title, course, state }))
      .sort((a, b) => a.id - b.id);
  };
  const after = await library();
  expect(after.find((card) => card.title === "Chive dressing")?.course).toBe("dressing");
  expect(after.find((card) => card.title === "A recipe that was cut short")?.state).toBe("blank");

  await page.getByRole("link", { name: "Back to the Library" }).click();
  const cards = page.getByRole("list", { name: "Recipes" }).locator(":scope > li");
  await button(page, "Meal · Cuisine · Time").click();
  await button(page, "Extras").click();
  await expect(cards.filter({ hasText: "Chive dressing" })).toHaveCount(1);
  await checkPhoneLayout(page, "journey-13b-extras");
  await button(page, "All").click();
  await page.getByLabel("Search").fill("cut short");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("No ingredients yet");
  await checkPhoneLayout(page, "journey-13c-blank");

  // The same file again changes nothing.
  await button(page, "Back to Library").click();
  await page.getByRole("link", { name: "Import a file", exact: true }).click();
  await page.getByLabel("Recipe file").setInputFiles(file);
  await button(page, "Import").click();
  await expect(count("Already in your library")).toHaveText("20", { timeout: 30_000 });
  await expect(count("New recipes")).toHaveText("0");
  await expect(imported.getByText("Nothing new for the AI to read.")).toBeVisible();
  expect(await library()).toEqual(after);

  // The dressing with a dinner is on the shopping list.
  await home(page);
  await openWeekMeals(page);
  await summary(page, "Wednesday dinner").click();
  const dinner = meal(page, "Wednesday dinner");
  await dinner.getByRole("button", { name: "Add an extra", exact: true }).click();
  await page.getByLabel("Search extras").fill("chive");
  await button(page, "Add Chive dressing").click();
  await expect(dinner.getByRole("listitem", { name: "Extra: Chive dressing" })).toBeVisible();
  await checkPhoneLayout(page, "journey-13d-dressing-with-dinner");
  await page.getByRole("link", { name: "Shopping List", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /chive/i })).toBeVisible();
  await checkPhoneLayout(page, "journey-13e-shopping");

  expect(problems).toEqual([]);
});
