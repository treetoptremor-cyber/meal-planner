import { openWeekMeals } from "../e2e/plan-navigation";
// Verifier (phase 10): breakfast screens at 375x812, My breakfasts persisting over HTTP (including
// PUT /api/settings sending myBreakfasts), typed-breakfast cancel, rule-breaking picks, and auth
// on the new routes. VERIFIER_SCREENSHOTS=verification/phase-10 saves screenshots.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

const WEEK = "2028-02-07";
const NEXT = "2028-02-14";

async function phoneLayout(page: Page, name: string) {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, summary, [role=button], [role=checkbox], [role=switch], [role=link]")
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden")
        .map((element) => ({ box: element.getBoundingClientRect(), html: element.outerHTML.slice(0, 120) }))
        .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
        .map(({ box, html }) => `${Math.round(box.width)}x${Math.round(box.height)} ${html}`),
    );
  expect(small, `${name}: tap targets under 44px`).toEqual([]);
  if (process.env.VERIFIER_SCREENSHOTS) {
    await page.screenshot({ path: path.join(process.env.VERIFIER_SCREENSHOTS, `verifier-${name}.png`), scale: "css", fullPage: true });
  }
}

type Meal = { id: number; slot: string; date: string; title: string | null; eaters: number[]; kind: string; ingredients: { name: string }[] };
type Plan = { days: { date: string; meals: Meal[] }[]; myBreakfasts: { id: number; title: string; breaks: string[] }[]; warnings: string[] };
const planOf = async (page: Page, week: string) => (await (await page.request.get(`/api/plan?week=${week}`)).json()) as Plan;
const mine = async (page: Page) => ((await (await page.request.get("/api/breakfasts")).json()).mine as { id: number; title: string; breaks: string[] }[]);
const cardIds = async (page: Page) => ((await (await page.request.get("/api/library")).json()).cards as { id: number; title: string }[]);
const words = (meal: Meal) => [meal.title ?? "", ...meal.ingredients.map((item) => item.name)].join(" ");

test.setTimeout(150_000);
test.use({ actionTimeout: 15_000 });

test("new breakfast routes refuse requests without a session", async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: `http://localhost:${process.env.E2E_PORT ?? 3100}` });
  for (const [method, url] of [
    ["GET", "/api/breakfasts"],
    ["PUT", "/api/breakfasts"],
    ["POST", "/api/breakfasts/parse"],
    ["POST", "/api/breakfasts/save"],
    ["PATCH", "/api/plan/meals/1"],
  ] as const) {
    const response = await request.fetch(url, { method, data: method === "GET" ? undefined : { text: "eggs" }, maxRedirects: 0 });
    expect(response.status(), `${method} ${url}`).toBe(401);
  }
  const home = await request.get("/", { maxRedirects: 0 });
  expect([302, 303, 307, 308]).toContain(home.status());
  await request.dispose();
});

