import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "./env";
import { goTo } from "./nav";

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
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

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const cards = (page: Page) => page.getByRole("list", { name: "Recipes" }).locator(":scope > li");
const card = (page: Page, title: string) => cards(page).filter({ hasText: title });

async function emptyLibrary(page: Page) {
  const { cards: saved } = await (await page.request.get("/api/library")).json();
  for (const entry of saved as { id: number }[]) await page.request.delete(`/api/library/${entry.id}`);
}

// Food matches stay saved after cards are deleted, so this file uses ingredients the
// Foods tests don't, and its name sorts after theirs.

test("the library page and API routes need a session", async ({ request }) => {
  for (const [method, url] of [
    ["GET", "/api/library"],
    ["POST", "/api/library"],
    ["PUT", "/api/library/1"],
    ["DELETE", "/api/library/1"],
    ["POST", "/api/library/1/read"],
    ["POST", "/api/library/1/nutrition"],
  ]) {
    const response = await request.fetch(url, { method, data: { links: "https://example.com/x" }, maxRedirects: 0 });
    expect(response.status(), `${method} ${url}`).toBe(401);
  }
  expect((await request.get("/library", { maxRedirects: 0 })).status()).toBe(307);
});

test("add links, read the cards, search, edit and delete", async ({ page }) => {
  await logIn(page);
  await emptyLibrary(page);
  await goTo(page, "Library");
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await expect(page.getByText("Your library is empty")).toBeVisible();
  await checkPhoneLayout(page, "library-1-empty");

  await button(page, "Add recipes by link").click();
  await page.getByLabel("Add recipes by link").fill(
    [
      "https://recipes.example.com/lentil-apple-salad",
      "https://blog.example.com/banana-oat-bowl",
      "https://youtu.be/fixtureVid3",
      "https://blog.example.com/a-page-that-is-not-there-with-a-very-long-address-to-wrap",
      "http://localhost/admin",
    ].join("\n"),
  );
  await button(page, "Add to library").click();
  const results = page.getByRole("list", { name: "Added links" });
  await expect(results).toContainText("Saved as a blank card");
  await expect(results).toContainText("Not added: http://localhost/admin");
  // Only the refused link stays in the box.
  await expect(page.getByLabel("Add recipes by link")).toHaveValue("http://localhost/admin");
  await button(page, "Back to Library").click();
  await expect(cards(page)).toHaveCount(4);
  await expect(card(page, "Lentil Apple Salad")).toContainText("25 min · French · Lunch");
  await expect(card(page, "Black Bean Tacos")).toContainText("Fixture Kitchen");
  await checkPhoneLayout(page, "library-2-list");

  const salad = card(page, "Lentil Apple Salad");
  await salad.getByRole("button", { name: /^Lentil Apple Salad/ }).click();
  await expect(page.getByRole("link", { name: "Open the recipe" })).toHaveAttribute(
    "href",
    "https://recipes.example.com/lentil-apple-salad",
  );
  await expect(page.getByRole("list", { name: "Ingredients" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.locator(".record-view")).toContainText("Per serving");
  await expect(page.locator(".record-view")).toContainText("Not counted: lemon.");
  await checkPhoneLayout(page, "library-3-card");

  await button(page, "Back to Library").click();
  // Search and filters.
  await page.getByLabel("Search").fill("yogurt");
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, "Banana Oat Bowl")).toBeVisible();
  await page.getByLabel("Search").fill("");
  await button(page, "Meal · Cuisine · Time").click();
  await page.getByLabel("From").selectOption("youtube");
  await expect(cards(page)).toHaveCount(1);
  await page.getByLabel("From").selectOption("");
  await page.getByLabel("Cuisine").selectOption("French");
  await expect(cards(page)).toHaveCount(1);
  await page.getByLabel("Cuisine").selectOption("");

  // Fill in the blank card.
  const blank = card(page, "Recipe from blog.example.com");
  await blank.getByRole("button", { name: /^Recipe from/ }).click();
  await expect(page.locator(".record-view")).toContainText("Couldn't read this link");
  await checkPhoneLayout(page, "library-4-blank");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const editing = page.locator(".record-view form");
  await editing.getByLabel("Title").fill("Garlic Rice");
  await button(page, "Ingredients for one serving").click();
  await button(page, "Add ingredient").click();
  await editing.getByLabel("Ingredient 1 name").fill("white rice");
  const amount = editing.getByLabel("Ingredient 1 amount");
  await amount.fill("1,2.5");
  await button(page, "Save card").click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await amount.fill("100,0");
  await editing.getByLabel("Ingredient 1 unit").selectOption("g");
  await button(page, "Back to card").click();
  await button(page, "Dinner").click();
  await editing.getByLabel("Total minutes").fill("25");
  await editing.getByLabel("Your note").fill("Preheat the pan. Fry for 5 minutes.");
  await button(page, "Save card").click();
  await expect(page.getByRole("alert").filter({ hasText: "cooking steps" })).toBeVisible();
  await editing.getByLabel("Your note").fill("Good with eggs.");
  await checkPhoneLayout(page, "library-5-edit");
  await button(page, "Save card").click();

  await expect(page.getByRole("heading", { name: "Garlic Rice" })).toBeVisible();
  await button(page, "Back to Library").click();
  const rice = card(page, "Garlic Rice");
  await expect(rice).toContainText("25 min · Dinner · 365 kcal");
  await page.reload();
  await expect(rice).toContainText("25 min · Dinner · 365 kcal");
  await rice.getByRole("button", { name: /^Garlic Rice/ }).click();
  await expect(page.locator(".record-view")).toContainText("Note: Good with eggs.");
  await expect(page.locator(".record-view")).not.toContainText("Couldn't read this link");

  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Tap again to delete" }).click();
  await expect(cards(page)).toHaveCount(3);

  await emptyLibrary(page);
});
