// Verifier (phase 2): the pantry screens at 375x812, the review flow, photos through the
// real browser upload, editing and deleting, sorting, errors, auth on the new routes, and
// the reported phase-1 "Try again" bug on the Profile screen.
// Works whatever earlier spec files left in the database.
// VERIFIER_SCREENSHOTS=verification/phase-2 saves the screens.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { shelfPhoto } from "../fixtures/photos";
import { E2E_OWNER } from "../e2e/env";

test.describe.configure({ mode: "serial" });

async function phoneLayout(page: Page, name: string) {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, [role=button]")
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => ({ box: element.getBoundingClientRect(), html: element.outerHTML.slice(0, 100) }))
        .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
        .map(({ box, html }) => `${Math.round(box.width)}x${Math.round(box.height)} ${html}`),
    );
  expect(small, `${name}: tap targets under 44px`).toEqual([]);
  if (process.env.VERIFIER_SCREENSHOTS) {
    await page.screenshot({
      path: path.join(process.env.VERIFIER_SCREENSHOTS, `verifier-${name}.png`),
      scale: "css",
      fullPage: true,
    });
  }
}

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const reviewRows = (page: Page) => page.getByRole("list", { name: "Items to save" }).getByRole("listitem");
const group = (page: Page, name: string) => page.getByRole("list", { name, exact: true }).getByRole("listitem");
type Item = { id: number; name: string; category: string; kind: string; qty: number | null; useBy: string | null; source: string; status: string };
const saved = async (page: Page) => (await (await page.request.get("/api/pantry")).json()).items as Item[];
async function emptyPantry(page: Page) {
  for (const item of await saved(page)) await page.request.delete(`/api/pantry/${item.id}`);
}
// Larger than the 1600 px limit, so the phone-side shrinking runs.
const bigPhotos = (...seeds: number[]) =>
  seeds.map((seed) => ({ name: `v-shelf-${seed}.png`, mimeType: "image/png", buffer: shelfPhoto(seed + 40, 2000, 1500) }));

test("no session: pantry page and every pantry API route and method are blocked", async ({ request }) => {
  for (const url of ["/api/pantry", "/api/pantry/parse", "/api/pantry/1", "/api/pantry/abc"]) {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      const response = await request.fetch(url, { method, data: method === "GET" ? undefined : { source: "manual" } });
      expect(response.status(), `${method} ${url}`).toBe(401);
      expect(await response.text()).not.toMatch(/carrot|cumin|items/);
    }
  }
  for (const url of ["/pantry", "/pantry?x=1"]) {
    expect((await request.get(url, { maxRedirects: 0 })).status(), url).toBe(307);
    expect((await request.get(url, { maxRedirects: 0, headers: { RSC: "1" } })).status(), `${url} RSC`).toBe(307);
  }
  const forged = await request.get("/api/pantry", { headers: { Cookie: "session=forged.value" } });
  expect(forged.status()).toBe(401);
});

test("typed list: review, cancel saves nothing, repeat is cached, save groups and sorts", async ({ page }) => {
  await logIn(page);
  await emptyPantry(page);
  await page.goto("/pantry");
  await expect(page.getByText("Your pantry is empty.")).toBeVisible();
  await phoneLayout(page, "pantry-empty");

  const sentence = "3 carrots, bunch of kale, 1 lb ground turkey, cumin";
  await button(page, "Add food").click();
  await page.getByLabel("What do you have?").fill(sentence);
  const first = page.waitForResponse("**/api/pantry/parse");
  await button(page, "Read items").click();
  expect(await (await first).json()).toMatchObject({ source: "typed" });
  await expect(reviewRows(page)).toHaveCount(4);
  await expect(reviewRows(page).nth(3)).toContainText(/cumin/i);
  await phoneLayout(page, "pantry-review-typed");

  await button(page, "Cancel").click();
  expect(await saved(page)).toEqual([]);
  await page.reload();
  expect(await saved(page)).toEqual([]);

  await button(page, "Add food").click();
  await page.getByLabel("What do you have?").fill(sentence.toUpperCase());
  const again = page.waitForResponse("**/api/pantry/parse");
  await button(page, "Read items").click();
  expect((await (await again).json()).cached).toBe(true);
  await button(page, "Save 4 items").click();
  await button(page, "Edit item").click();
  await expect(group(page, "Produce")).toHaveCount(2);
  const items = await saved(page);
  expect(items.map((i) => [i.name, i.kind, i.source]).sort()).toEqual([
    ["carrots", "tracked", "typed"],
    ["cumin", "staple", "typed"],
    ["ground turkey", "tracked", "typed"],
    ["kale", "tracked", "typed"],
  ]);
  // Staples show In / Low / Out.
  await button(page, "Pantry").click();
  await button(page, "Staples").click();
  await expect(page.getByRole("group", { name: "Stock of cumin" }).getByRole("button")).toHaveCount(3);
  await page.getByRole("group", { name: "Stock of cumin" }).getByRole("button", { name: "Low" }).click();
  await expect.poll(async () => (await saved(page)).find((i) => i.name === "cumin")?.status).toBe("low");
  await phoneLayout(page, "pantry-list");
});

