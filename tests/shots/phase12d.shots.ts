// SHOTS_DIR=verification/phase-12d E2E_PORT=3112 npx playwright test -c playwright.shots.config.ts phase12d
import { expect } from "@playwright/test";
import { button, logIn, scrollToTop, shot, test } from "./support";
import { ensurePlan } from "./seed";
import { openWeekMeals } from "../e2e/plan-navigation";

test("Swap — real choices, exclusion, stale save, retry and linked leftovers", async ({ page }) => {
  await logIn(page);
  const api = page.request;
  const post = async (path: string, data?: object) => {
    const response = await api.post(path, { data });
    expect(response.ok(), await response.text()).toBe(true);
  };
  await post("/api/people", { name: "Alex" });
  const [alex] = (await (await api.get("/api/household")).json()).people;
  const rule = (text: string) => post(`/api/people/${alex.id}/rules`, { text, kind: "allergy" });
  await rule("peanut");
  await post("/api/onboarding/complete");
  await api.put("/api/settings", { data: { maxCookMinutesWeekday: 30 } });
  const plan = await ensurePlan(api);
  async function add(title: string, ingredient: string, minutes: number) {
    await post("/api/save", { d: {
      title, url: `https://example.com/${title.replace(/\W+/g,"-")}`, ingredients: [`100 g ${ingredient}`, "100 g rice"],
      keywords: "Dinner, Main", total_time: `${minutes} minutes`, yield: "2",
    }, confirmed: true });
  }
  await add("Peanut noodles", "peanuts", 15);
  await add("Slow roast", "potatoes", 90);
  const open = async () => {
    await page.goto("/");
    await openWeekMeals(page);
    const meal = page.getByRole("listitem", { name: "Thursday dinner", exact: true });
    await meal.locator("button[aria-expanded]").first().click();
    await scrollToTop(meal);
    return meal;
  };
  const dialog = page.getByRole("dialog", { name: "Swap" });
  const choose = button(dialog, "Choose for me");
  const titles = ["Lentil & radish bowl", "Warm farro salad", "Chard on toast"];
  const sizes = [[375, "Phone-"], [390, ""], [780, "Notebook-"]] as const;
  const target = plan.days[3].meals.find((meal: { slot: string }) => meal.slot === "dinner");
  const endpoint = `/api/plan/meals/${target.id}/swap`;
  const cards = (await (await api.get("/api/library")).json()).cards;
  const unsafe = cards.find((card: { title: string }) => card.title === "Peanut noodles");
  for (const data of [{ cardId: unsafe.id }, { choice: `card:${unsafe.id}` }]) {
    expect((await api.post(endpoint, { data })).status()).toBe(409);
  }
  for (const [width, prefix] of sizes) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 844 });
    await button(await open(), "Swap").click();
    await expect(dialog).toContainText("No meals fit these rules.");
    await expect(choose).toHaveCount(0);
    await expect(button(dialog, "Something new")).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Recipe library" })).toBeVisible();
    await shot(page, `${prefix}swapEmpty.png`);
    await button(dialog, "Close").click();
  }
  for (const [width, prefix] of sizes) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 844 });
    const snap = (name: string) => shot(page, `${prefix}${name}.png`);
    const meal = await open();
    const swap = button(meal, "Swap");
    const route = "**/api/plan/meals/*/swap";
    let pause = true;
    let fail = false;
    let saves = 0;
    await page.route(route, async r => {
      if (r.request().method() === "POST") saves++;
      if (pause) await new Promise(resolve => setTimeout(resolve, 1200));
      if (fail) return r.fulfill({ status: 500, json: { error: "Failed to save" } });
      await r.continue();
    });
    await swap.click();
    await expect(dialog).toContainText("Loading recipes…");
    await snap("swapLoading");
    await expect(dialog).toContainText("Contains peanuts · Household allergy");
    await expect(dialog).toContainText("90 min · Weekday limit 30 min");
    pause = false;
    if (width === 375) {
      await button(dialog, "Close").click();
      for (const [index, food] of ["lentils", "farro", "chard"].entries()) await add(titles[index], food, 15 + index);
      await add("Sesame toast", "sesame", 10);
      await swap.click();
      const sesame = dialog.getByRole("button", { name: /Sesame toast/ });
      await expect(sesame).toBeVisible();
      await rule("sesame");
      await sesame.click();
      await expect(dialog).toContainText("Contains sesame · Household allergy");
      await expect(sesame).toHaveCount(0);
      await snap("swapStale");
      await button(dialog, "Close").click();
      await swap.click();
    }
    await expect(choose).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Peanut noodles/ })).toHaveCount(0);
    expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(await dialog.locator("button, a").evaluateAll(els => els.every(el => {
      const box = el.getBoundingClientRect();
      return box.width >= 43.9 && box.height >= 43.9;
    }))).toBe(true);
    await snap("swapList");
    const first = (await dialog.locator(".swap-title").first().textContent())!;
    pause = fail = true;
    const before = saves;
    await choose.click();
    await expect(dialog).toContainText("Finding another meal…");
    await expect(choose).toHaveCount(0);
    await snap("swapBusy");
    await expect(button(dialog, "Try again")).toBeVisible();
    expect(saves).toBe(before + 1);
    await snap("swapFailed");
    pause = fail = false;
    await button(dialog, "Try again").click();
    await expect(dialog).toHaveCount(0);
    await expect(meal.getByTestId("meal-title")).toHaveText(first);
    await expect(page.getByRole("listitem", { name: "Friday lunch", exact: true }).getByTestId("meal-title")).toHaveText(first);
    await expect(swap).toBeVisible();
    await scrollToTop(meal);
    await snap("Updated-meal");
    await page.unroute(route);
  }
  // Exercise the limit and a specific choice beyond the first page on the real endpoint.
  for (let n = 0; n < 21; n++) await add(`Garden plate ${n}`, "carrots", 20);
  for (let n = 0; n < 10; n++) await add(`Slow plate ${n}`, "onions", 60);
  await page.setViewportSize({ width: 375, height: 812 });
  const meal = await open();
  await button(meal, "Swap").click();
  await expect(dialog.locator(".swap-title")).toHaveCount(20);
  await expect(dialog.locator(".swap-exclusion")).toHaveCount(10);
  await expect(dialog).toContainText("3 more excluded");
  await button(dialog, "Show more").click();
  await expect(dialog.locator(".swap-title")).toHaveCount(23);
  const last = dialog.locator(".swap-title").last();
  const title = (await last.textContent())!;
  await last.click();
  await expect(meal.getByTestId("meal-title")).toHaveText(title);
});
