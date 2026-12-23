import { openWeekMeals } from "../e2e/plan-navigation";
// Verifier (phase 7): auth on every page and route (including the diary ones), and the diary,
// "Who ate", "Ate it" and quick log at 375x812. VERIFIER_SCREENSHOTS=verification/phase-7 saves them.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";
// Phase 12a: the pages are in the menu, and the app is called Déjeuner.
import { goTo } from "../e2e/nav";

test.describe.configure({ mode: "serial" });

const WEEK = "2027-06-07";
const TUE = "2027-06-08";

async function phoneLayout(page: Page, name: string) {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, [role=button], [role=checkbox]")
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

const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });
const num = (text: string | null) => Number(text!.match(/^([\d,.]+)/)![1].replace(/,/g, ""));

test("no session: every page and every API route and method is blocked", async ({ request }) => {
  for (const pageUrl of ["/", "/pantry", "/library", "/foods", "/profile", "/onboarding", "/diary"]) {
    const response = await request.get(pageUrl, { maxRedirects: 0 });
    expect(response.status(), pageUrl).toBe(307);
    expect(response.headers().location, pageUrl).toContain("/login");
  }
  const routes = [
    "/api/auth/logout", "/api/foods", "/api/foods/1", "/api/foods/match", "/api/foods/search", "/api/household",
    "/api/intake?date=2027-06-08", "/api/intake/1", "/api/intake/nutrition",
    "/api/library", "/api/library/1", "/api/library/1/nutrition", "/api/library/1/read", "/api/onboarding/complete",
    "/api/pantry", "/api/pantry/1", "/api/pantry/parse", "/api/people", "/api/people/1", "/api/people/1/rules",
    "/api/plan", "/api/plan/replan", "/api/plan/meals/1", "/api/plan/meals/1/cook", "/api/plan/meals/1/eat",
    "/api/plan/meals/1/ate", "/api/plan/meals/1/nutrition", "/api/plan/meals/1/swap", "/api/plan/shopping/1",
    "/api/rules/expand", "/api/settings", "/api/status",
  ];
  for (const url of routes) {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      for (const cookie of [undefined, "mp_session=forged.value"]) {
        const response = await request.fetch(url, {
          method,
          data: method === "GET" ? undefined : { person: 1, date: TUE, text: "toast", servings: 1, ate: [] },
          headers: cookie ? { cookie } : {},
          maxRedirects: 0,
        });
        if (url === "/api/auth/logout") expect(response.status(), `${method} ${url}`).not.toBe(500);
        else expect([401, 405], `${method} ${url} ${cookie ?? ""}`).toContain(response.status());
      }
    }
  }
});

