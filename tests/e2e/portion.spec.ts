import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "./env";
import type { PlanState } from "@/lib/plan/types";

const week = "2032-02-02";

async function capture(page: Page, state: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const tiny = await page.locator('[role="dialog"] :is(input,button,select,summary)').evaluateAll((controls) =>
    controls.filter((c) => c.getClientRects().length && (c.getBoundingClientRect().width < 43.9 || c.getBoundingClientRect().height < 43.9))
      .map((c) => c.outerHTML.slice(0, 130)),
  );
  expect(tiny).toEqual([]);
  if (process.env.PORTION_SHOTS) {
    await page.screenshot({ path: path.join(process.env.PORTION_SHOTS, state + ".png"), scale: "css", animations: "disabled" });
  }
}

test("edit a lunch portion, retry the same draft, and undo a nutrition correction", async ({ page }) => {
  test.setTimeout(90_000);
  const api = page.request;
  expect((await api.patch("/api/plan/meals/1/portion", { data: { action: "remove" } })).status()).toBe(401);
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  const person = "Portion Pat";
  expect((await api.post("/api/people", { data: { name: person } })).ok()).toBe(true);
  const { people } = await (await api.get("/api/household")).json();
  const added = people.find((p: { name: string }) => p.name === person);
  try {
    await api.post("/api/onboarding/complete");
    const response = await api.post("/api/plan", { data: { week } });
    expect(response.ok()).toBe(true);
    const before = (await response.json()) as PlanState;
    const lunch = before.days[0].meals[1];
    const url = `/api/plan/meals/${lunch.id}/portion`;
    expect(lunch.kind).toBe("idea");
    expect((await api.patch(url, { data: { action: "set", amount: 6000, unit: "g" } })).status()).toBe(400);
    await page.clock.setFixedTime(new Date(week + "T12:00:00"));
    await page.goto("/today");
    const row = page.getByRole("listitem", { name: "Monday lunch" });
    const dialog = page.getByRole("dialog", { name: "Portion size" });
    const amount = dialog.getByLabel("Amount per person");
    const unit = dialog.getByLabel("Portion unit");
    const save = dialog.getByRole("button", { name: "Save portion" });
    const open = () => row.getByRole("button", { name: "Portion size" }).click();
    await row.locator(".meal-head").click();
    await open();
    await expect(amount).toHaveValue("");
    // The household is on US units, so the sheet starts on ounces. These steps work from grams.
    await expect(unit).toHaveValue("oz");
    await unit.selectOption("g");
    await capture(page, "portion");
    for (const value of ["", "0", "-1", "1,2.5", "6000"]) {
      await amount.fill(value);
      await save.click();
      await expect(amount).toHaveAttribute("aria-invalid", "true");
      await expect(amount).toBeFocused();
      await expect(dialog.locator(".field-error").first()).toBeVisible();
      if (value === "0" || value === "6000") await capture(page, value === "0" ? "portionInvalid" : "portionRange");
    }
    await amount.fill("300.123");
    await unit.selectOption("oz");
    await expect(amount).toHaveValue("10.587");
    await unit.selectOption("g");
    await expect(amount).toHaveValue("300.123");
    await unit.selectOption("oz");
    await amount.fill("10.5");
    await capture(page, "portionOz");
    await unit.selectOption("g");
    await expect(amount).toHaveValue("297.67");
    if (!lunch.portion?.cup) {
      await unit.selectOption("cup");
      await expect(dialog.getByText(/No cup weight/)).toBeVisible();
      await save.click();
      await expect(amount).toHaveValue("10.5");
      await capture(page, "portionUnknown");
      await unit.selectOption("oz");
      await expect(amount).toHaveValue("10.5");
    }
    await dialog.locator("summary").click();
    const grams = dialog.getByLabel("Grams per serving");
    const cups = dialog.getByLabel("Cups per serving");
    await grams.fill("25,0.0");
    await cups.fill("-2");
    await save.click();
    await expect(grams).toBeFocused();
    await expect(grams).toHaveValue("25,0.0");
    await expect(grams).toHaveAttribute("aria-invalid", "true");
    await expect(cups).toHaveAttribute("aria-invalid", "true");
    await grams.fill("250,0");
    await save.click();
    await expect(cups).toBeFocused();
    await expect(cups).toHaveValue("-2");
    await cups.fill("2,0");
    await unit.selectOption("cup");
    await amount.fill("2,4");
    await expect(dialog.getByText(/Measured at 125 g per cup/)).toBeVisible();
    await capture(page, "portionCup");
    await dialog.locator("summary").click();
    await unit.selectOption("g");
    await expect(amount).toHaveValue("300");
    const bodies: string[] = [];
    let release!: () => void;
    const slow = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**" + url, async (route) => {
      bodies.push(route.request().postData()!);
      if (bodies.length > 1) return route.continue();
      await slow;
      return route.fulfill({ status: 503, json: { error: "Couldn’t save this portion." } });
    });
    await save.click();
    await expect(dialog.getByRole("button", { name: "Saving…" })).toBeDisabled();
    await capture(page, "portionSaving");
    release();
    await expect(dialog.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(amount).toHaveValue("300");
    await expect(row.getByText(/Portion ·/)).toHaveCount(0);
    await capture(page, "portionError");
    await dialog.getByRole("button", { name: "Try again" }).click();
    await expect(dialog).toBeHidden();
    expect(bodies[0]).toEqual(bodies[1]);
    await expect(row.getByText("Portion · 300 g")).toBeVisible();
    const state = async () => (await (await api.get(`/api/plan?week=${week}`)).json()) as PlanState;
    const after = await state();
    expect(after.days[0].meals[1].ingredients[0].grams).toBeCloseTo(lunch.ingredients[0].grams! * 1.2);
    expect(after.shopping).not.toEqual(before.shopping);
    await capture(page, "portionSaved");
    await page.goto("/");
    const days = page.getByRole("list", { name: "Dinners this week" });
    const monday = days.getByRole("button", { name: /^Monday,/ });
    if (await monday.getAttribute("aria-expanded") !== "true") await monday.click();
    await expect(days.getByText("Portion · 300 g")).toBeVisible();
    await capture(page, "portionWeek");
    await page.goto("/today");
    await row.locator(".meal-head").click();
    await open();
    await expect(amount).toHaveValue("300");
    await dialog.getByRole("button", { name: "Remove portion" }).click();
    await expect(dialog).toBeHidden();
    await expect(row.getByText(/Portion ·/)).toHaveCount(0);
    await capture(page, "portionRemoved");
    await row.getByRole("button", { name: "Cooked", exact: true }).click();
    await page.getByRole("button", { name: "Confirm cooked" }).click();
    await expect(row.getByRole("button", { name: "Undo cooking" })).toBeVisible();
    await open();
    await expect(dialog.getByText(/Only nutrition changes/)).toBeVisible();
    await capture(page, "portionEaten");
    await unit.selectOption("g");
    await amount.fill("200");
    await save.click();
    await expect(row.getByText("Portion · 200 g")).toBeVisible();
    await capture(page, "portionAfter");
    await row.getByRole("button", { name: "Undo portion" }).click();
    await expect(row.getByText(/Portion ·/)).toHaveCount(0);
    await row.getByRole("button", { name: "Undo cooking" }).click();
    await expect(row.getByRole("button", { name: "Cooked", exact: true })).toBeVisible();
  } finally {
    await api.delete(`/api/people/${added.id}`);
  }
});
