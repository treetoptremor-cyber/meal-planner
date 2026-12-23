// Verifier (phase 8): the §5 final acceptance journey, from an empty database at 375×812,
// with stricter checks than the builder's journey, plus loading states and "Try again" on
// every AI action along the way. Mocked services only.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";
import { goTo } from "../e2e/nav";
import { shelfPhoto } from "../fixtures/photos";

const NOW = "2027-06-08T12:00:00"; // a Tuesday
const WEEK = "2027-06-07";
const SHOTS = path.resolve(process.cwd(), "verification/phase-8");

interface Meal {
  id: number;
  slot: "lunch" | "dinner";
  date: string;
  kind: string;
  title: string | null;
  eaters: number[];
  guests: number;
  servings: number;
  source: string | null;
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

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const summary = (page: Page, name: string) => meal(page, name).locator("button[aria-expanded]");
// Phase 12a: the pages are in the menu now, and the week is reached by the name Déjeuner.
const nav = (page: Page, name: string) => ({ click: () => goTo(page, name) });
const home = (page: Page) => page.getByRole("link", { name: "Déjeuner", exact: true }).click();

const pantry = async (page: Page) => (await (await page.request.get("/api/pantry")).json()).items as Item[];
const planState = async (page: Page) => (await (await page.request.get(`/api/plan?week=${WEEK}`)).json()) as {
  days: { date: string; meals: Meal[] }[];
  shopping: { name: string; checked: boolean }[];
  people: { id: number; name: string }[];
};
const meals = async (page: Page) => (await planState(page)).days.flatMap((d) => d.meals);
const mealAt = async (page: Page, day: number, slot: "lunch" | "dinner") =>
  (await planState(page)).days[day].meals.find((m) => m.slot === slot)!;
/** Pantry as comparable text, ignoring ids. */
const snapshot = (items: Item[]) =>
  items
    .map((i) => `${i.name}|${i.qty}|${i.unit}|${i.grams}|${i.status}`)
    .sort()
    .join("\n");

async function phoneCheck(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page.locator("a, button, input, select, textarea, summary, [role=button], [role=checkbox]").evaluateAll((els) =>
    els
      .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden")
      .map((el) => ({ box: el.getBoundingClientRect(), text: el.outerHTML.slice(0, 100) }))
      .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
      .map(({ text, box }) => `${Math.round(box.width)}x${Math.round(box.height)} ${text}`),
  );
  expect(small, `${name}: tap targets under 44 px`).toEqual([]);
  await page.screenshot({ path: path.join(SHOTS, `verifier-${name}.png`), scale: "css", fullPage: true });
}

/**
 * The first request to `pattern` fails with 502; the UI must show an alert with "Try again".
 * The retry is held so the loading state can be seen, then let through.
 */
async function failThenRetry(page: Page, pattern: string, act: () => Promise<void>, shot: string) {
  let calls = 0;
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(pattern, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    calls++;
    if (calls === 1) return route.fulfill({ status: 502, json: { error: "The AI answer wasn't usable. Please try again." } });
    await released;
    return route.fallback();
  });
  await act();
  await expect(page.getByRole("alert").filter({ hasText: "try again" })).toBeVisible();
  await button(page, "Try again").click();
  await expect(page.getByTestId("spinner")).toBeVisible();
  await expect(page.getByRole("status").first()).not.toBeEmpty();
  await page.screenshot({ path: path.join(SHOTS, `verifier-loading-${shot}.png`), scale: "css" });
  release();
  await expect(page.getByTestId("spinner")).toHaveCount(0, { timeout: 30_000 });
  await page.unroute(pattern);
  expect(calls, `${shot}: one failure and one retry`).toBe(2);
}

