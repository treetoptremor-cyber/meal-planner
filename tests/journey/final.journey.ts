// §5, in order, on a phone, starting from an empty database. Run with `npm run e2e:journey`.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "../e2e/env";
import { shelfPhoto } from "../fixtures/photos";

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
const nav = (page: Page, name: string) => page.getByRole("navigation").getByRole("link", { name, exact: true });
/** The week is the home page, reached by the app's name. */
const home = (page: Page) => page.getByRole("link", { name: "Meal Planner", exact: true }).click();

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
  test.setTimeout(120_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await button(page, "Log in").click();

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
  await button(page, "Photo").click();
  await page
    .getByLabel("Photos")
    .setInputFiles([{ name: "shelf.png", mimeType: "image/png", buffer: shelfPhoto(1, 400, 300) }]);
  await button(page, "Read photo").click();
  await page.getByRole("button", { name: /^Save \d+ items?$/ }).click();
  await expect.poll(async () => (await pantry(page)).length).toBeGreaterThan(0);
  const fromPhoto = (await pantry(page)).length;
  await button(page, "Type").click();
  await page.getByLabel("What do you have?").fill("3 carrots, 1 bag of spinach, 1 lb ground turkey, 2 lb rice, cumin");
  await button(page, "Read items").click();
  await page.getByRole("button", { name: /^Save \d+ items?$/ }).click();
  await expect.poll(async () => (await pantry(page)).length).toBeGreaterThan(fromPhoto);
  await checkPhoneLayout(page, "journey-02-pantry");

  // 3. Three recipe links.
  await nav(page, "Library").click();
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
  await expect(page.getByRole("list", { name: "Recipes" }).getByRole("listitem")).toHaveCount(3);
  await checkPhoneLayout(page, "journey-03-library");

  // 4. A week, with two breakfasts of my own: one searched in the library, one typed in.
  await home(page);
  await button(page, "Plan my week").click();
  await button(page, "Add a breakfast").click();
  await page.getByLabel("Search your library").fill("lentil");
  await page.getByRole("button", { name: /^Add .*lentil/i }).first().click();
  await expect(page.getByRole("list", { name: "My breakfasts" })).toContainText(/lentil/i);
  await button(page, "Add a breakfast").click();
  await page.getByLabel("Type breakfasts in").fill("oatmeal with banana");
  await button(page, "Read my breakfasts").click();
  await expect(page.getByLabel("Breakfast 1 name")).toHaveValue("Oatmeal with banana");
  await button(page, "Save breakfasts").click();
  await expect(page.getByRole("list", { name: "My breakfasts" })).toContainText("Oatmeal with banana");
  await button(page, "Make the plan").click();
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
  await expect(morning).not.toHaveText(breakfastBefore);

  await summary(page, "Thursday dinner").click();
  const title = meal(page, "Thursday dinner").getByTestId("meal-title");
  const before = (await title.textContent())!;
  await meal(page, "Thursday dinner").getByRole("button", { name: "Swap" }).click();
  await expect(title).not.toHaveText(before);

  await summary(page, "Friday lunch").click();
  const lunch = meal(page, "Friday lunch");
  await expect(lunch).toContainText("Leftovers from Thursday");
  await lunch.getByRole("button", { name: "Give it its own meal" }).click();
  await expect(lunch).not.toContainText("Leftovers from");

  await summary(page, "Saturday dinner").click();
  const saturday = meal(page, "Saturday dinner");
  await saturday.getByRole("button", { name: "Alex", exact: true }).click();
  await expect(saturday.getByRole("button", { name: "Alex", exact: true })).toHaveAttribute("aria-pressed", "false");
  await checkPhoneLayout(page, "journey-05-changes");

  // 6. Tick three things off the shopping list.
  await page.getByRole("button", { name: /^Shopping list \(\d+\)$/ }).click();
  const had = (await pantry(page)).length;
  const ticked = page.getByRole("checkbox", { checked: true });
  for (let count = 1; count <= 3; count++) {
    await page.getByRole("checkbox", { checked: false }).first().click();
    await expect(ticked).toHaveCount(count);
  }
  expect((await pantry(page)).length).toBeGreaterThan(had);
  await checkPhoneLayout(page, "journey-06-shopping");

  // 7. Cook Monday's dinner and Tuesday's breakfast, and see the pantry change.
  await button(page, "Meals").click();
  for (const [day, slot] of [["Monday", "dinner"], ["Tuesday", "breakfast"]]) {
    const dinner = meal(page, `${day} ${slot}`);
    // Cards open before the shopping list was shown are closed again now.
    await summary(page, `${day} ${slot}`).click();
    const stock = await pantry(page);
    await dinner.getByRole("button", { name: "Cooked", exact: true }).click();
    await expect(dinner.getByRole("heading", { name: "Take from the pantry" })).toBeVisible();
    const lines = dinner.getByRole("list", { name: "From the pantry" }).getByRole("listitem");
    if (day === "Monday") {
      // Say what was used, in case the app had nothing to suggest.
      if ((await lines.count()) === 0) {
        await dinner.getByLabel("Add another pantry item").selectOption({ index: 1 });
      }
      await lines.first().getByRole("textbox").fill("1");
      await checkPhoneLayout(page, "journey-07a-cook-preview");
    }
    const used = await lines.count();
    await dinner.getByRole("button", { name: "Confirm cooked" }).click();
    await expect(dinner.getByRole("button", { name: "Undo cooking" })).toBeVisible();
    if (day === "Monday") {
      expect(used).toBeGreaterThan(0);
      expect(await pantry(page)).not.toEqual(stock);
    }
  }
  await checkPhoneLayout(page, "journey-07b-cooked");

  // 8. The day's macros.
  await nav(page, "Diary").click();
  await expect(heading(page, "Diary")).toBeVisible();
  await expect(page.getByTestId("diary-date")).toHaveText("Today");
  await expect(page.getByTestId("total-kcal")).toContainText(/[1-9][\d,]* kcal/);
  const eaten = page.getByRole("list", { name: "Eaten" });
  await expect(eaten.getByTestId("entry-totals").first()).toContainText("protein");
  await checkPhoneLayout(page, "journey-08-day");

  // 9. A snack.
  await page.getByLabel(/^Quick log/).fill("a banana");
  await button(page, "Add").click();
  await expect(eaten.getByRole("listitem", { name: "a banana" })).toBeVisible();
  await checkPhoneLayout(page, "journey-09-snack");

  // 10. Undo Tuesday's cooking.
  await home(page);
  const cooked = await pantry(page);
  await summary(page, "Tuesday breakfast").click();
  const tuesday = meal(page, "Tuesday breakfast");
  await tuesday.getByRole("button", { name: "Undo cooking" }).click();
  await expect(tuesday.getByRole("button", { name: "Cooked", exact: true })).toBeVisible();
  expect((await pantry(page)).length).toBeGreaterThanOrEqual(cooked.length);
  await expect(meal(page, "Monday dinner")).toContainText("· Cooked");
  await checkPhoneLayout(page, "journey-10-undone");
  await nav(page, "Diary").click();
  await expect(eaten.getByRole("listitem", { name: "a banana" })).toBeVisible();
  // Tuesday's breakfast is gone from the day. (Only the entries, not their breakdowns.)
  await expect(eaten.locator(":scope > li")).toHaveCount(1);

  // 11. Switch a grain template to another grain, plan the batch, make it, and see it in the
  // pantry.
  await nav(page, "Prep").click();
  await expect(heading(page, "Templates")).toBeVisible();
  const grain = (name: string) => {
    const header = page.getByRole("button", { name: new RegExp(`^${name}\\s*Makes`) });
    const row = page.getByRole("list", { name: "Grains", exact: true }).getByRole("listitem").filter({ has: header });
    return { row, header: row.getByRole("button", { name: new RegExp(`^${name}\\s*Makes`) }) };
  };
  await grain("Quinoa").header.click();
  await grain("Quinoa").row.getByRole("button", { name: "Edit" }).click();
  await grain("Quinoa").row.getByLabel("Main ingredient").selectOption("bulgur");
  await expect(grain("Quinoa").row.getByLabel("Name", { exact: true })).toHaveValue("Bulgur");
  await expect(grain("Quinoa").row.getByLabel("Makes (grams)")).toHaveValue("392");
  await checkPhoneLayout(page, "journey-11a-swap-grain");
  await grain("Quinoa").row.getByRole("button", { name: "Save template" }).click();
  await grain("Bulgur").row.getByRole("button", { name: "Plan this batch" }).click();
  const batches = page.getByRole("list", { name: "Planned batches" });
  await expect(batches).toContainText(/Still to buy: bulgur/);
  await checkPhoneLayout(page, "journey-11b-planned");

  // Buy it from the week's list, then make it.
  await home(page);
  await page.getByRole("button", { name: /^Shopping list \(\d+\)$/ }).click();
  await page.getByRole("checkbox", { name: /bulgur/ }).click();
  await expect(page.getByRole("checkbox", { name: /bulgur/ })).toBeChecked();
  const dryGrams = async () => (await pantry(page)).find((item) => item.name === "bulgur");
  expect(await dryGrams()).toBeTruthy();
  await nav(page, "Prep").click();
  await batches.getByRole("button", { name: "Made it" }).click();
  await expect(batches.getByRole("list", { name: "From the pantry" })).toContainText("bulgur");
  await checkPhoneLayout(page, "journey-11c-made-it");
  await batches.getByRole("button", { name: "Add to pantry" }).click();
  await expect(page.getByRole("list", { name: "Made batches" })).toContainText("Bulgur");
  expect(await dryGrams()).toBeUndefined();

  await nav(page, "Pantry").click();
  const result = page.getByRole("listitem").filter({ hasText: "cooked bulgur" });
  await expect(result).toContainText("Made from bulgur");
  await expect(result).toContainText("Use by");
  await checkPhoneLayout(page, "journey-11d-pantry");

  expect(problems).toEqual([]);
});