test("breakfast screens at phone size; My breakfasts persists; cancel saves nothing; rule-breaking picks say why", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();

  const household = await (await page.request.get("/api/household")).json();
  const added = await page.request.post("/api/people", { data: { name: "P10 Sesame" } });
  expect(added.ok()).toBe(true);
  const person = ((await (await page.request.get("/api/household")).json()).people as { id: number; name: string }[]).find((p) => p.name === "P10 Sesame")!;
  expect((await page.request.post(`/api/people/${person.id}/rules`, { data: { text: "sesame", kind: "allergy" } })).ok()).toBe(true);
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  const mineBefore = (await mine(page)).map((entry) => entry.id);
  const cardsBefore = (await cardIds(page)).map((entry) => entry.id);
  const created: number[] = [];

  try {
    await page.goto("/");
    // Plan my week: the My breakfasts step.
    await page.getByRole("link", { name: "Plan my week" }).click();
    await page.getByRole("button", { name: "My breakfasts" }).click();
    await phoneLayout(page, "p10-add-breakfast-picker");

    await page.getByRole("button", { name: "Type breakfasts in" }).click();
    // Typed: review, then cancel -> nothing saved.
    await page.getByLabel("Type breakfasts in").fill("tahini toast\nbanana oats with raisins");
    await page.getByRole("button", { name: "Read my breakfasts" }).click();
    await expect(page.getByLabel("Breakfast 1 name")).toHaveValue("Tahini toast");
    await expect(page.getByLabel("Breakfast 2 name")).toHaveValue("Banana oats with raisins");
    await expect(page.getByText(/P10 Sesame/).first()).toBeVisible();
    await phoneLayout(page, "p10-typed-review-with-warning");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    expect((await cardIds(page)).map((entry) => entry.id).sort()).toEqual([...cardsBefore].sort());
    expect((await mine(page)).map((entry) => entry.id)).toEqual(mineBefore);

    // Typed again (cached), edited, saved.
    if (!await page.getByLabel("Type breakfasts in").count()) await page.getByRole("button", { name: "Type breakfasts in" }).click();
    await page.getByLabel("Type breakfasts in").fill("tahini toast\nbanana oats with raisins");
    await page.getByRole("button", { name: "Read my breakfasts" }).click();
    await page.getByLabel("Breakfast 2 name").fill("P10 Banana oats");
    await page.getByRole("button", { name: "Save breakfasts" }).click();
    const list = page.getByRole("list", { name: "My breakfasts" });
    await expect(list).toContainText("P10 Banana oats");
    await expect(list).toContainText("Tahini toast");
    const now = await mine(page);
    const tahini = now.find((entry) => entry.title === "Tahini toast")!;
    const banana = now.find((entry) => entry.title === "P10 Banana oats")!;
    created.push(tahini.id, banana.id);
    expect(tahini.breaks.join(" ")).toMatch(/P10 Sesame/);
    await expect(list.getByRole("listitem").filter({ hasText: "Tahini toast" })).toContainText(/P10 Sesame/);
    await phoneLayout(page, "p10-my-breakfasts-with-warning");

    // Search the library: add a card that is not tagged breakfast.
    const other = (await cardIds(page)).find((entry) => !created.includes(entry.id) && !mineBefore.includes(entry.id));
    if (other) {
      await page.getByRole("button", { name: "Search your library" }).click();
      await page.getByLabel("Search your library").fill(other.title.slice(0, 12));
      await page.getByRole("button", { name: `Add ${other.title}` }).first().click();
      await expect(list).toContainText(other.title);
    }
    const mineIds = (await mine(page)).map((entry) => entry.id);

    // PUT /api/settings with myBreakfasts (sent back whole, emptied, bogus) never changes it.
    for (const myBreakfasts of [undefined, [], [999999], mineIds.slice().reverse()]) {
      const body = { ...household.settings, ...(myBreakfasts === undefined ? {} : { myBreakfasts }) };
      if (myBreakfasts === undefined) delete (body as { myBreakfasts?: unknown }).myBreakfasts;
      const response = await page.request.put("/api/settings", { data: body });
      expect(response.status(), JSON.stringify(myBreakfasts)).toBe(200);
      expect((await mine(page)).map((entry) => entry.id)).toEqual(mineIds);
    }

    // Two weeks: My breakfasts is the same in both, and tahini toast never on a P10 Sesame morning.
    for (const week of [WEEK, NEXT]) {
      const response = await page.request.post("/api/plan", { data: { week } });
      expect(response.ok()).toBe(true);
      const plan = await planOf(page, week);
      expect(plan.myBreakfasts.map((entry) => entry.id)).toEqual(mineIds);
      expect(plan.warnings.join(" ")).toMatch(/Tahini toast.*P10 Sesame/);
      const mornings = plan.days.map((day) => day.meals.find((meal) => meal.slot === "breakfast")!);
      expect(mornings).toHaveLength(7);
      expect(plan.days.every((day) => day.meals.map((meal) => meal.slot).join() === "breakfast,lunch,dinner")).toBe(true);
      for (const meal of mornings) {
        expect(meal.kind).toBe("idea");
        if (meal.eaters.includes(person.id)) expect(words(meal), `${week} ${meal.date}`).not.toMatch(/tahini|sesame/i);
      }
    }

    // The week view at phone size: a breakfast card, open; no leftovers controls on it.
    await page.clock.setFixedTime(new Date(`${WEEK}T08:00:00`));
    await page.goto("/");
    await openWeekMeals(page);
    const wednesday = page.getByRole("listitem", { name: "Wednesday breakfast", exact: true });
    await expect(wednesday).toBeVisible();
    await phoneLayout(page, "p10-week-with-breakfasts");
    await wednesday.locator("button[aria-expanded]").click();
    await expect(wednesday.getByRole("button", { name: "Swap" })).toBeVisible();
    await expect(wednesday.getByRole("button", { name: /leftover/i })).toHaveCount(0);
    await expect(wednesday.getByText(/Leftovers from/)).toHaveCount(0);
    await phoneLayout(page, "p10-breakfast-open");

    // Choose a breakfast for one morning: tahini toast is refused, naming the person.
    await wednesday.getByRole("button", { name: "Choose a breakfast" }).click();
    await phoneLayout(page, "p10-choose-a-breakfast");
    await page.getByRole("dialog").getByLabel("Search your library").fill("Tahini");
    await page.getByRole("dialog").getByRole("button", { name: /Tahini toast$/ }).first().click();
    await expect(page.getByRole("dialog").getByText(/P10 Sesame/).first()).toBeVisible();
    await phoneLayout(page, "p10-choose-refused");
    const wed = (await planOf(page, WEEK)).days[2].meals.find((meal) => meal.slot === "breakfast")!;
    expect(words(wed)).not.toMatch(/tahini/i);
    // A safe one is accepted for that morning only.
    const others = (await planOf(page, WEEK)).days.map((day) => day.meals.find((meal) => meal.slot === "breakfast")!.title);
    const patched = await page.request.patch(`/api/plan/meals/${wed.id}`, { data: { cardId: banana.id } });
    expect(patched.ok()).toBe(true);
    const after = (await planOf(page, WEEK)).days.map((day) => day.meals.find((meal) => meal.slot === "breakfast")!.title);
    expect(after[2]).toBe("P10 Banana oats");
    expect(after.filter((title, index) => index !== 2 && title !== others[index])).toEqual([]);
    // A breakfast can't be made leftovers over HTTP either.
    const leftover = await page.request.patch(`/api/plan/meals/${wed.id}`, { data: { kind: "leftover" } });
    expect(leftover.status()).toBe(400);

    // Prep editor: Baked oatmeal shows it is a breakfast with portions.
    await page.goto("/prep");
    const oatmeal = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Baked oatmeal/ }) });
    await oatmeal.getByRole("button", { name: /^Baked oatmeal/ }).click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByText(/breakfast/i).first()).toBeVisible();
    await phoneLayout(page, "p10-prep-breakfast-template");
  } finally {
    page.setDefaultTimeout(10_000);
    await page.request.put("/api/breakfasts", { data: { remove: (await mine(page)).map((entry) => entry.id).filter((id) => !mineBefore.includes(id)) } });
    for (const id of created) await page.request.delete(`/api/library/${id}`);
    await page.request.delete(`/api/people/${person.id}`);
  }
});
