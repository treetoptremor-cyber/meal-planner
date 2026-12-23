import { openWeekMeals, finishReview, returnFromShopping } from "./plan-navigation";
// Phase 11 in the browser: importing a recipe file, a week planned from those recipes, lunches
// and extras. The recipes are made up for this test.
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

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const open = (page: Page, name: string) => meal(page, name).locator("button[aria-expanded]").first().click();
const extra = (page: Page, title: string) => page.getByRole("listitem", { name: `Extra: ${title}`, exact: true });

const line = (title: string, keywords: string[], ingredients: string[], more: object = {}) =>
  JSON.stringify({
    url: `https://recipe-file.example.test/${title.toLowerCase().replace(/\W+/g, "-")}`,
    title,
    ingredients,
    keywords,
    yield: "4 servings",
    total_time: "PT25M",
    ...more,
  });

const DINNERS = [
  ["Lemon Chicken Traybake", "2 lb chicken thighs", "American"],
  ["Bean Chili Pot", "2 cups black beans", "Mexican"],
  ["Miso Salmon Plate", "1 lb salmon", "Japanese"],
  ["Lentil Dal Supper", "2 cups lentils", "Indian"],
  ["Turkey Meatball Skillet", "1 lb ground turkey", "Italian"],
  ["Chickpea Stew Night", "2 cups chickpeas", "Greek"],
  ["Beef Barley Bake", "1 lb ground beef", "French"],
  ["Tofu Stir Dinner", "14 oz tofu", "Korean"],
  ["Potato Egg Hash", "6 eggs", "Spanish"],
  ["Cod Fennel Roast", "1 lb cod", "Portuguese"],
].map(([title, main, cuisine]) => line(title, ["Main", "Dinner"], [main, "2 onions"], { cuisine }));

const FILE = [
  ...DINNERS,
  line("Banana Oat Morning", ["Breakfast"], ["2 cups rolled oats", "2 bananas"]),
  line("Toast and Eggs Plate", ["Breakfast"], ["4 eggs", "4 slices bread"]),
  line("Berry Yogurt Cup", ["Breakfast"], ["2 cups yogurt", "1 cup blueberries"]),
  line("Herb Dressing", ["Dressing"], ["1 bunch parsley", "2 lemons"]),
  line("Oat Raisin Bites", ["Dessert"], ["2 cups rolled oats", "1 cup raisins"]),
  line("Skillet Flatbread", ["Bread"], ["500 g bread flour"]),
  line("Tahini Drizzle", ["Sauce"], ["1/2 cup tahini", "1 lemon"]),
  JSON.stringify({ url: "https://recipe-file.example.test/cut-short", title: "Cut Short Pie" }),
  "this line isn't JSON",
].join("\n");

const file = { name: "my-recipes.jsonl", mimeType: "application/x-ndjson", buffer: Buffer.from(FILE) };

async function empty(page: Page, url: "/api/pantry" | "/api/library", key: "items" | "cards") {
  const saved = (await (await page.request.get(url)).json())[key] as { id: number }[];
  for (const entry of saved) await page.request.delete(`${url}/${entry.id}`);
}

/** Takes out whoever an earlier run of this file added. */
async function removePeople(page: Page) {
  const { people } = (await (await page.request.get("/api/household")).json()) as { people: { id: number; name: string }[] };
  for (const person of people.filter(({ name }) => /^Extras (Eve|Sam)$/.test(name))) {
    await page.request.delete(`/api/people/${person.id}`);
  }
}

async function addPerson(page: Page, name: string, rule?: { text: string; kind: "allergy" | "avoid" }) {
  expect((await page.request.post("/api/people", { data: { name } })).ok()).toBe(true);
  const { people } = (await (await page.request.get("/api/household")).json()) as { people: { id: number; name: string }[] };
  const person = people.find((candidate) => candidate.name === name)!;
  if (rule) expect((await page.request.post(`/api/people/${person.id}/rules`, { data: rule })).ok()).toBe(true);
  return person.id;
}

/** A week of its own, far from the weeks other tests plan. */
const MONDAY = new Date(2028, 5, 5, 9, 0, 0);

async function openWeek(page: Page) {
  await page.clock.setFixedTime(MONDAY);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /^Week of Jun 5/ })).toBeVisible();
}

