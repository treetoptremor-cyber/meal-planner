// Phase 7 in the browser: "Cooked" and "Ate it" reach the diary, who ate can be changed,
// and the quick log, estimates and targets show. Named to run after the household tests.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "./env";

/** A Monday far from the weeks other tests plan. */
const WEEK = "2027-05-03";
const TUESDAY = "2027-05-04";

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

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
    await page.screenshot({
      path: path.join(process.env.SCREENSHOTS_DIR, `${name}.png`),
      scale: "css",
      fullPage: true,
    });
  }
}

const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });

test("the diary and 'who ate' routes need a session", async ({ request }) => {
  for (const [method, url] of [
    ["GET", "/api/intake?date=2027-05-04"],
    ["POST", "/api/intake"],
    ["PATCH", "/api/intake/1"],
    ["DELETE", "/api/intake/1"],
    ["POST", "/api/intake/nutrition"],
    ["POST", "/api/plan/meals/1/eat"],
    ["DELETE", "/api/plan/meals/1/eat"],
    ["PUT", "/api/plan/meals/1/ate"],
  ]) {
    const response = await request.fetch(url, { method, data: method === "GET" ? undefined : {}, maxRedirects: 0 });
    expect(response.status(), `${method} ${url}`).toBe(401);
  }
  const page = await request.get("/diary", { maxRedirects: 0 });
  expect(page.status()).toBe(307);
});

test("the diary routes refuse bad input", async ({ page }) => {
  await logIn(page);
  for (const [label, response] of [
    ["no date", await page.request.get("/api/intake")],
    ["bad person", await page.request.get("/api/intake?date=2027-05-04&person=me")],
    ["long text", await page.request.post("/api/intake", { data: { date: TUESDAY, person: 1, text: "a".repeat(201) } })],
    ["unknown person", await page.request.post("/api/intake", { data: { date: TUESDAY, person: 999999, text: "toast" } })],
    ["zero servings", await page.request.patch("/api/intake/1", { data: { servings: 0 } })],
    ["unknown entry", await page.request.delete("/api/intake/999999")],
    ["unknown meal", await page.request.post("/api/plan/meals/999999/eat")],
    ["bad who-ate", await page.request.put("/api/plan/meals/1/ate", { data: { ate: "everyone" } })],
  ] as const) {
    expect(response.status(), label).toBeGreaterThanOrEqual(400);
    expect(response.status(), label).toBeLessThan(500);
  }
});

