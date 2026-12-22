// The Phase 12 production review's findings, one test or more for each item of
// verification/phase-12-review/REPORT.md. Cleans up after itself.
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { PlanState } from "@/lib/plan/types";
import { E2E_PASSWORD } from "./env";

const week = "2034-05-01";

const button = (page: Page | Locator, name: string) => page.getByRole("button", { name, exact: true });

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await button(page, "Log in").click();
  await expect(page).not.toHaveURL(/\/login/);
}

type Household = { people: { id: number; name: string }[]; settings: Record<string, unknown> };
const household = async (page: Page): Promise<Household> => (await page.request.get("/api/household")).json();

/** A set-up household with one person of this test's own, in the given units. Returns how to undo it. */
async function setUp(page: Page, units: "us" | "metric" = "us") {
  const before = await household(page);
  // The household needs at least one person, so an earlier test may not have been able to take Rae away.
  if (!before.people.some((person) => person.name === "Reviewer Rae")) {
    expect((await page.request.post("/api/people", { data: { name: "Reviewer Rae" } })).ok()).toBe(true);
  }
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  expect((await page.request.put("/api/settings", { data: { units } })).ok()).toBe(true);
  return async () => {
    await page.request.put("/api/settings", { data: { units: before.settings.units } });
    for (const person of (await household(page)).people) {
      if (!before.people.some((other) => other.id === person.id)) await page.request.delete(`/api/people/${person.id}`);
    }
  };
}

const ids = async (page: Page, url: "/api/pantry" | "/api/library", key: "items" | "cards") =>
  ((await (await page.request.get(url)).json())[key] as { id: number }[]).map((entry) => entry.id);

/** Takes away whatever this test added to the pantry or the library. */
async function removeAfter(page: Page, url: "/api/pantry" | "/api/library", key: "items" | "cards") {
  const before = await ids(page, url, key);
  return async () => {
    for (const id of await ids(page, url, key)) {
      if (!before.includes(id)) await page.request.delete(`${url}/${id}`);
    }
  };
}

const item = (name: string, qty: number, unit: string, grams: number, category = "produce") =>
  ({ name, category, kind: "tracked", qty, unit, grams, status: "in", useBy: null });
const addItems = async (page: Page, items: ReturnType<typeof item>[]) =>
  expect((await page.request.post("/api/pantry", { data: { source: "manual", items } })).ok()).toBe(true);

/** No sideways scrolling; with REVIEW_SHOTS set to a folder, a picture for the notes. */
async function look(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
  const folder = process.env.REVIEW_SHOTS;
  if (folder) await page.screenshot({ path: `${folder}/${name}.png`, scale: "css", animations: "disabled" });
}

/** The field is marked, and the message tied to it says why. */
async function refused(field: Locator, message: RegExp) {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(message);
}

test("item 2: a login answer that isn't a redirect to a page stays on the form and says it is unavailable", async ({ page }) => {
  for (const answer of [
    { status: 500, body: "boom" },
    { status: 413, json: { error: "That's too much to send" } },
    { status: 400, json: { error: "Expected a form submission" } },
  ]) {
    await page.goto("/login");
    await page.route("**/api/auth/login", (route) => route.fulfill(answer));
    await page.getByLabel("Password").fill("anything");
    await button(page, "Log in").click();
    await expect(page.locator(".notice[role=alert]"), String(answer.status)).toContainText("can't check your password right now");
    await expect(page.getByLabel("Password")).toBeFocused();
    await expect(page).toHaveURL(/\/login$/);
    await expect(button(page, "Log in")).toBeEnabled();
    await page.unroute("**/api/auth/login");
  }
});