test("import a recipe file, let it be read, and import it again", async ({ page }) => {
  test.setTimeout(120_000);
  await logIn(page);
  await removePeople(page);
  await addPerson(page, "Extras Eve");
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  await empty(page, "/api/pantry", "items");
  await empty(page, "/api/library", "cards");

  await page.goto("/library");
  await page.getByRole("link", { name: "Import a file", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Import a file" })).toBeVisible();
  await page.getByLabel("Recipe file").setInputFiles(file);
  await button(page, "Import").click();

  const summary = page.getByRole("region", { name: "This import" });
  await expect(summary).toBeVisible({ timeout: 30_000 });
  const row = (label: string) => summary.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd[1]");
  await expect(row("New recipes")).toHaveText("18");
  await expect(row("Skipped")).toHaveText("1");
  await expect(summary.getByRole("link", { name: "Download the skipped lines" })).toBeVisible();
  await expect(summary.getByText("The AI has read all 17 recipes.")).toBeVisible({ timeout: 60_000 });
  await checkPhoneLayout(page, "import-1-done");

  await page.getByLabel("Recipe file").setInputFiles(file);
  await button(page, "Import").click();
  await expect(row("Already in your library")).toHaveText("18", { timeout: 30_000 });
  await expect(row("New recipes")).toHaveText("0");
  await expect(summary.getByText("Nothing new for the AI to read.")).toBeVisible();

  await page.goto("/library");
  const cards = page.getByRole("list", { name: "Recipes" }).locator(":scope > li");
  await expect(cards).toHaveCount(18);
  await button(page, "Meal · Cuisine · Time").click();
  await button(page, "Extras").click();
  await expect(cards.filter({ hasText: "Herb Dressing" })).toHaveCount(1);
  await expect(cards.filter({ hasText: "Lemon Chicken Traybake" })).toHaveCount(0);
  await checkPhoneLayout(page, "import-2-extras");
  await button(page, "All").click();
  await page.getByLabel("Search").fill("Cut Short");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("No ingredients yet");
});

test("a week from the file, with extras on a dinner, a day and the week", async ({ page }) => {
  test.setTimeout(180_000);
  await logIn(page);
  await openWeek(page);
  if (await page.getByText("Nothing planned for this week yet.").isVisible()) {
    await page.getByRole("link", { name: "Plan my week", exact: true }).click();
    await button(page, "Make the plan").click();
    await finishReview(page);
  } else await openWeekMeals(page);
  await expect(meal(page, "Sunday dinner")).toBeVisible({ timeout: 60_000 });
  // Planned from the imported recipes: nothing here is an extra, and nothing had to be written.
  const titles = await page.getByTestId("meal-title").allTextContents();
  expect(titles.length).toBeGreaterThanOrEqual(14);
  for (const title of titles)
    expect(["Herb Dressing", "Oat Raisin Bites", "Skillet Flatbread", "Tahini Drizzle"]).not.toContain(title);
  await checkPhoneLayout(page, "week11-1-planned");

  // With a dinner.
  await open(page, "Tuesday dinner");
  await meal(page, "Tuesday dinner").getByRole("button", { name: "Add an extra", exact: true }).click();
  await page.getByLabel("Search extras").fill("herb");
  await checkPhoneLayout(page, "week11-2-picker");
  await button(page, "Add Herb Dressing").click();
  await expect(meal(page, "Tuesday dinner").getByRole("listitem", { name: "Extra: Herb Dressing" })).toBeVisible();

  await page.getByRole("link", { name: "Shopping List", exact: true }).click();
  await expect(page.getByText(/parsley/i).first()).toBeVisible();
  await returnFromShopping(page);

  // With a day.
  await button(page, "Add an extra to Thursday").click();
  await button(page, "Add Oat Raisin Bites").click();
  await expect(extra(page, "Oat Raisin Bites")).toContainText("4 servings");

  // With the week, for as many as its recipe makes, which can be changed.
  await button(page, "Add an extra for the week").click();
  await button(page, "Add Skillet Flatbread").click();
  const bread = extra(page, "Skillet Flatbread");
  const sheet = page.getByRole("dialog");
  await expect(bread).toContainText("4 servings");
  await bread.locator("button[aria-expanded]").click();
  await button(page, "More servings of Skillet Flatbread").click();
  await expect(sheet.getByTestId("extra-servings")).toHaveText("5");
  await checkPhoneLayout(page, "week11-3-extras");

  // Made: its food comes out of the pantry, and undo puts it back.
  const flour = {
    name: "bread flour",
    category: "grains_pasta",
    kind: "tracked",
    qty: 9000,
    unit: "g",
    grams: 9000,
    status: "in",
    useBy: null,
  };
  expect((await page.request.post("/api/pantry", { data: { items: [flour], source: "manual" } })).ok()).toBe(true);
  const have = async () => {
    const { items } = (await (await page.request.get("/api/pantry")).json()) as { items: { name: string; qty: number }[] };
    return items.find((item) => item.name === "bread flour")?.qty ?? 0;
  };
  await sheet.getByRole("button", { name: "Made it", exact: true }).click();
  await expect(button(page, "Confirm made")).toBeVisible();
  await sheet.getByLabel(/^Amount of bread flour to take$/i).fill("750");
  await checkPhoneLayout(page, "week11-4-made");
  await button(page, "Confirm made").click();
  await expect(sheet.getByRole("button", { name: "Undo made" })).toBeVisible();
  expect(await have()).toBe(8250);
  await sheet.getByRole("button", { name: "Undo made", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Made it", exact: true })).toBeVisible();
  expect(await have()).toBe(9000);

  await sheet.getByRole("button", { name: "Close" }).click();
  // Eaten, and taken back.
  const bites = extra(page, "Oat Raisin Bites");
  await bites.locator("button[aria-expanded]").click();
  await sheet.getByRole("button", { name: "Ate it", exact: true }).click();
  await expect(sheet).toContainText(/Eaten by .*Extras Eve/);
  await sheet.getByRole("button", { name: "Not eaten after all", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Ate it", exact: true })).toBeVisible();
  await expect(sheet).not.toContainText("Eaten by");
});

test("an extra that breaks a rule is refused, and one that starts to is taken off", async ({ page }) => {
  test.setTimeout(120_000);
  await logIn(page);
  const sam = await addPerson(page, "Extras Sam", { text: "sesame", kind: "allergy" });
  await openWeek(page);
  await openWeekMeals(page);
  await button(page, "Add an extra for the week").click();
  await button(page, "Add Tahini Drizzle").click();
  const refusal = page.getByRole("alert").filter({ hasText: "can't be added" });
  await expect(refusal).toContainText("Extras Sam: Sesame (tahini)");
  await checkPhoneLayout(page, "week11-5-refused");
  await button(page, "Cancel").click();
  await expect(extra(page, "Tahini Drizzle")).toHaveCount(0);

  await expect(extra(page, "Herb Dressing")).toBeVisible();
  expect((await page.request.post(`/api/people/${sam}/rules`, { data: { text: "parsley", kind: "avoid" } })).ok()).toBe(
    true,
  );
  await openWeek(page);
  await openWeekMeals(page);
  const notes = page.getByRole("list", { name: "Notes about extras" });
  await expect(notes).toContainText(/An extra with Tuesday's dinner was taken off, because it isn't safe for .*Extras Sam/);
  await expect(notes).not.toContainText("Herb Dressing");
  await expect(extra(page, "Herb Dressing")).toHaveCount(0);
  await checkPhoneLayout(page, "week11-6-taken-off");
  await notes.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(notes).toHaveCount(0);
});

test("a lunch of its own, something new, and packed lunch days", async ({ page }) => {
  test.setTimeout(120_000);
  await logIn(page);
  await removePeople(page);
  await addPerson(page, "Extras Eve");
  await openWeek(page);
  await openWeekMeals(page);

  await open(page, "Friday lunch");
  const lunch = meal(page, "Friday lunch");
  if (await lunch.getByRole("button", { name: "Give it its own meal", exact: true }).isVisible()) {
    await lunch.getByRole("button", { name: "Give it its own meal", exact: true }).click();
    await page.getByRole("button", { name: /^Choose for me/ }).click();
  }
  await expect(lunch.getByRole("button", { name: "Use leftovers", exact: true })).toBeVisible();
  await expect(lunch).not.toContainText("Leftovers from");
  await checkPhoneLayout(page, "week11-7-own-lunch");
  await lunch.getByRole("button", { name: "Use leftovers", exact: true }).click();
  await expect(lunch).toContainText("Leftovers from Thursday");

  await open(page, "Wednesday dinner");
  const dinner = meal(page, "Wednesday dinner");
  await dinner.getByRole("button", { name: "Something new", exact: true }).click();
  await button(page, "Write a new idea").click();
  await expect(dinner.getByText("AI", { exact: true })).toBeVisible({ timeout: 30_000 });
  await checkPhoneLayout(page, "week11-8-something-new");

  await page.goto("/profile");
  await page.getByRole("button", { name: /^Packed lunches/ }).click();
  const packed = page.getByRole("group", { name: "Packed lunch days" });
  await expect(packed).toBeVisible();
  const monday = packed.getByRole("button", { name: /^Mon/ });
  await expect(monday).toHaveAttribute("aria-pressed", "false");
  await monday.click();
  await expect(monday).toHaveAttribute("aria-pressed", "true");
  await checkPhoneLayout(page, "week11-9-packed-days");
  await monday.click();
  await expect(monday).toHaveAttribute("aria-pressed", "false");

  await empty(page, "/api/pantry", "items");
  await empty(page, "/api/library", "cards");
  await removePeople(page);
});