test("items sort by use-by date within each group, and the API list is sorted", async ({ page }) => {
  await logIn(page);
  const make = (name: string, useBy: string | null) => ({
    name, category: "produce", kind: "tracked", qty: 1, unit: "item", grams: 100, status: "in", useBy,
  });
  const response = await page.request.post("/api/pantry", {
    data: { source: "manual", items: [make("v-late", "2031-03-01"), make("v-none", null), make("v-early", "2026-12-11"), make("v-mid", "2028-06-01")] },
  });
  expect(response.status()).toBe(200);
  const dates = (await saved(page)).map((i) => i.useBy);
  const dated = dates.filter(Boolean) as string[];
  expect(dated).toEqual([...dated].sort());
  expect(dates.slice(dated.length).every((d) => d === null)).toBe(true);

  await page.goto("/pantry");
  await button(page, "Edit item").click();
  const names = await group(page, "Produce").evaluateAll((rows) => rows.map((row) => row.querySelector("span")?.firstChild?.textContent));
  const mine = names.filter((n) => n?.startsWith("v-"));
  expect(mine).toEqual(["v-early", "v-mid", "v-late", "v-none"]);
});

test("photos: 3 large photos make one shrunk upload, an editable list, and a repeat is cached", async ({ page }) => {
  await logIn(page);
  await emptyPantry(page);
  await page.goto("/pantry");
  await button(page, "Add food").click();
  await button(page, "Photo").click();
  await page.getByLabel("Photos").setInputFiles(bigPhotos(1, 2, 3));
  let uploads = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/pantry/parse")) uploads++;
  });
  const first = page.waitForResponse("**/api/pantry/parse");
  await button(page, "Read photos").click();
  const answer = await (await first).json();
  expect(answer).toMatchObject({ source: "photo", cached: false });
  expect(uploads).toBe(1);
  await expect(reviewRows(page)).toHaveCount(4);
  await phoneLayout(page, "pantry-review-photo");

  await button(page, "Edit greek yogurt").click();
  await page.getByLabel("Name").fill("skyr");
  await page.getByLabel("Use by").fill("2030-02-02");
  await phoneLayout(page, "pantry-review-photo-edit");
  await button(page, "Close skyr").click();
  await button(page, "Remove eggs").click();
  await expect(reviewRows(page)).toHaveCount(3);
  expect(await saved(page)).toEqual([]);
  await button(page, "Save 3 items").click();
  await button(page, "Edit item").click();
  await expect(group(page, "Dairy & eggs").filter({ hasText: "skyr" })).toHaveCount(1);
  const items = await saved(page);
  expect(items.map((i) => i.name).sort()).toEqual(["baby spinach", "olive oil", "skyr"]);
  expect(items.find((i) => i.name === "skyr")).toMatchObject({ useBy: "2030-02-02", source: "photo" });

  // The same photos again, in another order: answered from the cache.
  await button(page, "Pantry").click();
  await button(page, "Add food").click();
  await button(page, "Photo").click();
  await page.getByLabel("Photos").setInputFiles(bigPhotos(3, 1, 2));
  const again = page.waitForResponse("**/api/pantry/parse");
  await button(page, "Read photos").click();
  expect((await (await again).json()).cached).toBe(true);
  await button(page, "Cancel").click();
  expect(await saved(page)).toHaveLength(3);
});