test("item 3: the dry-weight steps and Edit purchase are written in ounces in US units", async ({ page }) => {
  await logIn(page);
  const leave = await setUp(page, "us");
  try {
    const base = { id: 991, name: "pearled farro", qty: 40, unit: "g", grams: 40, section: "grains_pasta", checked: false };
    let sent: { purchasedGrams?: number } | null = null;
    let short = 40;
    await page.route("**/api/plan?week=*", async (route) => {
      const response = await route.fetch();
      const plan = await response.json();
      const dryWeight = { cooked: 480, prepared: 0, ratio: 2.4, dry: 0, measuredYield: null, onHand: 240 - short, short };
      const shopping = [
        { ...base, qty: Math.ceil(short / 5) * 5, grams: Math.ceil(short / 5) * 5, dryWeight },
        { id: 992, name: "cooked grain", qty: 1.5, unit: "cup", grams: null, section: "grains_pasta", checked: false, uncertain: true },
      ];
      await route.fulfill({ response, json: { ...plan, planned: true, units: "us", shopping } });
    });
    await page.route("**/api/plan/shopping/992", async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ status: 503, json: { error: "Stop here" } });
    });
    await page.goto("/shopping");
    await button(page, "Dry weight for pearled farro").click();
    await expect(page.getByText("1.06 lb cooked ÷ 2.4 = 7.1 oz dry.")).toBeVisible();
    await expect(page.getByText(/You have 7\.1 oz dry in the pantry, so you need 1\.4 oz more\./)).toBeVisible();
    await expect(page.getByText(/\d g (cooked|dry|more)/)).toHaveCount(0);

    // A shortfall that rounding changes says so in ounces too.
    short = 66;
    await page.reload();
    await button(page, "Dry weight for pearled farro").click();
    await expect(page.getByText(/so you need 2\.3 oz more\. Rounded up to 2\.5 oz\./)).toBeVisible();

    await look(page, "dry-weight-ounces");
    await button(page, "Edit").click();
    const weight = page.getByLabel("Weight in ounces");
    await weight.fill("1,000");
    await button(page, "Add to pantry").click();
    await refused(weight, /Write 1000 without the comma/);
    await weight.fill("10");
    await button(page, "Add to pantry").click();
    await expect.poll(() => sent?.purchasedGrams).toBeCloseTo(283.5, 1);
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await leave();
  }
});

test("item 6: an empty POST to swap is Choose for me", async ({ page }) => {
  await logIn(page);
  const leave = await setUp(page);
  const clearCards = await removeAfter(page, "/api/library", "cards");
  try {
    const planned = await page.request.post("/api/plan", { data: { week: "2034-05-08" } });
    expect(planned.ok()).toBe(true);
    const dinner = ((await planned.json()) as PlanState).days[1].meals.find((meal) => meal.slot === "dinner")!;
    // Two dinners saved after planning, so there is something to choose.
    for (const [title, ingredients] of [["Review rice bowl", ["200 g rice", "100 g carrots"]], ["Review potato pan", ["300 g potatoes", "100 g leeks"]]] as const) {
      const d = { title, url: `https://recipes.example.test/${title.replace(/ /g, "-")}`, keywords: "Dinner, Main", total_time: "15 minutes", yield: "2", ingredients };
      expect((await page.request.post("/api/save", { data: { confirmed: true, d } })).ok()).toBe(true);
    }
    const url = `/api/plan/meals/${dinner.id}/swap`;
    const offered = async () => ((await (await page.request.get(url)).json()) as { eligible: { title: string }[] }).eligible;
    expect((await offered()).length).toBeGreaterThan(1);
    // Playwright sends a string as JSON, so bytes are used to send exactly nothing.
    const json = { "content-type": "application/json" };
    for (const options of [{}, { data: Buffer.alloc(0), headers: json }]) {
      const [first] = await offered();
      const response = await page.request.post(url, options);
      expect(response.status(), await response.text()).toBe(200);
      const after = (await response.json()) as PlanState;
      expect(after.days[1].meals.find((meal) => meal.id === dinner.id)?.title).toBe(first.title);
    }
    // A body that is there is still checked.
    expect((await page.request.post(url, { data: Buffer.from("nonsense"), headers: json })).status()).toBe(400);
    expect((await page.request.post(url, { data: {} })).status()).toBe(400);
  } finally {
    await clearCards();
    await leave();
  }
});

