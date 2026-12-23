import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { shelfPhoto } from "../fixtures/photos";
import { E2E_OWNER } from "./env";
import { goTo } from "./nav";

// One pantry, filled and then edited. The tests run in order and empty it at the end.
test.describe.configure({ mode: "serial" });

const SENTENCE = "3 carrots, bunch of kale, 1 lb ground turkey, cumin";

async function openPantry(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  await goTo(page, "Pantry");
  await expect(page.getByRole("heading", { name: "Pantry", exact: true })).toBeVisible();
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
const review = (page: Page) => page.getByRole("list", { name: "Items to save" }).getByRole("listitem");
const group = (page: Page, name: string) => page.getByRole("list", { name, exact: true }).getByRole("listitem");
const saved = async (page: Page) =>
  (await (await page.request.get("/api/pantry")).json()).items as Record<string, unknown>[];

const photos = (...seeds: number[]) =>
  seeds.map((seed) => ({ name: `shelf-${seed}.png`, mimeType: "image/png", buffer: shelfPhoto(seed, 400, 300) }));

/** Chooses photos, reads them and returns the server's answer. */
async function readPhotos(page: Page, ...seeds: number[]) {
  await page.getByLabel("Photos").setInputFiles(photos(...seeds));
  const response = page.waitForResponse("**/api/pantry/parse");
  await button(page, seeds.length > 1 ? "Read photos" : "Read photo").click();
  return (await response).json();
}

async function empty(page: Page) {
  for (const item of await saved(page)) await page.request.delete(`/api/pantry/${item.id}`);
}

test("the pantry page and API routes need a session", async ({ request }) => {
  for (const url of ["/api/pantry", "/api/pantry/1", "/api/pantry/parse"]) {
    for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
      const response = await request.fetch(url, { method, data: { text: "kale" }, maxRedirects: 0 });
      expect(response.status(), `${method} ${url}`).toBe(401);
    }
  }
  expect((await request.get("/pantry", { maxRedirects: 0 })).status()).toBe(307);
});

