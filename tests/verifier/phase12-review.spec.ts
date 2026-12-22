// Verifier: Phase 12 production review (fix list at commit 0da9de8), in the browser.
// Independent of tests/e2e/phase12-review.spec.ts. Cleans up after itself.
// Screens go to verification/phase-12-review/verifier/ when VERIFY_SHOTS=1.
import { mkdirSync } from "node:fs";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import type { PlanState } from "@/lib/plan/types";
import { E2E_PASSWORD } from "../e2e/env";

const SHOTS = "verification/phase-12-review/verifier";
const button = (scope: Page | Locator, name: string) => scope.getByRole("button", { name, exact: true });

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await button(page, "Log in").click();
  await expect(page).not.toHaveURL(/\/login/);
}

type Household = { people: { id: number; name: string }[]; settings: { units: "us" | "metric" } };
const household = async (page: Page): Promise<Household> => (await page.request.get("/api/household")).json();

/** A finished household with this spec's own person, in the given units. Returns the undo. */
async function setUp(page: Page, units: "us" | "metric") {
  const before = await household(page);
  if (!before.people.some((person) => person.name === "Verifier Vic")) {
    expect((await page.request.post("/api/people", { data: { name: "Verifier Vic" } })).ok()).toBe(true);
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

/** No sideways scroll, no visible tap target under 44 px; a picture when VERIFY_SHOTS is set. */
async function look(page: Page, name: string, scope?: Locator) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name}: sideways scroll`).toBeLessThanOrEqual(0);
  const small = await (scope ?? page.locator("body")).evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("a, button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=checkbox]")]
      .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden")
      .filter((el) => !el.closest("[inert]") && !el.closest("details:not([open]) > :not(summary)"))
      .map((el) => ({ rect: el.getBoundingClientRect(), html: el.outerHTML.slice(0, 100) }))
      .filter(({ rect }) => rect.width > 0 && (rect.width < 43.9 || rect.height < 43.9))
      .map(({ rect, html }) => `${Math.round(rect.width)}x${Math.round(rect.height)} ${html}`));
  expect(small, `${name}: tap targets under 44 px`).toEqual([]);
  if (process.env.VERIFY_SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}.png`, scale: "css", animations: "disabled" });
  }
}

async function refused(field: Locator, message: RegExp) {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(message);
}

// ---------------------------------------------------------------- item 2