test("cooked and eaten meals and the quick log fill the diary", async ({ page }) => {
  await logIn(page);
  const household = await (await page.request.get("/api/household")).json();
  expect((await page.request.post("/api/people", { data: { name: "Diary Dee" } })).ok()).toBe(true);
  expect((await page.request.post("/api/people", { data: { name: "Plain Pat" } })).ok()).toBe(true);
  const everyone = (await (await page.request.get("/api/household")).json()).people as { id: number; name: string }[];
  const dee = everyone.find((person) => person.name === "Diary Dee")!;
  const pat = everyone.find((person) => person.name === "Plain Pat")!;
  expect(
    (await page.request.patch(`/api/people/${dee.id}`, { data: { macroTargets: { kcal: 2100, protein: 110 } } })).ok(),
  ).toBe(true);
  // So this file also runs on its own.
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  expect((await page.request.put("/api/settings", { data: { ...household.settings, leftoversDefault: true } })).ok()).toBe(true);

  try {
    expect((await page.request.post("/api/plan", { data: { week: WEEK } })).ok()).toBe(true);
    await page.clock.setFixedTime(new Date(`${TUESDAY}T12:00:00`));
    await page.goto("/");

    const dinner = meal(page, "Tuesday dinner");
    await dinner.locator("button[aria-expanded]").click();
    await dinner.getByRole("button", { name: "Cooked", exact: true }).click();
    await dinner.getByRole("button", { name: "Confirm cooked" }).click();
    await expect(dinner.getByRole("group", { name: "Who ate" })).toBeVisible();
    const title = (await dinner.getByTestId("meal-title").textContent())!;
    // Dee had a serving and a half; Pat had none.
    await dinner.getByRole("button", { name: "More servings for Diary Dee" }).click();
    await expect(dinner.getByRole("button", { name: "Fewer servings for Diary Dee" })).toBeEnabled();
    await dinner.getByRole("button", { name: "Fewer servings for Plain Pat" }).click();
    await expect(dinner.getByRole("button", { name: "More servings for Plain Pat" })).toBeEnabled();
    await dinner.getByRole("button", { name: "Fewer servings for Plain Pat" }).click();
    await expect(dinner.getByRole("button", { name: "Fewer servings for Plain Pat" })).toBeDisabled();
    await checkPhoneLayout(page, "diary-1-who-ate");

    const lunch = meal(page, "Wednesday lunch");
    await lunch.locator("button[aria-expanded]").click();
    await lunch.getByRole("button", { name: "Ate it" }).click();
    await expect(lunch).toContainText("· Eaten");
    await expect(lunch.getByRole("button", { name: "Not eaten after all" })).toBeVisible();
    await expect(dinner).toContainText("Undo cooking");
    await checkPhoneLayout(page, "diary-2-ate-it");

    await page.getByRole("link", { name: "Notes", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Notes" })).toBeVisible();
    await page.getByRole("button", { name: "Diary Dee" }).click();
    await expect(page.getByRole("button", { name: "Diary Dee" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("diary-date")).toHaveText("Today");
    const eaten = page.getByRole("list", { name: "Eaten" });
    const entry = eaten.getByRole("listitem", { name: title });
    await expect(entry.getByTestId("servings")).toHaveText("1.5");
    await expect(page.getByTestId("total-kcal")).toContainText("of 2,100 kcal");

    await page.getByLabel(/^Quick log/).fill("burrito bowl from a restaurant");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const burrito = eaten.getByRole("listitem", { name: "burrito bowl from a restaurant" });
    await expect(burrito).toContainText("Estimate");
    await expect(burrito).toContainText("(estimate)");
    await expect(page.getByText("Includes AI estimates.")).toBeVisible();
    await page.getByLabel(/^Quick log/).fill("2 eggs and toast");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const eggs = eaten.getByRole("listitem", { name: "2 eggs and toast" });
    await expect(eggs).toContainText("219 kcal");
    await expect(eggs).not.toContainText("Estimate");

    // The day's total is the sum of the entries, before and after changing servings.
    const kcal = async () => {
      const shown = await eaten.getByTestId("entry-totals").allTextContents();
      return shown.reduce((sum, text) => sum + Number(text.match(/^([\d,]+) kcal/)![1].replace(",", "")), 0);
    };
    const total = async () => Number((await page.getByTestId("total-kcal").textContent())!.match(/^[\d,]+/)![0].replace(",", ""));
    expect(await total()).toBe(await kcal());
    await burrito.getByRole("button", { name: "More servings for burrito bowl from a restaurant" }).click();
    await expect(burrito).toContainText("900 kcal");
    expect(await total()).toBe(await kcal());
    await checkPhoneLayout(page, "diary-3-day");

    await eggs.getByRole("button", { name: "Remove" }).click();
    await eggs.getByRole("button", { name: "Tap to remove" }).click();
    await expect(eggs).toHaveCount(0);
    expect(await total()).toBe(await kcal());

    // Without targets there are totals only, and the leftover lunch is on Wednesday.
    await page.getByRole("button", { name: "Plain Pat" }).click();
    await expect(page.getByRole("button", { name: "Plain Pat" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("total-kcal")).toHaveText("0 kcal");
    await expect(page.getByRole("progressbar")).toHaveCount(0);
    await page.getByRole("button", { name: "Next day" }).click();
    await expect(eaten.getByRole("listitem", { name: title })).toContainText("Planned lunch");
    await expect(page.getByRole("list", { name: "Last 7 days" }).getByRole("listitem")).toHaveCount(7);
    await expect(page.getByTestId("total-kcal")).not.toContainText(" of ");
    await checkPhoneLayout(page, "diary-4-no-targets");
  } finally {
    await page.request.delete(`/api/people/${dee.id}`);
    await page.request.delete(`/api/people/${pat.id}`);
    await page.request.put("/api/settings", { data: household.settings });
  }
});