test("diary at phone size: who ate, ate it, totals = sum, estimates labeled, no-targets person, errors", async ({ page }) => {
  test.setTimeout(120_000);
  await logIn(page);
  const household = await (await page.request.get("/api/household")).json();
  for (const name of ["Vera Verifier", "Nolan Notargets"]) {
    expect((await page.request.post("/api/people", { data: { name } })).ok()).toBe(true);
  }
  const everyone = (await (await page.request.get("/api/household")).json()).people as { id: number; name: string; isPrimary: boolean }[];
  const vera = everyone.find((p) => p.name === "Vera Verifier")!;
  const nolan = everyone.find((p) => p.name === "Nolan Notargets")!;
  const primary = everyone.find((p) => p.isPrimary)!;
  expect((await page.request.patch(`/api/people/${vera.id}`, { data: { macroTargets: { kcal: 1800, protein: 90, fiber: 28 } } })).ok()).toBe(true);
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  expect((await page.request.put("/api/settings", { data: { ...household.settings, leftoversDefault: true } })).ok()).toBe(true);

  try {
    const planned = await page.request.post("/api/plan", { data: { week: WEEK } });
    expect(planned.ok()).toBe(true);
    await page.clock.setFixedTime(new Date(`${TUE}T12:00:00`));
    await page.goto("/");

    await openWeekMeals(page);
    const dialog = page.getByRole("dialog");
    const open = (name: string | RegExp) => page.getByRole("button", { name, exact: true }).click();
    // Cooked: one serving per person eating, then edit who ate.
    const dinner = meal(page, "Tuesday dinner");
    await dinner.locator("button[aria-expanded]").click();
    await dinner.getByRole("button", { name: "Cooked", exact: true }).click();
    await dialog.getByRole("button", { name: "Confirm cooked" }).click();
    await dinner.getByRole("button", { name: "Who ate" }).click();
    const who = dialog.getByRole("group", { name: "Who ate" });
    await expect(who).toBeVisible();
    for (const person of everyone) {
      await expect(who.locator("div", { hasText: person.name }).getByTestId("servings").first()).toHaveText("1");
    }

    await dialog.getByRole("button", { name: "More servings for Vera Verifier" }).click();
    await expect(who.locator("div", { hasText: "Vera Verifier" }).getByTestId("servings").first()).toHaveText("1.5");
    await phoneLayout(page, "who-ate");

    await open("Done");
    const title = (await dinner.getByTestId("meal-title").textContent())!;
    const lunch = meal(page, "Wednesday lunch");
    await lunch.locator("button[aria-expanded]").click();
    await lunch.getByRole("button", { name: "Ate it" }).click();
    await expect(lunch).toContainText("Eaten");
    await phoneLayout(page, "ate-it");

    // Diary opens on the primary person.
    await goTo(page, "Notes");
    await expect(page.getByRole("heading", { name: "Notes" })).toBeVisible();
    await expect(page.getByRole("button", { name: primary.name, exact: true })).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "Vera Verifier" }).click();
    await expect(page.getByRole("button", { name: "Vera Verifier" })).toHaveAttribute("aria-pressed", "true");
    const eaten = page.getByRole("list", { name: "Eaten" });
    await expect(eaten.getByRole("listitem", { name: title })).toBeVisible();
    await eaten.getByRole("listitem", { name: title }).getByRole("button").click();
    await expect(page.getByTestId("servings")).toHaveText("1.5");
    await open("Notes");

    await open("Quick log");
    await page.getByLabel(/^Quick log/).fill("zzqx mystery stew from the food truck");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const stew = eaten.getByRole("listitem", { name: "zzqx mystery stew from the food truck" });
    await expect(stew).toContainText("Estimate");
    await stew.getByRole("button").click();
    await expect(page.getByText("Estimate", { exact: true })).toBeVisible();
    await expect(page.getByRole("list", { name: "Breakdown" })).toContainText("(estimate)");
    await open("Notes");
    await open(/^Totals/);
    const dailyTotals = page.getByRole("region", { name: "Daily totals" });
    await expect(dailyTotals.getByText("Estimate", { exact: true })).toBeVisible();
    await expect(dailyTotals.getByText("Includes AI estimates.", { exact: true })).toBeVisible();
    await open("Notes");
    await open("Quick log");
    await page.getByLabel(/^Quick log/).fill("a banana");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const banana = eaten.getByRole("listitem", { name: "a banana" });
    await expect(banana).toBeVisible();
    await expect(banana).not.toContainText("Estimate");

    const sums = async () => {
      const shown = [];
      for (const entry of await eaten.getByRole("button").all()) {
        await entry.click();
        shown.push(await page.getByTestId("entry-totals").innerText());
        await open("Notes");
      }
      expect(shown.length).toBeGreaterThan(0);
      await open(/^Totals/);
      for (const [key, re] of [["kcal", /^([\d,.]+) kcal/], ["protein", /([\d,.]+) g protein/], ["fiber", /([\d,.]+) g fiber/]] as const) {
        const sum = shown.reduce((total, text) => total + Number(text.match(re)![1].replace(/,/g, "")), 0);
        expect(num(await page.getByTestId(`total-${key}`).textContent()), key).toBeCloseTo(sum, 1);
      }
    };
    await sums();
    await expect(page.getByTestId("total-kcal")).toContainText("of 1,800 kcal");
    await expect(page.getByRole("progressbar")).toHaveCount(3);
    await phoneLayout(page, "diary-day-targets");

    const before = num(await page.getByTestId("total-kcal").textContent());
    await open("Notes");
    await stew.getByRole("button").click();
    await open(/^More servings for/);
    await expect(page.getByTestId("servings")).toHaveText("1.5");
    await open("Notes");
    await open(/^Totals/);
    await expect.poll(async () => num(await page.getByTestId("total-kcal").textContent())).toBeGreaterThan(before);
    await open("Notes");
    await sums();
    await open("Notes");

    // Recipe text is refused with a clear message, nothing added.
    const count = await eaten.getByRole("listitem").count();
    await open("Quick log");
    await page.getByLabel(/^Quick log/).fill("Chop the onion and fry it for 5 minutes. Add the rice and stir.");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: /cooking steps/ })).toBeVisible();
    await phoneLayout(page, "quick-log-error");
    await open("Cancel");
    await expect(eaten.getByRole("listitem")).toHaveCount(count);

    // 7-day summary.
    await open("Last 7 days");
    const week = page.getByRole("list", { name: "Last 7 days" });
    await expect(week.getByRole("listitem")).toHaveCount(7);
    await expect(page.getByTestId("average")).toBeVisible();

    await open("Notes");
    // No targets: totals only.
    await page.getByRole("button", { name: "Nolan Notargets" }).click();
    await expect(page.getByRole("button", { name: "Nolan Notargets" })).toHaveAttribute("aria-pressed", "true");
    await expect(eaten.getByRole("listitem", { name: title })).toBeVisible();
    await sums();
    await expect(page.getByRole("progressbar")).toHaveCount(0);
    for (const key of ["kcal", "protein", "carbs", "fat", "fiber"]) {
      await expect(page.getByTestId(`total-${key}`)).not.toContainText(" of ");
    }
    await phoneLayout(page, "diary-no-targets");
  } finally {
    await page.request.delete(`/api/people/${vera.id}`);
    await page.request.delete(`/api/people/${nolan.id}`);
    await page.request.put("/api/settings", { data: household.settings });
  }
});
