// Logging a packaged food by its barcode, and the micronutrients that come with it.
import { expect, test } from "@playwright/test";
import { E2E_OWNER } from "./env";

test("the barcode routes need a session", async ({ request }) => {
  for (const url of ["/api/intake/barcode", "/api/intake/barcode/lookup", "/api/foods/details"]) {
    const response = await request.post(url, { data: {}, maxRedirects: 0 });
    expect(response.status(), url).toBe(401);
  }
});

test("look up a barcode, choose how much, and see it in the diary", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  expect((await page.request.post("/api/people", { data: { name: "Scan Sam" } })).ok()).toBe(true);
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);

  await page.goto("/diary");
  await page.getByRole("button", { name: "Scan Sam" }).click();
  await page.getByRole("button", { name: "Scan a barcode" }).click();
  await page.getByLabel("Or type the number under it").fill("4006381333931");
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByText("isn't in the USDA database")).toBeVisible();

  await page.getByLabel("Or type the number under it").fill("036000291452");
  await page.getByRole("button", { name: "Look up" }).click();
  await expect(page.getByText("Example oat bar (Sample Foods)")).toBeVisible();
  await expect(page.getByTestId("scan-amount")).toHaveText("40 g · 160 kcal");
  for (const [typed, message] of [["1,2.5", /one comma/], ["-2", /negative/], ["word", /as a number/]] as const) {
    const quantity = page.getByLabel("How many");
    await quantity.fill(typed);
    await page.getByRole("button", { name: "Add to notes" }).click();
    await expect(quantity).toBeFocused();
    await expect(quantity).toHaveAccessibleDescription(message);
    await expect(quantity).toHaveValue(typed);
  }
  await page.getByLabel("How many").fill("2,0");
  await expect(page.getByTestId("scan-amount")).toHaveText("80 g · 320 kcal");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Add to notes" }).click();

  const entry = page.getByRole("listitem", { name: "Example oat bar (Sample Foods)" });
  await expect(entry).toContainText("Scanned");
  await expect(entry).toContainText("320 kcal");
  await page.getByText("Micronutrients", { exact: true }).click();
  await expect(page.locator('dl[aria-label="Micronutrients"]')).toContainText("200 mg");

  // The (i) says where the numbers come from. Here they are examples, and it says that.
  const note = page.getByRole("note").filter({ hasText: "FoodData Central" });
  await expect(note).toHaveCount(0);
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  await entry.getByRole("button").click();
  await page.getByRole("button", { name: "Where these numbers come from" }).click();
  await expect(note).toContainText("these are example values");
});