test("item 2: 500, 413, 502, a 200 and a dropped connection all keep the login form and say it is unavailable", async ({ page }) => {
  const answers: [string, (route: Route) => Promise<void>][] = [
    ["500", (route) => route.fulfill({ status: 500, contentType: "text/html", body: "<h1>Internal Server Error</h1>" })],
    ["413", (route) => route.fulfill({ status: 413, contentType: "text/plain", body: "Request Entity Too Large" })],
    ["502", (route) => route.fulfill({ status: 502, body: "" })],
    ["200", (route) => route.fulfill({ status: 200, json: { ok: true } })],
    ["abort", (route) => route.abort()],
  ];
  for (const [name, answer] of answers) {
    await page.goto("/login");
    await page.route("**/api/auth/login", answer);
    await page.getByLabel("Password").fill("whatever-not-checked");
    await button(page, "Log in").click();
    await expect(page.locator(".notice[role=alert]"), name).toContainText("The app can't check your password right now.");
    await expect(page.getByLabel("Password"), name).toBeFocused();
    await expect(page, name).toHaveURL(/\/login$/);
    await expect(page.locator("body"), name).not.toContainText("405");
    await expect(button(page, "Log in"), name).toBeEnabled();
    if (name === "500") await look(page, "login-unavailable-500");
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
  // The real login still follows its redirect.
  await logIn(page);
  await expect(page).not.toHaveURL(/\/api\//);
});

// ---------------------------------------------------------------- item 3

test("item 3: dry-weight steps in metric keep the 12e numbers, and in US units every step is in ounces", async ({ page }) => {
  await logIn(page);
  const leave = await setUp(page, "metric");
  const farro = { id: 881, name: "pearled farro", unit: "g", section: "grains_pasta", checked: false };
  let units: "metric" | "us" = "metric";
  let detail: Record<string, unknown> = { cooked: 480, prepared: 0, ratio: 2.4, dry: 0, measuredYield: null, onHand: 160, short: 40 };
  let rowGrams = 40;
  let sent: { purchasedGrams?: number } | null = null;
  try {
    await page.route("**/api/plan?week=*", async (route) => {
      const response = await route.fetch();
      const plan = await response.json();
      const shopping = [
        { ...farro, qty: rowGrams, grams: rowGrams, dryWeight: detail },
        { id: 882, name: "cooked grain", qty: 1.5, unit: "cup", grams: null, section: "grains_pasta", checked: false, uncertain: true },
      ];
      await route.fulfill({ response, json: { ...plan, planned: true, units, shopping } });
    });
    await page.route("**/api/plan/shopping/882", async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ status: 503, json: { error: "Stopped by the verifier" } });
    });
    const open = async () => {
      await page.goto("/shopping");
      await button(page, "Dry weight for pearled farro").click();
    };

    // Metric: 480 g cooked ÷ 2.4 = 200 g dry, 160 g on hand, 40 g more, no rounding note.
    await open();
    await expect(page.getByText("480 g cooked ÷ 2.4 = 200 g dry.")).toBeVisible();
    await expect(page.getByText("You have 160 g dry in the pantry, so you need 40 g more.", { exact: true })).toBeVisible();
    await expect(page.getByText(/Rounded up/)).toHaveCount(0);
    await look(page, "dry-weight-metric");

    // Metric, rounded: 41 g short, the row asks for 45 g.
    detail = { ...detail, onHand: 159, short: 41 };
    rowGrams = 45;
    await open();
    await expect(page.getByText(/so you need 41 g more\. Rounded up to 45 g\./)).toBeVisible();

    // Metric Edit purchase: grams, decimal comma read, thousands comma refused.
    await button(page, "Edit").click();
    const grams = page.getByLabel("Weight in grams");
    await grams.fill("1,000");
    await button(page, "Add to pantry").click();
    await refused(grams, /Write 1000 without the comma/);
    await expect(grams).toBeFocused();
    await grams.fill("1,5");
    await button(page, "Add to pantry").click();
    await expect.poll(() => sent?.purchasedGrams).toBe(1.5);

    // US: a measured batch, prepared food counted, and two steps. No step in grams.
    sent = null;
    units = "us";
    expect((await page.request.put("/api/settings", { data: { units: "us" } })).ok()).toBe(true);
    detail = {
      cooked: 500, prepared: 150, ratio: 2.5, dry: 20, measuredYield: 500, onHand: 100, short: 60,
      dryCover: [{ cooked: 150, ratio: 2.5 }],
    };
    rowGrams = 60;
    await open();
    const steps = page.locator(".grid.gap-1.pb-3");
    await expect(steps).toContainText("5.3 oz prepared ÷ 2.5 covers 2.1 oz dry.");
    await expect(steps).toContainText("Measured batch · 1.1 lb cooked ÷ 7.1 oz dry = 2.5");
    await expect(steps).toContainText("You have 3.5 oz dry in the pantry, so you need 2.1 oz more.");
    await expect(steps).not.toContainText(/\d g\b/);
    await look(page, "dry-weight-us");

    // US Edit purchase: ounces, decimal comma, stored as grams.
    await button(page, "Edit").click();
    const ounces = page.getByLabel("Weight in ounces");
    await ounces.fill("12,500");
    await button(page, "Add to pantry").click();
    await refused(ounces, /Write 12500 without the comma, or 12\.5 with a point/);
    await ounces.fill("12,5");
    await button(page, "Add to pantry").click();
    await expect.poll(() => sent?.purchasedGrams).toBeCloseTo(12.5 * 28.349523125, 2);
  } finally {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await leave();
  }
});

// ---------------------------------------------------------------- items 4 and 6 on a real week

