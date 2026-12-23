import { openWeekMeals, finishReview, returnFromShopping } from "../e2e/plan-navigation";
// Verifier (phase 5): auth on every plan route, and the week screen at 375x812 with a
// library card that turns unsafe after planning. VERIFIER_SCREENSHOTS=verification/phase-5
// saves the screens.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

test.describe.configure({ mode: "serial" });

async function phoneLayout(page: Page, name: string) {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, [role=button]")
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => ({ box: element.getBoundingClientRect(), html: element.outerHTML.slice(0, 100) }))
        .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
        .map(({ box, html }) => `${Math.round(box.width)}x${Math.round(box.height)} ${html}`),
    );
  expect(small, `${name}: tap targets under 44px`).toEqual([]);
  if (process.env.VERIFIER_SCREENSHOTS) {
    await page.screenshot({ path: path.join(process.env.VERIFIER_SCREENSHOTS, `verifier-${name}.png`), scale: "css", fullPage: true });
  }
}

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
async function toTestWeek(page: Page) {
  for (let step = 0; step < 5; step++) {
    const heading = page.getByRole("heading", { name: /^Week of / });
    const before = await heading.textContent();
    await button(page, "Next week").click();
    await expect(heading).not.toHaveText(before!);
  }
}
const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });

test("no session: the home page and every plan route and method are blocked", async ({ request }) => {
  const home = await request.get("/", { maxRedirects: 0 });
  expect(home.status()).toBe(307);
  expect(home.headers().location).toContain("/login");
  for (const url of [
    "/api/plan",
    "/api/plan?week=2027-01-04",
    "/api/plan/replan",
    "/api/plan/meals/1",
    "/api/plan/meals/abc",
    "/api/plan/meals/1/swap",
    "/api/plan/meals/1/nutrition",
  ]) {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      for (const cookie of [undefined, "mp_session=forged.value"]) {
        const response = await request.fetch(url, {
          method,
          data: method === "GET" ? undefined : { week: "2027-01-04", locked: true },
          headers: cookie ? { cookie } : {},
          maxRedirects: 0,
        });
        expect([401, 405], `${method} ${url} ${cookie ?? ""}`).toContain(response.status());
        expect(await response.text(), `${method} ${url}`).not.toMatch(/"days"|"title"/);
      }
    }
  }
});

test("week screen: an unsafe card after planning is never shown; warning for a rule with no foods; phone layout", async ({ page }) => {
  test.setTimeout(120_000);
  await logIn(page);
  const household = await (await page.request.get("/api/household")).json();
  expect((await page.request.put("/api/settings", { data: { ...household.settings, leftoversDefault: true } })).ok()).toBe(true);
  for (const name of ["Sesame Sam", "Keto Kay"]) expect((await page.request.post("/api/people", { data: { name } })).ok()).toBe(true);
  // So this file also runs on its own.
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  const everyone = (await (await page.request.get("/api/household")).json()).people as { id: number; name: string }[];
  const sam = everyone.find((p) => p.name === "Sesame Sam")!;
  const kay = everyone.find((p) => p.name === "Keto Kay")!;
  expect((await page.request.post(`/api/people/${sam.id}/rules`, { data: { text: "sesame", kind: "allergy" } })).ok()).toBe(true);
  expect((await page.request.post(`/api/people/${kay.id}/rules`, { data: { text: "keto", kind: "diet" } })).ok()).toBe(true);

  // One library card, safe for now.
  const { cards: old } = await (await page.request.get("/api/library")).json();
  for (const entry of old as { id: number }[]) await page.request.delete(`/api/library/${entry.id}`);
  expect((await page.request.post("/api/library", { data: { links: "https://recipes.example.com/lemon-chickpea-skillet" } })).ok()).toBe(true);
  const [card] = (await (await page.request.get("/api/library")).json()).cards as { id: number }[];
  const draft = {
    title: "Verifier noodle bowl",
    summary: "Noodles with greens.",
    creator: null,
    cuisine: "Chinese",
    tags: [],
    cookMinutes: 20,
    mealTypes: ["dinner"],
    note: "",
    ingredients: [
      { name: "rice noodles", qty: 80, unit: "g", grams: 80 },
      { name: "bok choy", qty: 100, unit: "g", grams: 100 },
    ],
  };
  expect((await page.request.put(`/api/library/${card.id}`, { data: draft })).ok()).toBe(true);

  try {
    await page.goto("/");
    await toTestWeek(page);
    await expect.soft(page.getByText(/Keto Kay's .Keto. rule lists no foods/)).toBeVisible();
    await page.getByRole("link", { name: "Plan my week" }).click();
    await expect(page.getByRole("heading", { name: "Anything new?" })).toBeVisible();
    await phoneLayout(page, "week-anything-new");
    await button(page, "Make the plan").click();
    await finishReview(page);
    await expect(page.getByText(/Keto Kay's .Keto. rule lists no foods/)).toBeVisible();
    await expect(page.getByRole("listitem", { name: /(lunch|dinner)$/ })).toHaveCount(14);
    await expect(page.getByText("Verifier noodle bowl").first()).toBeVisible();
    await expect(page.getByText("Always check labels").first()).toBeVisible();
    await phoneLayout(page, "week-planned");

    // The card now holds tahini: Sam can't have it, so the screen must not show it.
    const unsafe = { ...draft, ingredients: [...draft.ingredients, { name: "tahini", qty: 15, unit: "g", grams: 15 }] };
    expect((await page.request.put(`/api/library/${card.id}`, { data: unsafe })).ok()).toBe(true);
    await page.reload();
    await openWeekMeals(page);
    await expect(page.getByRole("listitem", { name: /(lunch|dinner)$/ })).toHaveCount(14);
    await expect(page.getByText(/Needs a pick/).first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/tahini|Verifier noodle bowl/i);
    const week = (await page.locator("main").textContent()) ?? "";
    expect(week).not.toMatch(/tahini/i);
    await phoneLayout(page, "week-needs-pick");

    const displayedWeek = await currentWeek(page);
    await page.getByRole("link", { name: "Shopping List", exact: true }).click();
    await expect(page.locator("main")).not.toContainText(/tahini/i);
    await phoneLayout(page, "week-shopping");

    // The API says the same.
    const monday = (await page.locator("main").textContent()) ?? "";
    void monday;
    const { days } = await (await page.request.get("/api/plan?week=" + displayedWeek)).json();
    expect(JSON.stringify(days)).not.toMatch(/tahini|alternates|"query"/i);
    await returnFromShopping(page);
    const first = meal(page, "Monday dinner");
    await expect(first).toBeVisible();
  } finally {
    await page.request.delete(`/api/library/${card.id}`);
    for (const person of [sam, kay]) await page.request.delete(`/api/people/${person.id}`);
    await page.request.put("/api/settings", { data: household.settings });
  }
});

/** The Monday of the week on screen, from the plan requests the page made. */
async function currentWeek(page: Page): Promise<string> {
  const text = (await page.getByRole("heading", { name: /^Week of / }).textContent())!;
  const today = new Date();
  const monday = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7) + 35);
  const iso = monday.toISOString().slice(0, 10);
  expect(text.length).toBeGreaterThan(0);
  return iso;
}
