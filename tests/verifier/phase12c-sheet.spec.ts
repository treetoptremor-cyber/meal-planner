// Phone verification. Set VERIFY_12C_SHOTS=1 to retain the evidence in verification/phase-12c.
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import type { PlanState } from "@/lib/plan/types";
import { E2E_PASSWORD } from "../e2e/env";

const week = "2035-03-05";

async function capture(page: Page, state: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const small = await page.getByRole("dialog").locator("input:visible, button:visible, select:visible, summary:visible").evaluateAll(nodes =>
    nodes.filter(node => {
      const box = node.getBoundingClientRect();
      return box.height < 43.99 || box.width < 43.99;
    }).map(node => node.outerHTML.slice(0, 120)));
  expect(small).toEqual([]);
  if (process.env.VERIFY_12C_SHOTS === "1") {
    await page.screenshot({ path: path.join("verification/phase-12c", "verifier-" + state + ".png"), scale: "css", animations: "disabled" });
  }
}

test("portion sheet keeps exact drafts, accepts decimal commas and returns focus to the first error", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
  const api = page.request;
  const name = "Verifier Sal";
  expect((await api.post("/api/people", { data: { name } })).ok()).toBe(true);
  const { people } = await (await api.get("/api/household")).json();
  const person = people.find((entry: { name: string }) => entry.name === name);
  try {
    await api.post("/api/onboarding/complete");
    const generated = await api.post("/api/plan", { data: { week } });
    expect(generated.ok()).toBe(true);
    const plan: PlanState = await generated.json();
    const lunch = plan.days[0].meals.find(m => m.slot === "lunch")!;
    const patch = "/api/plan/meals/" + lunch.id + "/portion";
    await page.clock.setFixedTime(new Date(week + "T12:00:00"));
    await page.goto("/today");
    const row = page.getByRole("listitem", { name: "Monday lunch" });
    const sheet = page.getByRole("dialog", { name: "Portion size" });
    const amount = sheet.getByLabel("Amount per person");
    const unit = sheet.getByLabel("Portion unit");
    const save = sheet.getByRole("button", { name: "Save portion" });
    await row.locator(".meal-head").click();
    await row.getByRole("button", { name: "Portion size" }).click();
    await expect(amount).toHaveValue("");
    // Review item 9: in US units the sheet starts on ounces, so grams are chosen first.
    await expect(unit).toHaveValue("oz");
    await unit.selectOption("g");
    await amount.fill("300.1234");
    for (let i = 0; i < 4; i++) {
      await unit.selectOption("oz");
      await expect(amount).toHaveValue("10.587");
      await unit.selectOption("g");
      await expect(amount).toHaveValue("300.1234");
    }
    await amount.fill("1,2.5");
    await save.click();
    await expect(amount).toHaveValue("1,2.5");
    await expect(amount).toHaveAttribute("aria-invalid", "true");
    await expect(sheet.locator(".field-error[role=alert]").first()).toBeVisible();
    await expect.soft(amount).toBeFocused({ timeout: 750 });
    await capture(page, "mixed-separators");
    const submissions: unknown[] = [];
    await page.route("**" + patch, route => {
      submissions.push(route.request().postDataJSON());
      return route.fulfill({ status: 503, json: { error: "The test interrupted this save." } });
    });
    await sheet.locator("summary").click();
    await sheet.getByLabel("Grams per serving").fill("250,5");
    await sheet.getByLabel("Cups per serving").fill("2,5");
    await amount.fill("300,5");
    await save.click();
    await expect.soft.poll(() => submissions.length, { timeout: 1500 }).toBe(1);
    await expect(amount).toHaveValue("300,5");
    await capture(page, "decimal-comma");
    expect.soft(submissions[0]).toMatchObject({ amount: 300.5, unit: "g", measured: { grams: 250.5, cups: 2.5 } });
    const stored: PlanState = await (await api.get("/api/plan?week=" + week)).json();
    expect(stored.days[0].meals.find(m => m.id === lunch.id)?.portion?.current).toBeNull();

    // Use the generated plan with only the cup source substituted to exercise the estimate notice.
    lunch.portion!.cup = { grams: 123.4567, source: "estimated" };
    await page.route("**/api/plan?week=" + week, route => route.fulfill({ json: plan }));
    await page.reload();
    await row.locator(".meal-head").click();
    await row.getByRole("button", { name: "Portion size" }).click();
    await unit.selectOption("cup");
    await amount.fill("1.5");
    await expect(sheet.getByText(/Estimated at 123\.457 g per cup/)).toBeVisible();
    await capture(page, "estimated");
  } finally {
    await api.delete("/api/people/" + person.id);
  }
});