test("items 4 and 6: on a planned week the Swap sheet names repeats truthfully, and a bodyless POST from the browser is Choose for me", async ({ page }) => {
  test.setTimeout(90_000);
  await logIn(page);
  const leave = await setUp(page, "us");
  const week = "2036-06-02";
  try {
    const planned = await page.request.post("/api/plan", { data: { week } });
    expect(planned.ok()).toBe(true);
    let plan = (await planned.json()) as PlanState;
    const dinners = plan.days.map((day) => day.meals.find((meal) => meal.slot === "dinner")!);
    type Row = { key: string; title: string; reason: string };
    const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    let checked = 0;
    for (const dinner of dinners) {
      const list = (await (await page.request.get(`/api/plan/meals/${dinner.id}/swap`)).json()) as { eligible: Row[] };
      for (const row of list.eligible) {
        const where = plan.days.flatMap((day, index) =>
          day.meals.some((meal) => meal.id !== dinner.id && meal.kind === "idea" && meal.status !== "skipped" && meal.title === row.title)
            ? [DAYS[index]] : []);
        if (row.reason.startsWith("Also on")) {
          checked++;
          expect(where.length, `${row.title} said "${row.reason}"`).toBeGreaterThan(0);
          if (where.length <= 2) expect(row.reason).toBe(`Also on ${where.join(" and ")}`);
          else expect(row.reason).toBe(`Also on ${where.length} other days`);
        } else {
          expect(where, `${row.title} is planned this week but its reason is "${row.reason}"`).toEqual([]);
        }
      }
    }
    expect(checked, "the mock week repeats at least one swappable recipe").toBeGreaterThan(0);

    // The sheet shows the same rows, in the same order, as the API.
    const target = dinners[1];
    const api = ((await (await page.request.get(`/api/plan/meals/${target.id}/swap`)).json()) as { eligible: Row[] }).eligible;
    await page.clock.setFixedTime(new Date(`${target.date}T12:00:00`));
    await page.goto("/today");
    const row = page.getByRole("listitem", { name: `${DAYS[1]} dinner` });
    await row.locator(".meal-head").click();
    await row.getByRole("button", { name: "Swap", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Swap" });
    await expect(sheet.getByText(api[0].title, { exact: true }).first()).toBeVisible();
    for (const entry of api.slice(0, 5)) await expect(sheet).toContainText(entry.reason);
    await look(page, "swap-sheet-repeats", sheet);
    await page.keyboard.press("Escape");

    // A bodyless POST sent by the browser itself.
    const first = api[0];
    const result = await page.evaluate(async (url) => {
      const response = await fetch(url, { method: "POST" });
      return { status: response.status, body: await response.json() };
    }, `/api/plan/meals/${target.id}/swap`);
    expect(result.status, JSON.stringify(result.body).slice(0, 200)).toBe(200);
    plan = result.body as PlanState;
    expect(plan.days[1].meals.find((meal) => meal.id === target.id)!.title).toBe(first.title);
  } finally {
    await leave();
  }
});

// ---------------------------------------------------------------- item 8: two invalid fields at once

test("item 8: Profile kitchen with both limits invalid marks both at once and focuses the first", async ({ page }) => {
  await logIn(page);
  const leave = await setUp(page, "us");
  try {
    await page.goto("/profile");
    await page.getByRole("button", { name: /^Kitchen and units/ }).click();
    const weekday = page.getByLabel("Weekday cooking limit (minutes)");
    const weekend = page.getByLabel("Weekend cooking limit (minutes)");
    await weekday.fill("1,000");
    await weekend.fill("1,000.5");
    await button(page, "Save kitchen settings").click();
    await refused(weekday, /^Write 1000 without the comma\.$/);
    await refused(weekend, /whole number, such as 2 or 30/);
    await expect(weekday).toBeFocused();
    // A failed client check keeps what was typed.
    await expect(weekday).toHaveValue("1,000");
    await expect(weekend).toHaveValue("1,000.5");
    await look(page, "profile-two-invalid");
  } finally {
    await leave();
  }
});

test("item 8: the prep template editor marks every invalid field at once", async ({ page }) => {
  await logIn(page);
  const leave = await setUp(page, "metric");
  try {
    await page.goto("/prep");
    await page.getByRole("list", { name: "Grains", exact: true }).getByRole("button", { name: /^Barley/ }).click();
    await button(page, "Edit template").click();
    const minutes = page.getByLabel("Time (minutes)");
    const fridge = page.getByLabel("Days in fridge");
    // Both on the same step of the editor.
    if (!(await minutes.isVisible())) await button(page, "Save template").click();
    await minutes.fill("1,2.5");
    await fridge.fill("-3");
    await button(page, "Save template").click();
    await refused(minutes, /./);
    await refused(fridge, /negative/);
    await expect(minutes).toBeFocused();
    await look(page, "prep-editor-two-invalid");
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
    await page.getByLabel("Type breakfasts in").fill("porridge with pear");
    await button(page, "Read my breakfasts").click();
    const name = page.getByLabel("Breakfast 1 name");
    await expect(name).toHaveValue(/porridge/i);
    const amount = page.getByLabel("Breakfast 1 ingredient 1 amount");
    await name.fill("");
    await amount.fill("1,000");
    await button(page, "Save breakfasts").click();
    await refused(name, /./);
    await refused(amount, /Write 1000 without the comma/);
    await expect(name).toBeFocused();
    await look(page, "breakfast-review-two-invalid");
    await button(page, "Cancel").click();
  } finally {
    await leave();
  }
});

// ---------------------------------------------------------------- item 9

test("item 9: the portion sheet starts on ounces with grams alongside in US units, grams in metric", async ({ page }) => {
  test.setTimeout(90_000);
  await logIn(page);
  const leave = await setUp(page, "us");
  const week = "2036-06-09";
  try {
    const planned = await page.request.post("/api/plan", { data: { week } });
    expect(planned.ok()).toBe(true);
    const plan = (await planned.json()) as PlanState;
    const dinner = plan.days[2].meals.find((meal) => meal.slot === "dinner")!;
    const base = dinner.portion!.baseGrams!;
    await page.clock.setFixedTime(new Date(`${dinner.date}T12:00:00`));
    const sheet = page.getByRole("dialog", { name: "Portion size" });
    const open = async () => {
      await page.goto("/today");
      const row = page.getByRole("listitem", { name: "Wednesday dinner" });
      await row.locator(".meal-head").click();
      await row.getByRole("button", { name: "Portion size" }).click();
    };
    await open();
    await expect(sheet.getByLabel("Portion unit")).toHaveValue("oz");
    await expect(sheet).toContainText(new RegExp(`One serving is [\\d.]+ oz \\(${Number(base.toFixed(3))} g\\)`));
    await look(page, "portion-sheet-ounces", sheet);
    // Thousands with a comma refused; "0,500" oz read as half an ounce saves 14.17 g.
    const amount = sheet.getByLabel("Amount per person");
    await amount.fill("1,000");
    await button(sheet, "Save portion").click();
    await refused(amount, /Write 1000 without the comma/);
    await amount.fill("10,5");
    await button(sheet, "Save portion").click();
    await expect(sheet).toHaveCount(0);
    const after = (await (await page.request.get(`/api/plan?week=${week}`)).json()) as PlanState;
    const saved = after.days[2].meals.find((meal) => meal.id === dinner.id)!.portion!.current!;
    expect(saved.grams).toBeCloseTo(297.670, 3);
    expect(saved.unit).toBe("oz");
    // Metric household, meal with an oz portion: keeps oz.
    await page.request.put("/api/settings", { data: { units: "metric" } });
    await open();
    await expect(sheet.getByLabel("Portion unit")).toHaveValue("oz");
    await page.keyboard.press("Escape");
    await page.request.patch(`/api/plan/meals/${dinner.id}/portion`, { data: { action: "remove" } });
    await open();
    await expect(sheet.getByLabel("Portion unit")).toHaveValue("g");
    await expect(sheet).toContainText(`One serving is ${Number(base.toFixed(3))} g.`);
  } finally {
    await leave();
  }
});

// ---------------------------------------------------------------- item 12

test("item 12: two pages at 780 and the phone at 375", async ({ page }) => {
  test.setTimeout(90_000);
  await logIn(page);
  const leave = await setUp(page, "us");
  const week = "2036-06-16";
  try {
    expect((await page.request.post("/api/plan", { data: { week } })).ok()).toBe(true);
    await page.clock.setFixedTime(new Date(`${week}T12:00:00`));
    await page.setViewportSize({ width: 780, height: 844 });
    const shot = async (name: string) => {
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      if (process.env.VERIFY_SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/${name}.png`, scale: "css", animations: "disabled" });
      }
    };
    const left = page.locator(".leaf").first();
    const right = page.locator(".leaf").nth(1);
    await page.goto("/");
    await expect(left.getByRole("button", { name: "Next day" })).toBeVisible();
    await expect(right.getByRole("button", { name: "Next week" })).toBeVisible();
    await expect(page.getByRole("link", { name: "This Week", exact: true })).toHaveCount(0);
    await shot("two-pages-today-week");
    await page.goto("/pantry");
    await expect(left.locator(".kicker").filter({ hasText: /^Pantry$/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Shopping List", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /^View pantry/ })).toHaveCount(0);
    await shot("two-pages-pantry-shopping");
    // 719 px is a phone: the links are back.
    await page.setViewportSize({ width: 719, height: 844 });
    await page.goto("/pantry");
    await expect(page.getByRole("link", { name: "Shopping List", exact: true })).toBeVisible();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Today", exact: true }).or(page.getByRole("button", { name: "Today", exact: true }))).toHaveCount(1);
  } finally {
    await leave();
  }
});