test("by hand, edit and delete through the UI", async ({ page }) => {
  await logIn(page);
  await page.goto("/pantry");
  await button(page, "Add food").click();
  await button(page, "By hand").click();
  await page.getByLabel("Name").fill("v-parsnips");
  await page.getByLabel("Amount").fill("4");
  await page.getByLabel("Use by").fill("2026-12-30");
  await phoneLayout(page, "pantry-by-hand");
  await button(page, "Add item").click();
  await expect(page.getByRole("status").filter({ hasText: "Added v-parsnips." })).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("");
  const added = (await saved(page)).filter((i) => i.name === "v-parsnips");
  expect(added).toHaveLength(1);
  expect(added[0]).toMatchObject({ qty: 4, useBy: "2026-12-30", source: "manual" });

  await button(page, "Close").click();
  await button(page, "Edit item").click();
  await page.getByRole("button", { name: /v-parsnips/ }).click();
  await page.getByLabel("Name").fill("v-golden parsnips");
  await page.getByLabel("Amount").fill("6");
  await phoneLayout(page, "pantry-edit");
  await button(page, "Save changes").click();
  await button(page, "Edit item").click();
  await expect(page.getByRole("button", { name: /v-golden parsnips/ })).toBeVisible();
  const edited = (await saved(page)).find((i) => i.id === added[0].id);
  expect(edited).toMatchObject({ name: "v-golden parsnips", qty: 6 });
  await page.reload();
  await button(page, "Edit item").click();
  await expect(page.getByRole("button", { name: /v-golden parsnips/ })).toBeVisible();

  await page.getByRole("button", { name: /v-golden parsnips/ }).click();
  await button(page, "Delete").click();
  await button(page, "Tap again to delete").click();
  await button(page, "Edit item").click();
  await expect(page.getByRole("button", { name: /v-golden parsnips/ })).toHaveCount(0);
  expect((await saved(page)).some((i) => i.id === added[0].id)).toBe(false);
});

test("a failed read shows a clear error at phone size, and Try again recovers", async ({ page }) => {
  await logIn(page);
  await page.goto("/pantry");
  const before = await saved(page);
  let fail = true;
  await page.route("**/api/pantry/parse", (route) =>
    fail
      ? route.fulfill({ status: 502, json: { error: "The AI returned an answer the app could not use. Please try again." } })
      : route.continue(),
  );
  await button(page, "Add food").click();
  if (!(await page.getByLabel("What do you have?").isVisible())) await button(page, "Type").click();
  await page.getByLabel("What do you have?").fill("2 onions, oregano");
  await button(page, "Read items").click();
  await expect(page.getByRole("alert").filter({ hasText: "could not use" })).toBeVisible();
  await phoneLayout(page, "pantry-error");
  fail = false;
  await button(page, "Try again").click();
  await expect(reviewRows(page)).toHaveCount(2);
  await button(page, "Cancel").click();
  expect((await saved(page)).length).toBe(before.length);
});

test("phase 1 regression: after a successful Try again, Add person clears the box and adds the person once", async ({ page }) => {
  await logIn(page);
  const name = `Retry Person ${Date.now() % 100000}`;
  const people = async () =>
    ((await (await page.request.get("/api/household")).json()).people as { id: number; name: string }[]).filter(
      (p) => p.name === name,
    );
  try {
    await page.goto("/profile");
    await button(page, "Add a person").click();
    let aborted = false;
    await page.route("**/api/people", (route) => {
      if (!aborted && route.request().method() === "POST") {
        aborted = true;
        return route.abort("connectionreset");
      }
      return route.continue();
    });
    const box = page.getByLabel("Add a person");
    const add = page.locator("form").filter({ has: box }).getByRole("button", { name: "Add", exact: true });
    await box.fill(name);
    await add.click();
    await expect(page.getByRole("alert").filter({ hasText: "Couldn't reach the app" })).toBeVisible();
    await button(page, "Try again").click();
    await expect(page.getByRole("alert").filter({ hasText: "Couldn't reach the app" })).toHaveCount(0);
    await expect.poll(async () => (await people()).length).toBe(1);
    // A successful retry must finish the action, as a first-time success does.
    await expect.soft(box, "name box should be cleared after the retry succeeded").toHaveValue("");
    // The natural next tap must not add the same person again.
    if ((await box.inputValue()) !== "") {
      await add.click();
      await page.waitForLoadState("networkidle");
    }
    expect((await people()).length, "the person was added more than once").toBe(1);
  } finally {
    for (const person of await people()) await page.request.delete(`/api/people/${person.id}`);
  }
});