test("items 8 and 10: setup and kitchen settings mark every invalid field, with whole-number examples", async ({ page }) => {
  await logIn(page);
  const leave = await setUp(page);
  const second = await page.request.post("/api/people", { data: { name: "Reviewer Bo" } });
  expect(second.ok()).toBe(true);
  try {
    // Setup step 1: two blank names.
    await page.goto("/onboarding?step=1");
    const rae = page.getByLabel("Name of Reviewer Rae");
    const bo = page.getByLabel("Name of Reviewer Bo");
    await rae.fill("  ");
    await bo.fill("");
    await button(page, "Next").click();
    await refused(rae, /Enter a name/);
    await refused(bo, /Enter a name/);
    await expect(rae).toBeFocused();

    // Setup step 4: two targets, and a second person's too.
    await page.goto("/onboarding?step=4");
    const calories = page.getByLabel("Calories (kcal)");
    const protein = page.getByLabel("Protein (g)");
    const people = page.getByRole("group", { name: "Choose a person" });
    await people.getByRole("button", { name: "Reviewer Bo" }).click();
    await protein.fill("-1");
    await people.getByRole("button", { name: "Reviewer Rae" }).click();
    await calories.fill("1,000");
    await protein.fill("lots");
    await button(page, "Next").click();
    await refused(calories, /Write 1000 without the comma/);
    await refused(protein, /as a number/);
    await expect(calories).toBeFocused();
    await look(page, "setup-targets-invalid");
    // Correcting one leaves the other marked.
    await calories.fill("1000");
    await expect(calories).not.toHaveAttribute("aria-invalid", "true");
    await refused(protein, /as a number/);
    await people.getByRole("button", { name: "Reviewer Bo" }).click();
    await refused(protein, /can't be negative/);

    // Setup step 5, then the same fields under Profile.
    for (const path of ["/onboarding?step=5", "/profile"]) {
      await page.goto(path);
      if (path === "/profile") await page.getByRole("button", { name: /^Kitchen and units/ }).click();
      const weekday = page.getByLabel("Weekday cooking limit (minutes)");
      const weekend = page.getByLabel("Weekend cooking limit (minutes)");
      await weekday.fill("1,2.5");
      await weekend.fill("-3");
      await button(page, path === "/profile" ? "Save kitchen settings" : "Finish setup").click();
      await refused(weekday, /whole number/);
      await expect(weekday).not.toHaveAccessibleDescription(/\d[.,]\d/);
      await refused(weekend, /can't be negative/);
      await expect(weekday).toBeFocused();
      await look(page, path === "/profile" ? "profile-kitchen-invalid" : "setup-kitchen-invalid");
    }
  } finally {
    await leave();
  }
});

test("item 8: pantry item fields, the review list and the card editor mark every invalid field", async ({ page }) => {
  await logIn(page);
  const leave = await setUp(page);
  const clearPantry = await removeAfter(page, "/api/pantry", "items");
  const clearCards = await removeAfter(page, "/api/library", "cards");
  try {
    await addItems(page, [item("review parsnips", 2, "item", 200)]);
    await page.goto("/pantry");
    await page.getByRole("button", { name: /review parsnips/ }).click();
    const name = page.getByLabel("Name", { exact: true });
    const amount = page.getByLabel("Amount", { exact: true });
    const grams = page.getByLabel(/^Weight in grams/);
    await name.fill("");
    await amount.fill("-1");
    await grams.fill("1,000");
    await button(page, "Save changes").click();
    await refused(name, /Enter a name/);
    await refused(amount, /can't be negative/);
    await refused(grams, /Write 1000 without the comma/);
    await expect(name).toBeFocused();

    // What was read from a typed list: every item's fields at once.
    await page.goto("/pantry");
    await button(page, "Add food").click();
    const sheet = page.getByRole("dialog", { name: "Add food" });
    await button(sheet, "Type").click();
    await sheet.getByLabel("What do you have?").fill("3 carrots, 2 onions");
    await button(sheet, "Read items").click();
    const rows = sheet.getByRole("list", { name: "Items to save" }).getByRole("listitem");
    await expect(rows).toHaveCount(2);
    for (let index = 0; index < 2; index++) {
      await rows.nth(index).getByRole("button", { name: /^Edit/ }).click();
      await rows.nth(index).getByLabel("Amount", { exact: true }).fill("-1");
      await rows.nth(index).getByRole("button", { name: /^Close/ }).click();
    }
    await button(sheet, "Save 2 items").click();
    for (let index = 0; index < 2; index++) await refused(rows.nth(index).getByLabel("Amount", { exact: true }), /negative/);
    await expect(rows.nth(0).getByLabel("Amount", { exact: true })).toBeFocused();

    // The card editor: the card's own fields, and its ingredients.
    const d = { title: "Review editor soup", url: "https://recipes.example.test/review-editor-soup", keywords: "Dinner, Main", total_time: "15 minutes", yield: "2", ingredients: ["200 g rice", "100 g carrots"] };
    expect((await page.request.post("/api/save", { data: { confirmed: true, d } })).ok()).toBe(true);
    const { cards } = (await (await page.request.get("/api/library")).json()) as { cards: { id: number; title: string }[] };
    await page.goto(`/library?edit=${cards.find((card) => card.title === d.title)!.id}`);
    const title = page.getByLabel("Title");
    const servings = page.getByLabel("Makes (servings)");
    const minutes = page.getByLabel("Total minutes");
    await button(page, "Ingredients for one serving").click();
    await page.getByLabel("Ingredient 1 amount").fill("-1");
    await page.getByLabel("Ingredient 2 name").fill("");
    await button(page, "Back to card").click();
    await title.fill("");
    await servings.fill("some");
    await minutes.fill("1,000");
    await button(page, "Save card").click();
    await refused(title, /./);
    await refused(servings, /whole number/);
    await refused(minutes, /Write 1000 without the comma/);
    await expect(title).toBeFocused();
    await expect(page.getByText("Check the ingredients.")).toBeVisible();
    await look(page, "card-editor-invalid");
    await button(page, "Ingredients for one serving").click();
    await refused(page.getByLabel("Ingredient 1 amount"), /amount/i);
    await refused(page.getByLabel("Ingredient 2 name"), /needs a name/);
    // Taking the rows out takes their messages with them.
    await button(page, "Remove ingredient 2").click();
    await button(page, "Remove ingredient 1").click();
    await button(page, "Back to card").click();
    await expect(page.getByText("Check the ingredients.")).toHaveCount(0);
    await refused(servings, /whole number/);
  } finally {
    await clearCards();
    await clearPantry();
    await leave();
  }
});

const noRandomUUID = () => delete (Crypto.prototype as { randomUUID?: unknown }).randomUUID;
const made = (page: Page) => page.getByRole("list", { name: "Made batches", exact: true });
const plannedBatches = (page: Page) => page.getByRole("list", { name: "Planned batches", exact: true });
// Foods no other test looks up, so this leaves their nutrition records alone.
const pickles = /^Pickled cucumbers/;

/** Plans the pickled cucumbers with their ingredients in the pantry and opens "Made it". */
async function openMadeIt(page: Page) {
  await addItems(page, [item("cucumbers", 500, "g", 500), item("sugar", 100, "g", 100, "other")]);
  await page.goto("/prep");
  await page.getByRole("list", { name: "Quick pickles", exact: true }).getByRole("button", { name: pickles }).click();
  await button(page, "Plan this batch").click();
  await plannedBatches(page).getByRole("button", { name: pickles }).first().click();
  await button(page, "Made it").click();
  return page.getByRole("dialog");
}

async function removePickles(page: Page) {
  await made(page).getByRole("button", { name: pickles }).click();
  await button(page, "Undo making Pickled cucumbers").click();
  await plannedBatches(page).getByRole("button", { name: pickles }).first().click();
  await button(page, "Remove batch").click();
  await button(page, "Remove batch").click();
  await expect(page.getByText("Pickled cucumbers removed.")).toBeVisible();
}

test("item 11: a batch can be made where crypto.randomUUID is missing", async ({ page }) => {
  // Plain http at a network address has no crypto.randomUUID.
  await page.addInitScript(noRandomUUID);
  await logIn(page);
  expect(await page.evaluate(() => typeof crypto.randomUUID)).toBe("undefined");
  const leave = await setUp(page, "metric");
  const clearPantry = await removeAfter(page, "/api/pantry", "items");
  try {
    const sheet = await openMadeIt(page);
    await button(sheet, "Add to pantry").click();
    await expect(made(page)).toContainText("Pickled cucumbers");
    await removePickles(page);
  } finally {
    await clearPantry();
    await leave();
  }
});

test("item 8: Made it marks every invalid field at once", async ({ page }) => {
  await logIn(page);
  const leave = await setUp(page, "metric");
  const clearPantry = await removeAfter(page, "/api/pantry", "items");
  try {
    const sheet = await openMadeIt(page);
    const cucumbers = sheet.getByLabel("Amount of cucumbers to take");
    const sugar = sheet.getByLabel("Amount of sugar to take");
    const yielded = sheet.getByLabel(/^How much did it make\?/);
    const usesAll = sheet.getByText("That uses all of it.");
    await cucumbers.fill("1000");
    await expect(usesAll).toHaveCount(1);
    // "1,000" isn't read as 1 for the hint either; saving refuses it below.
    await sugar.fill("101");
    await expect(usesAll).toHaveCount(2);
    await sugar.fill("101,000");
    await cucumbers.fill("1,000");
    await expect(usesAll).toHaveCount(0);
    await sugar.fill("-1");
    await yielded.fill("lots");
    await button(sheet, "Add to pantry").click();
    await refused(cucumbers, /Write 1000 without the comma/);
    await refused(sugar, /can't be negative/);
    await refused(yielded, /as a number/);
    await expect(sheet.locator('[aria-invalid="true"]').first()).toBeFocused();
    // The unit list stays beside the box, and the message goes below them both.
    const unitList = sheet.getByLabel("Yield unit");
    const message = sheet.getByRole("alert").filter({ hasText: /how much it made/ });
    const [box, list, said] = await Promise.all([yielded, unitList, message].map(async (part) => (await part.boundingBox())!));
    expect(list.y).toBeCloseTo(box.y, 0);
    expect(said.y).toBeGreaterThanOrEqual(Math.max(box.y + box.height, list.y + list.height));
    expect(said.width).toBeGreaterThan(box.width);
    await message.scrollIntoViewIfNeeded();
    await look(page, "made-it-invalid");
    await cucumbers.fill("400");
    await refused(sugar, /can't be negative/);
    await sugar.fill("10");
    await yielded.fill("600");
    await button(sheet, "Add to pantry").click();
    await expect(made(page)).toContainText("Pickled cucumbers");
    await removePickles(page);
  } finally {
    await clearPantry();
    await leave();
  }
});

test("items 9 and 8: the portion sheet starts in the household's unit and marks every invalid field", async ({ page }) => {
  test.setTimeout(60_000);
  await logIn(page);
  const leave = await setUp(page, "us");
  try {
    const planned = await page.request.post("/api/plan", { data: { week } });
    expect(planned.ok()).toBe(true);
    const plan = (await planned.json()) as PlanState;
    const lunch = plan.days[0].meals[1];
    const base = lunch.portion!.baseGrams!;
    const ounces = Number((base / 28.349523125).toFixed(1));
    await page.clock.setFixedTime(new Date(week + "T12:00:00"));
    const sheet = page.getByRole("dialog", { name: "Portion size" });
    const amount = sheet.getByLabel("Amount per person");
    const unit = sheet.getByLabel("Portion unit");
    const open = async () => {
      await page.goto("/today");
      const row = page.getByRole("listitem", { name: "Monday lunch" });
      await row.locator(".meal-head").click();
      await row.getByRole("button", { name: "Portion size" }).click();
    };
    await open();
    await expect(unit).toHaveValue("oz");
    await expect(sheet.getByText(`One serving is ${ounces} oz (${Number(base.toFixed(3))} g).`)).toBeVisible();

    await amount.fill("1,000");
    await button(sheet, "Save portion").click();
    await refused(amount, /Write 1000 without the comma/);

    await unit.selectOption("cup");
    await amount.fill("0");
    await sheet.locator("summary").click();
    await sheet.getByLabel("Grams per serving").fill("-5");
    await sheet.getByLabel("Cups per serving").fill("lots");
    await button(sheet, "Save portion").click();
    await refused(amount, /greater than zero/);
    await refused(sheet.getByLabel("Grams per serving"), /negative/);
    await refused(sheet.getByLabel("Cups per serving"), /as a number/);
    await expect(amount).toBeFocused();
    await look(page, "portion-invalid");

    // A meal with a portion keeps its unit, whatever the household's.
    const patch = `/api/plan/meals/${lunch.id}/portion`;
    expect((await page.request.patch(patch, { data: { action: "set", amount: 250, unit: "g" } })).ok()).toBe(true);
    await open();
    await expect(unit).toHaveValue("g");
    await expect(amount).toHaveValue("250");
    expect((await page.request.patch(patch, { data: { action: "remove" } })).ok()).toBe(true);

    await page.request.put("/api/settings", { data: { units: "metric" } });
    await open();
    await expect(unit).toHaveValue("g");
    await expect(sheet.getByText(`One serving is ${Number(base.toFixed(3))} g.`)).toBeVisible();
  } finally {
    await leave();
  }
});

test("item 12: two pages hide links to the page beside, and the Pantry page is labelled", async ({ page }) => {
  test.setTimeout(60_000);
  await logIn(page);
  const leave = await setUp(page);
  const clearPantry = await removeAfter(page, "/api/pantry", "items");
  const clearCards = await removeAfter(page, "/api/library", "cards");
  try {
    await addItems(page, [item("review turnips", 2, "item", 200)]);
    const links = "https://recipes.example.com/lentil-apple-salad-94";
    expect((await page.request.post("/api/library", { data: { links } })).ok()).toBe(true);
    // The arrows are headed Today and This Week only for a week that has a plan.
    expect((await page.request.post("/api/plan", { data: { week: "2034-05-15" } })).ok()).toBe(true);
    await page.clock.setFixedTime(new Date("2034-05-15T12:00:00"));
    await page.setViewportSize({ width: 780, height: 844 });
    const left = page.locator(".leaf").first();
    const right = page.locator(".leaf").nth(1);
    const link = (name: string | RegExp) => page.getByRole("link", { name, exact: typeof name === "string" });

    for (const path of ["/pantry", "/shopping"]) {
      await page.goto(path);
      await expect(right.getByRole("heading", { name: "Shopping List" })).toBeAttached();
      await expect(left.getByRole("button", { name: "Add food" })).toBeVisible();
      await expect(left.locator(".leaf-scroll .kicker").filter({ hasText: /^Pantry$/ })).toBeVisible();
      await expect(link("Shopping List")).toHaveCount(0);
      await expect(link(/^View pantry/)).toHaveCount(0);
      await expect(right.getByRole("link", { name: "This Week" })).toBeVisible();
    }
    await left.getByRole("button", { name: "Edit item" }).click();
    await expect(button(left, "Pantry")).toBeVisible();
    await expect(link("Shopping List")).toHaveCount(0);

    for (const path of ["/", "/today"]) {
      await page.goto(path);
      await expect(left.getByRole("button", { name: "Next day" })).toBeVisible();
      await expect(right.getByRole("button", { name: "Next week" })).toBeVisible();
      await expect(link("This Week")).toHaveCount(0);
      await expect(link("Today")).toHaveCount(0);
    }

    await page.goto("/library");
    await expect(right.getByTestId("record").getByRole("button", { name: "Delete" })).toBeVisible();
    await expect(button(page, "Back to Library")).toHaveCount(0);
    await button(left, "Add recipes by link").click();
    await expect(right.getByRole("button", { name: "Add to library" })).toBeVisible();
    await expect(button(page, "Back to Library")).toHaveCount(0);

    await page.goto("/prep");
    await page.getByRole("list", { name: "Grains", exact: true }).getByRole("button", { name: /^Barley/ }).click();
    await expect(right.getByRole("button", { name: "Plan this batch" })).toBeVisible();
    await expect(button(right, "Back")).toHaveCount(0);

    await page.goto("/profile");
    await expect(right.getByRole("button", { name: /^Tastes and targets/ })).toBeVisible();
    await expect(right.getByRole("button", { name: /^Close/ })).toHaveCount(0);
    await left.getByRole("button", { name: /^Kitchen and units/ }).click();
    await expect(right.getByRole("button", { name: "Save kitchen settings" })).toBeVisible();
    await expect(button(right, "Profile")).toHaveCount(0);

    if (process.env.REVIEW_SHOTS) {
      await page.goto("/pantry");
      await expect(page.locator(".leaf-scroll .kicker").filter({ hasText: /^Pantry$/ })).toBeVisible();
      await expect(right.getByText("Loading the plan...")).toHaveCount(0);
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: `${process.env.REVIEW_SHOTS}/two-pages-pantry.png`, scale: "css", animations: "disabled" });
    }

    // The phone keeps its links.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/pantry");
    await expect(link("Shopping List")).toBeVisible();
    await look(page, "phone-pantry");
    await expect(page.locator(".leaf-scroll .kicker").filter({ hasText: /^Pantry$/ })).toHaveCount(0);
    await page.goto("/shopping");
    await expect(link(/^View pantry/)).toBeVisible();
    await page.goto("/");
    await expect(link("Today")).toBeVisible();
    await page.goto("/library");
    await page.getByRole("list", { name: "Recipes" }).getByRole("button").first().click();
    await expect(button(page, "Back to Library")).toBeVisible();
  } finally {
    await clearCards();
    await clearPantry();
    await leave();
  }
});

test("item 8: the prep template editor marks every invalid field at once", async ({ page }) => {
  await logIn(page);
  const leave = await setUp(page, "metric");
  try {
    await page.goto("/prep");
    await page.getByRole("list", { name: "Grains", exact: true }).getByRole("button", { name: /^Barley/ }).click();
    await button(page, "Edit").click();
    const name = page.getByLabel("Name", { exact: true }).first();
    const minutes = page.getByLabel("Time (minutes)");
    const fridge = page.getByLabel("Days in fridge");
    await name.fill("");
    await minutes.fill("1,2.5");
    await fridge.fill("-3");
    await button(page, "Add an ingredient").click();
    const unnamed = page.getByRole("textbox", { name: /^Name of input/ }).last();
    const amount = page.getByRole("textbox", { name: /^Amount of input/ });
    await amount.fill("1,000");
    // From the yield view, a mistake among the ingredients brings them back.
    await button(page, "Yield and keeping time").click();
    await button(page, "Save template").click();
    await refused(name, /Give it a name/);
    await refused(unnamed, /needs a name/);
    await refused(amount, /Write 1000 without the comma/);
    await refused(minutes, /whole number/);
    await refused(fridge, /negative/);
    await expect(name).toBeFocused();
    await expect(minutes).toHaveValue("1,2.5");
    await look(page, "prep-editor-invalid");

    // Correcting one field leaves the others marked, and a removed row takes its messages with it.
    await minutes.fill("40");
    await expect(minutes).not.toHaveAttribute("aria-invalid", "true");
    await refused(fridge, /negative/);
    await refused(amount, /without the comma/);
    const rows = await page.getByRole("textbox", { name: /^Name of input/ }).count();
    await button(page, `Remove input ${rows}`).click();
    await expect(page.getByText(/needs a name|without the comma/)).toHaveCount(0);
    await refused(name, /Give it a name/);
    await refused(fridge, /negative/);
  } finally {
    await leave();
  }
});

test("item 8: the typed breakfasts review marks every invalid field at once", async ({ page }) => {
  await logIn(page);
  const leave = await setUp(page, "metric");
  try {
    await page.goto("/plan");
    await button(page, "My breakfasts").click();
    await button(page, "Type breakfasts in").click();
    await page.getByLabel("Type breakfasts in").fill("porridge with pear\ntoast with egg");
    await button(page, "Read my breakfasts").click();
    const name = (number: number) => page.getByLabel(`Breakfast ${number} name`);
    const amount = (number: number) => page.getByLabel(`Breakfast ${number} ingredient 1 amount`);
    const ingredient = page.getByLabel("Breakfast 2 ingredient 1 name");
    await expect(name(2)).toHaveValue(/toast/i);
    await name(1).fill("");
    await amount(1).fill("1,000");
    await ingredient.fill("");
    await amount(2).fill("-2");
    await button(page, "Save breakfasts").click();
    await refused(name(1), /Give every breakfast a name/);
    await refused(amount(1), /Write 1000 without the comma/);
    await refused(ingredient, /needs a name/);
    await refused(amount(2), /negative/);
    await expect(name(1)).toBeFocused();
    await expect(amount(1)).toHaveValue("1,000");
    await look(page, "breakfast-review-invalid");

    await amount(1).fill("2");
    await expect(amount(1)).not.toHaveAttribute("aria-invalid", "true");
    await refused(name(1), /name/);
    await refused(amount(2), /negative/);
    // Leaving a breakfast out takes its messages with it.
    await button(page, "Leave this one out").nth(1).click();
    await expect(page.getByText(/negative|needs a name/)).toHaveCount(0);
    await refused(name(1), /name/);
    await button(page, "Cancel").click();
  } finally {
    await leave();
  }
});
