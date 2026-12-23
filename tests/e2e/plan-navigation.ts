import { expect, type Page } from "@playwright/test";

/** Open the week's detail at Monday, keeping all meal assertions scoped to their day. */
export async function openWeekMeals(page: Page) {
  const days = page.getByRole("list", { name: "Dinners this week" });
  await expect(days.getByRole("listitem")).toHaveCount(7);
  const monday = days.getByRole("button", { name: /^Monday,/ });
  if (await monday.getAttribute("aria-expanded") !== "true") await monday.click();
  await days.getByRole("button", { name: "View meals & notes" }).click();
  await expect(page.getByRole("heading", { name: "Meals & notes" })).toBeVisible();
}

export async function finishReview(page: Page) {
  await expect(page.getByRole("link", { name: "Save my week" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("listitem", { name: / (breakfast|lunch|dinner)$/ })).toHaveCount(3);
  await page.getByRole("link", { name: "Save my week" }).click();
  await returnFromShopping(page);
}

export async function returnFromShopping(page: Page) {
  await page.getByRole("link", { name: "This Week", exact: true }).click();
  await openWeekMeals(page);
}