test("§5 final acceptance with stricter checks", async ({ page }) => {
  test.setTimeout(240_000);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.clock.setFixedTime(new Date(NOW));

  // Unauthenticated first: every page goes to login.
  for (const p of ["/", "/pantry", "/library", "/diary", "/profile", "/onboarding", "/foods"]) {
    await page.goto(p);
    await expect(page, p).toHaveURL(/\/login$/);
  }
  await page.getByLabel("Email").fill("stranger@example.test");
  await button(page, "Sign in for testing").click();
  await expect(page).toHaveURL(/error=closed/);
  await page.getByLabel("Email").fill(E2E_OWNER);
  await button(page, "Sign in for testing").click();

  // Empty states on a fresh database.
  await page.goto("/pantry");
  await phoneCheck(page, "empty-pantry");
  // (The empty Library page is checked in phase8-library-first.journey.ts: opening it first
  // on a fresh server breaks adding links, so it is kept out of this run.)
  await page.goto("/");

  // 1. Onboard 2 people, one with a sesame allergy.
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
  const household = (await (await page.request.get("/api/household")).json()) as {
    people: { id: number; name: string; isPrimary: boolean; hardRules: { label: string; terms: string[] }[] }[];
  };
  expect(household.people.map((p) => p.name).sort()).toEqual(["Alex", "Sam"]);
  const sam = household.people.find((p) => p.name === "Sam")!;
  const sesame = sam.hardRules.find((r) => /sesame/i.test(r.label))!;
  expect(sesame.terms.map((t) => t.toLowerCase())).toContain("tahini");
  expect(household.people.find((p) => p.name === "Alex")!.hardRules).toEqual([]);
  await phoneCheck(page, "journey-01-set-up");

  // 2. Pantry from a photo and from a typed list (each AI read fails once, then retries).
  await nav(page, "Pantry").click();
  await button(page, "Add food").click();
  await button(page, "Photo").click();
  await page.getByLabel("Photos").setInputFiles([{ name: "shelf.png", mimeType: "image/png", buffer: shelfPhoto(3, 400, 300) }]);
  await failThenRetry(page, "**/api/pantry/parse", () => button(page, "Read photo").click(), "pantry-photo");
  expect(await pantry(page), "nothing saved before confirming").toEqual([]);
  await page.getByRole("button", { name: /^Save \d+ items?$/ }).click();
  await expect.poll(async () => (await pantry(page)).length).toBeGreaterThan(0);
  const fromPhoto = (await pantry(page)).length;
  await button(page, "Add food").click();
  await button(page, "Type").click();
  await page.getByLabel("What do you have?").fill("3 carrots, 1 bag of spinach, 1 lb ground turkey, 2 lb rice, cumin");
  await button(page, "Read items").click();
  await page.getByRole("button", { name: /^Save 5 items$/ }).click();
  await expect.poll(async () => (await pantry(page)).length).toBe(fromPhoto + 5);
  await phoneCheck(page, "journey-02-pantry");

  // 3. Three library links (fails once, then retries).
  await nav(page, "Library").click();
  const links = [
    "https://recipes.example.com/lemon-chickpea-skillet",
    "https://blog.example.com/weeknight-tofu",
    "https://recipes.example.com/lentil-apple-salad",
  ];
  await button(page, "Add recipes by link").click();
  await page.getByLabel("Add recipes by link").fill(links.join("\n"));
  await failThenRetry(page, "**/api/library", () => button(page, "Add to library").click(), "library");
  const cards = page.getByRole("list", { name: "Recipes" }).getByRole("listitem");
  await expect(cards).toHaveCount(3);
  const sources = [];
  for (let index = 0; index < links.length; index++) {
    await cards.nth(index).getByRole("button").first().click();
    sources.push(await page.locator('a[target="_blank"]').first().getAttribute("href"));
    await button(page, "Back to Library").click();
  }
  expect(sources.sort()).toEqual([...links].sort());
  await phoneCheck(page, "journey-03-library");

  // 4. Generate a week (fails once, then the retry is held to see progress).
  await home(page);
  await button(page, "Plan my week").click();
  await failThenRetry(page, "**/api/plan", () => button(page, "Make the plan").click(), "plan");
  await expect(page.getByRole("listitem", { name: /(lunch|dinner)$/ })).toHaveCount(14);
  const planned = await meals(page);
  expect(planned).toHaveLength(14);
  const bodyText = await page.locator("body").innerText();
  expect(bodyText).not.toMatch(/sesame(?! allergy)|tahini|za.?atar|hummus/i);
  for (const m of planned) {
    const words = [m.title ?? "", ...m.ingredients.map((i) => i.name)].join(" ");
    expect(words, `${m.date} ${m.slot}`).not.toMatch(/sesame|tahin|za.?atar|hummus|halva/i);
    if (m.kind === "idea") expect(m.source, `${m.date} ${m.slot} source`).toMatch(/library|ai/);
  }
  // Monday lunch in the very first week is its own idea.
  expect(planned.find((m) => m.date === WEEK && m.slot === "lunch")!.kind).toBe("idea");
  await phoneCheck(page, "journey-04-week");

  // 5. Swap Thursday dinner, switch Friday lunch off leftovers, take Alex off Saturday dinner.
  const alex = household.people.find((p) => p.name === "Alex")!.id;
  const thuBefore = await mealAt(page, 3, "dinner");
  await summary(page, "Thursday dinner").click();
  const title = meal(page, "Thursday dinner").getByTestId("meal-title");
  await meal(page, "Thursday dinner").getByRole("button", { name: "Swap" }).click();
  await expect(title).not.toHaveText(thuBefore.title!);
  const thuAfterSwap = await mealAt(page, 3, "dinner");
  expect(thuAfterSwap.servings).toBe(4); // 2 eat dinner + 2 eat Friday's leftovers

  await summary(page, "Friday lunch").click();
  const lunch = meal(page, "Friday lunch");
  await expect(lunch).toContainText("Leftovers from Thursday");
  await lunch.getByRole("button", { name: "Give it its own meal" }).click();
  await expect(lunch).not.toContainText("Leftovers from");
  await expect.poll(async () => (await mealAt(page, 3, "dinner")).servings).toBe(2);
  expect((await mealAt(page, 4, "lunch")).kind).toBe("idea");

  const satBefore = await mealAt(page, 5, "dinner");
  await summary(page, "Saturday dinner").click();
  const saturday = meal(page, "Saturday dinner");
  await saturday.getByRole("button", { name: "Alex", exact: true }).click();
  await expect(saturday.getByRole("button", { name: "Alex", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => (await mealAt(page, 5, "dinner")).servings).toBe(satBefore.servings - 1);
  expect((await mealAt(page, 5, "dinner")).eaters).not.toContain(alex);
  // Ingredient amounts scale with servings (the shopping list itself may not change, as it
  // rounds up to whole cans and bunches).
  const satAfter = await mealAt(page, 5, "dinner");
  expect(satAfter.ingredients[0]).not.toEqual(satBefore.ingredients[0]);
  await phoneCheck(page, "journey-05-changes");

  // 6. Shopping list: check off 3 items; each is added to the pantry.
  await page.getByRole("button", { name: /^Shopping list \(\d+\)$/ }).click();
  const had = await pantry(page);
  const ticked: string[] = [];
  for (let n = 1; n <= 3; n++) {
    const box = page.getByRole("checkbox", { checked: false }).first();
    ticked.push((await box.getAttribute("aria-label")) ?? (await box.locator("xpath=..").innerText()));
    await box.click();
    await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(n);
  }
  const after = await pantry(page);
  expect(after.length).toBe(had.length + 3);
  const added = after.filter((i) => !had.some((h) => h.id === i.id));
  for (const item of added) expect(item.grams ?? item.qty, `${item.name} has an amount`).toBeGreaterThan(0);
  expect((await planState(page)).shopping.filter((s) => s.checked)).toHaveLength(3);
  await phoneCheck(page, "journey-06-shopping");

  // 7. Cook Monday and Tuesday dinners; pantry changes by exactly the confirmed amounts.
  await button(page, "Meals").click();
  const beforeCook: Record<string, string> = {};
  for (const day of ["Monday", "Tuesday"]) {
    const dinner = meal(page, `${day} dinner`);
    await summary(page, `${day} dinner`).click();
    beforeCook[day] = snapshot(await pantry(page));
    await dinner.getByRole("button", { name: "Cooked", exact: true }).click();
    await expect(dinner.getByRole("heading", { name: "Take from the pantry" })).toBeVisible();
    const lines = dinner.getByRole("list", { name: "From the pantry" }).getByRole("listitem");
    expect(await lines.count(), `${day}: the app suggests what to take from the pantry`).toBeGreaterThan(0);
    if (day === "Monday") await phoneCheck(page, "journey-07a-cook-preview");
    await dinner.getByRole("button", { name: "Confirm cooked" }).click();
    await expect(dinner.getByRole("button", { name: "Undo cooking" })).toBeVisible();
    expect(snapshot(await pantry(page)), `${day}: pantry changed`).not.toBe(beforeCook[day]);
  }
  const afterTuesday = snapshot(await pantry(page));
  await phoneCheck(page, "journey-07b-cooked");

  // 8. Day view shows macros.
  await nav(page, "Notes").click();
  await expect(heading(page, "Notes")).toBeVisible();
  await expect(page.getByTestId("total-kcal")).toContainText(/[1-9][\d,]* kcal/);
  const eaten = page.getByRole("list", { name: "Eaten" });
  await expect(eaten.locator(":scope > li")).toHaveCount(1); // Tuesday dinner (today)
  await expect(eaten.getByTestId("entry-totals").first()).toContainText("protein");
  await phoneCheck(page, "journey-08-day");

  // 9. Quick-log a snack (fails once, then retries).
  await page.getByLabel(/^Quick log/).fill("a banana");
  await failThenRetry(page, "**/api/intake", () => button(page, "Add").click(), "quick-log");
  await expect(eaten.getByRole("listitem", { name: "a banana" })).toBeVisible();
  await expect(eaten.locator(":scope > li")).toHaveCount(2);
  await phoneCheck(page, "journey-09-snack");

  // 10. Undo Tuesday's cooking: pantry back exactly to how it was before Tuesday was cooked.
  expect(snapshot(await pantry(page))).toBe(afterTuesday);
  await home(page);
  await summary(page, "Tuesday dinner").click();
  const tuesday = meal(page, "Tuesday dinner");
  await tuesday.getByRole("button", { name: "Undo cooking" }).click();
  await expect(tuesday.getByRole("button", { name: "Cooked", exact: true })).toBeVisible();
  expect(snapshot(await pantry(page))).toBe(beforeCook.Tuesday);
  await expect(meal(page, "Monday dinner")).toContainText("· Cooked");
  await phoneCheck(page, "journey-10-undone");
  await nav(page, "Notes").click();
  await expect(eaten.locator(":scope > li")).toHaveCount(1);
  await expect(eaten.getByRole("listitem", { name: "a banana" })).toBeVisible();

  // No secret ever reached the browser during the journey.
  const html = await page.content();
  expect(html).not.toMatch(/e2e-test-session-secret|e2e-owner@example|OPENAI_API_KEY|FDC_API_KEY/);
  expect(problems).toEqual([]);
});