test("typed list: review, cancel saves nothing, then save", async ({ page }) => {
  await openPantry(page);
  await empty(page);
  await page.reload();
  await button(page, "Add food").click();

  await page.getByLabel("What do you have?").fill(SENTENCE);
  await checkPhoneLayout(page, "pantry-1-type");
  await button(page, "Read items").click();

  await expect(page.getByRole("heading", { name: "Check before saving" })).toBeVisible();
  await expect(review(page)).toHaveCount(4);
  await expect(review(page).nth(0)).toContainText("carrots");
  await expect(review(page).nth(0)).toContainText("× 3");
  await expect(review(page).nth(1)).toContainText("1 bunch");
  await expect(review(page).nth(2)).toContainText("1 lb");
  await expect(review(page).nth(3)).toContainText("Staple · In");
  await expect(review(page).filter({ hasText: "Use by" })).toHaveCount(4);
  await checkPhoneLayout(page, "pantry-2-review");

  await button(page, "Cancel").click();
  await expect(page.getByRole("dialog", { name: "Add food" })).toBeVisible();
  expect(await saved(page)).toEqual([]);
  // The typed text is still there to adjust.
  await expect(page.getByLabel("What do you have?")).toHaveValue(SENTENCE);

  await button(page, "Read items").click();
  await button(page, "Save 4 items").click();
  await button(page, "Edit item").click();
  await expect(group(page, "Produce")).toHaveCount(2);
  await expect(group(page, "Meat & seafood")).toContainText("ground turkey");
  await expect(group(page, "Spices & seasonings")).toContainText("cumin");
  // Within a category, the earliest use-by date comes first.
  await expect(group(page, "Produce").nth(0)).toContainText("kale");
  await expect(group(page, "Produce").nth(1)).toContainText("carrots");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await checkPhoneLayout(page, "pantry-3-list");

  await page.reload();
  await button(page, "Edit item").click();
  await expect(group(page, "Produce")).toHaveCount(2);
  expect((await saved(page)).find((item) => item.name === "cumin")).toMatchObject({ kind: "staple", source: "typed" });

  await page.getByRole("link", { name: "Déjeuner", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  // 12b keeps the pantry shortcut on the empty week even after stocking up.
  await expect(page.getByRole("link", { name: "Fill your pantry" })).toHaveAttribute("href", "/pantry");
});

test("photo: an editable list, and a repeat upload makes no new AI call", async ({ page }) => {
  await openPantry(page);
  await empty(page);
  await page.reload();
  await button(page, "Add food").click();
  await button(page, "Photo").click();

  const first = await readPhotos(page, 1);
  expect(first).toMatchObject({ source: "photo", cached: false });
  await expect(review(page)).toHaveCount(4);

  await button(page, "Edit eggs").click();
  await page.getByLabel("Name").fill("brown eggs");
  await page.getByLabel("Amount").fill("12");
  // The weight estimate follows the amount.
  await expect(page.getByLabel("Weight in grams")).toHaveValue("600");
  await page.getByLabel("Use by").fill("2030-01-15");
  await checkPhoneLayout(page, "pantry-4-photo-review-edit");
  await button(page, "Close brown eggs").click();
  await button(page, "Remove baby spinach").click();
  await expect(review(page)).toHaveCount(3);
  expect(await saved(page)).toEqual([]);
  await button(page, "Save 3 items").click();
  await button(page, "Edit item").click();

  await expect(group(page, "Dairy & eggs").filter({ hasText: "brown eggs" })).toContainText("× 12");
  const items = await saved(page);
  expect(items.map((item) => item.name).sort()).toEqual(["brown eggs", "greek yogurt", "olive oil"]);
  expect(items.find((item) => item.name === "brown eggs")).toMatchObject({
    qty: 12,
    grams: 600,
    useBy: "2030-01-15",
    source: "photo",
  });

  await button(page, "Pantry").click();
  await button(page, "Add food").click();
  await button(page, "Photo").click();
  const again = await readPhotos(page, 1);
  expect(again.cached).toBe(true);
  await button(page, "Cancel").click();

  const three = await readPhotos(page, 2, 3, 4);
  expect(three.cached).toBe(false);
  await button(page, "Cancel").click();
  expect((await readPhotos(page, 4, 3, 2)).cached).toBe(true);
  await button(page, "Cancel").click();
  expect(await saved(page)).toHaveLength(3);
});

test("adds by hand, edits, changes stock and deletes", async ({ page }) => {
  await openPantry(page);
  await empty(page);
  await page.reload();
  await button(page, "Add food").click();
  await button(page, "By hand").click();

  await button(page, "Add item").click();
  // The message sits under the Name field, which takes focus.
  await expect(page.getByRole("alert").filter({ hasText: "Enter a name" })).toBeVisible();
  await expect(page.getByLabel("Name")).toBeFocused();

  const longName = "Extraordinarilylongheirloomvegetablenamewithnospaces";
  await page.getByLabel("Name").fill(longName);
  await page.getByLabel("Use by").fill("2030-05-01");
  await checkPhoneLayout(page, "pantry-5-by-hand");
  await button(page, "Add item").click();
  await expect(page.getByText(`Added ${longName}.`)).toBeVisible();

  await page.getByLabel("Name").fill("leeks");
  await page.getByLabel("Amount").fill("2");
  await page.getByLabel("Unit").selectOption("lb");
  await expect(page.getByLabel("Weight in grams")).toHaveValue("907.2");
  await page.getByLabel("Use by").fill("2030-02-01");
  await button(page, "Add item").click();
  await expect(page.getByText("Added leeks.")).toBeVisible();

  await page.getByLabel("Name").fill("turmeric");
  await page.getByLabel("Category").selectOption("spices");
  await expect(button(page, "Staple")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Add item").click();
  await expect(page.getByText("Added turmeric.")).toBeVisible();
  await button(page, "Close").click();
  await button(page, "Staples").click();
  const stock = page.getByRole("group", { name: "Stock of turmeric" });
  await stock.getByRole("button", { name: "Low" }).click();
  await expect(stock.getByRole("button", { name: "Low" })).toHaveAttribute("aria-pressed", "true");
  await button(page, "Edit").click();
  await expect(group(page, "Spices & seasonings")).toContainText("Staple · Low");
  await expect(group(page, "Produce")).toHaveCount(2);
  await expect(group(page, "Produce").nth(0)).toContainText("leeks");

  // Editing: a later date moves the item below the other one.
  await page.getByRole("button", { name: /^leeks/ }).click();
  await page.getByLabel("Use by").fill("2031-01-01");
  await page.getByLabel("Amount").fill("3");
  await checkPhoneLayout(page, "pantry-6-edit");
  await button(page, "Save changes").click();
  await button(page, "Edit item").click();
  await expect(group(page, "Produce").nth(1)).toContainText("leeks");
  await expect(group(page, "Produce").nth(1)).toContainText("3 lb");

  await page.reload();
  await button(page, "Edit item").click();
  await expect(group(page, "Produce").nth(1)).toContainText("Use by Jan 1, 2031");
  await expect(group(page, "Spices & seasonings")).toContainText("Staple · Low");

  await page.getByRole("button", { name: /^leeks/ }).click();
  await button(page, "Delete").click();
  expect(await saved(page)).toHaveLength(3);
  await button(page, "Tap again to delete").click();
  await button(page, "Edit item").click();
  await expect(group(page, "Produce")).toHaveCount(1);
  await page.reload();
  await button(page, "Edit item").click();
  await expect(group(page, "Produce")).toHaveCount(1);
});

test("a failed reading shows an error and can be retried; bad uploads are refused", async ({ page }) => {
  let fail = true;
  await page.route("**/api/pantry/parse", (route) =>
    fail
      ? route.fulfill({ status: 502, json: { error: "The AI service could not be reached. Please try again." } })
      : route.continue(),
  );
  await openPantry(page);
  await button(page, "Add food").click();
  await button(page, "Type").click();
  await page.getByLabel("What do you have?").fill("2 zucchini");
  await button(page, "Read items").click();
  await expect(page.getByRole("alert").filter({ hasText: "could not be reached" })).toBeVisible();
  await checkPhoneLayout(page, "pantry-7-error");
  fail = false;
  await button(page, "Try again").click();
  await expect(review(page)).toHaveCount(1);

  // A retried save also leaves the review, so the items can't be saved twice.
  let failSave = true;
  await page.route("**/api/pantry", (route) =>
    failSave && route.request().method() === "POST"
      ? route.fulfill({ status: 500, json: { error: "Something went wrong. Please try again." } })
      : route.continue(),
  );
  await button(page, "Save 1 item").click();
  await expect(page.getByRole("alert").filter({ hasText: "Something went wrong" })).toBeVisible();
  failSave = false;
  await button(page, "Try again").click();
  await expect(page.getByRole("heading", { name: "Check before saving" })).toHaveCount(0);
  expect((await saved(page)).filter((item) => item.name === "zucchini")).toHaveLength(1);

  // Cancelling after a failed save drops the retry too.
  failSave = true;
  await button(page, "Add food").click();
  await button(page, "Type").click();
  await page.getByLabel("What do you have?").fill("2 zucchini");
  await button(page, "Read items").click();
  await button(page, "Save 1 item").click();
  await expect(page.getByRole("alert").filter({ hasText: "Something went wrong" })).toBeVisible();
  await button(page, "Cancel").click();
  await expect(button(page, "Try again")).toHaveCount(0);
  expect((await saved(page)).filter((item) => item.name === "zucchini")).toHaveLength(1);

  // A file that is not an image never leaves the phone.
  await button(page, "Photo").click();
  await page.getByLabel("Photos").setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("hi") });
  await button(page, "Read photo").click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't read notes.jpg" })).toBeVisible();

  // And the server checks for itself.
  const refused = await page.request.post("/api/pantry/parse", {
    multipart: { photos: { name: "x.png", mimeType: "image/png", buffer: Buffer.from("<svg/>") } },
  });
  expect(refused.status()).toBe(400);
  const huge = await page.request.post("/api/pantry/parse", {
    multipart: { photos: { name: "x.png", mimeType: "image/png", buffer: Buffer.alloc(4_300_000) } },
  });
  expect(huge.status()).toBe(413);
  expect((await page.request.post("/api/pantry/parse", { data: { text: "kale" } })).status()).toBe(400);
  expect((await page.request.post("/api/pantry", { data: { source: "typed", items: [] } })).status()).toBe(400);
  expect((await page.request.patch("/api/pantry/999999", { data: { name: "x" } })).status()).toBe(404);
  expect((await page.request.delete("/api/pantry/abc")).status()).toBe(400);
  await empty(page);
});
