// Phase 11 in the browser: the save button. The script runs on fixture pages written here and
// served on a made-up address, then hands the recipe to the app's /save page.
import path from "node:path";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { saveScript } from "../../src/lib/library/save-script";
import { E2E_OWNER, E2E_PORT } from "./env";

test.describe.configure({ mode: "serial" });

const APP = `http://localhost:${E2E_PORT}`;
const SITE = "https://fixture-kitchen.example.test";

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

async function checkPhoneLayout(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page.locator("a, button, input, select, textarea, summary").evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0 && !element.closest("details:not([open]) > :not(summary)"))
      .map((element) => ({ box: element.getBoundingClientRect(), text: element.outerHTML.slice(0, 120) }))
      .filter(({ box }) => box.width < 43.9 || box.height < 43.9)
      .map(({ text }) => text),
  );
  expect(small, `${name}: small tap targets`).toEqual([]);
  if (process.env.SCREENSHOTS_DIR) {
    await page.screenshot({ path: path.join(process.env.SCREENSHOTS_DIR, `${name}.png`), scale: "css", fullPage: true });
  }
}

const recipe = (name: string) => ({
  "@context": "https://schema.org",
  "@type": "Recipe",
  name,
  description: "PLANTED description of the dish",
  recipeIngredient: ["1 lb chicken thighs", "2 cups white rice", "Step 1: PLANTED toss everything", "1 cup peas"],
  recipeInstructions: [{ "@type": "HowToStep", text: "PLANTED simmer for twenty minutes" }],
  recipeYield: "4 servings",
  prepTime: "PT10M",
  cookTime: "PT20M",
  totalTime: "PT30M",
  recipeCategory: ["Dinner", "PLANTED. Then bake it all"],
  recipeCuisine: "American",
  keywords: "Main, Weeknight Meals, Preheat the oven until PLANTED",
  author: { "@type": "Person", name: "Fixture Cook" },
  nutrition: { "@type": "NutritionInformation", calories: "PLANTED" },
  video: { description: "PLANTED" },
});

const ld = (data: unknown, body = "") =>
  `<!doctype html><html><head><title>A fixture page</title>` +
  `<script type="application/ld+json">${JSON.stringify(data)}</script></head><body><h1>Fixture</h1>${body}</body></html>`;

const PAGES: Record<string, { html: string; headers?: Record<string, string> }> = {
  "/plain": { html: ld(recipe("Plain Chicken Rice")) },
  "/graph": {
    html: ld({ "@context": "https://schema.org", "@graph": [{ "@type": "WebSite", name: "Fixture" }, recipe("Graph Chicken Rice")] }),
  },
  "/array": { html: ld([{ "@type": "Organization", name: "Fixture" }, { ...recipe("Array Chicken Rice"), "@type": ["Recipe", "NewsArticle"] }]) },
  "/locked-down": {
    html: ld(recipe("Locked Down Chicken Rice")),
    headers: { "Content-Security-Policy": "default-src 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; img-src 'none'" },
  },
  "/no-data": {
    html:
      `<!doctype html><html><head><title>Grandma's flatbread</title></head><body>` +
      `<div id="list"><p>2 cups flour</p><p>1 tsp. salt</p><p>Whisk everything together and fry until golden.</p></div>` +
      `<p>A story about a kitchen.</p></body></html>`,
  },
};

async function serveSite(context: BrowserContext) {
  await context.route(`${SITE}/**`, (route) => {
    const fixture = PAGES[new URL(route.request().url()).pathname];
    return fixture
      ? route.fulfill({ status: 200, contentType: "text/html", headers: fixture.headers, body: fixture.html })
      : route.fulfill({ status: 404, body: "Not found" });
  });
}

/** Runs the script the way a bookmark does, and gives the tab it opens. */
async function tapSaveButton(page: Page, script: string): Promise<Page> {
  const opened = page.context().waitForEvent("page");
  await page.evaluate(script);
  const tab = await opened;
  await tab.waitForLoadState();
  return tab;
}

async function emptyLibrary(page: Page) {
  const { cards } = await (await page.request.get("/api/library")).json();
  for (const entry of cards as { id: number }[]) await page.request.delete(`/api/library/${entry.id}`);
}

const titles = async (page: Page) =>
  ((await (await page.request.get("/api/library")).json()).cards as { title: string }[]).map((card) => card.title);

/** The script from the setup page's own copy button, as a person would get it. */
async function copiedScript(page: Page): Promise<string> {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: APP });
  await page.goto("/library/save-button");
  await page.getByRole("button", { name: /^Mac or PC/ }).click();
  await page.getByRole("button", { name: "Copy the bookmark for a computer", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copied." })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^javascript:/);
  return decodeURIComponent(copied.replace(/^javascript:/, ""));
}

const keyIn = (script: string) => script.match(/k:"([^"]+)"/)![1];
const fragment = (value: unknown) => `#${encodeURIComponent(JSON.stringify(value))}`;

test("the save API needs a session, and the /save shell holds nothing", async ({ request }) => {
  for (const [method, url] of [
    ["POST", "/api/save"],
    ["POST", "/api/save/undo"],
    ["POST", "/api/save-key"],
    ["GET", "/api/import"],
    ["POST", "/api/import"],
    ["POST", "/api/plan/extras"],
    ["DELETE", "/api/plan/extras/1"],
    ["POST", "/api/plan/extras/1/made"],
    ["POST", "/api/plan/extras/1/eaten"],
    ["POST", "/api/plan/meals/1/new"],
  ]) {
    const response = await request.fetch(url, { method, data: method === "GET" ? undefined : {}, maxRedirects: 0 });
    expect(response.status(), `${method} ${url}`).toBe(401);
  }
  expect((await request.get("/library/save-button", { maxRedirects: 0 })).status()).toBe(307);
  expect((await request.get("/library/import", { maxRedirects: 0 })).status()).toBe(307);
  expect((await request.get("/save", { maxRedirects: 0 })).status()).toBe(200);
});

for (const where of ["plain", "graph", "array"]) {
  test(`the script sends only the allowed fields: Recipe data ${where}`, async ({ page, context }) => {
    await serveSite(context);
    await page.goto(`${SITE}/${where}`);
    const address = await page.evaluate((code) => {
      let opened = "";
      window.open = ((url: string) => {
        opened = url;
        return null;
      }) as typeof window.open;
      (0, eval)(code);
      return opened;
    }, saveScript(APP, "test-key"));
    expect(address.startsWith(`${APP}/save#`)).toBe(true);
    const sent = JSON.parse(decodeURIComponent(address.split("#")[1]));
    expect(Object.keys(sent).sort()).toEqual(["d", "k"]);
    expect(sent.k).toBe("test-key");
    expect(Object.keys(sent.d).sort()).toEqual(
      ["url", "title", "ingredients", "yield", "prep_time", "cook_time", "total_time", "category", "cuisine", "keywords", "author"].sort(),
    );
    expect(sent.d).toMatchObject({
      url: `${SITE}/${where}`,
      ingredients: ["1 lb chicken thighs", "2 cups white rice", "1 cup peas"],
      yield: "4 servings",
      prep_time: "PT10M",
      cook_time: "PT20M",
      total_time: "PT30M",
      category: ["Dinner"],
      cuisine: ["American"],
      keywords: ["Main", "Weeknight Meals"],
      author: "Fixture Cook",
    });
    expect(JSON.stringify(sent)).not.toContain("PLANTED");
  });
}

test("set up the button, copy it, save a recipe with it, undo, and save it again", async ({ page, context }) => {
  test.setTimeout(90_000);
  await logIn(page);
  // So this file also runs on its own, on a new database.
  const { people } = await (await page.request.get("/api/household")).json();
  if (!people.length) expect((await page.request.post("/api/people", { data: { name: "Saving Sal" } })).ok()).toBe(true);
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  await emptyLibrary(page);
  await serveSite(context);

  const script = await copiedScript(page);
  for (const [row, section, label] of [
    [/^iPhone and iPad.*Shortcut/, "iPhone and iPad", "Copy the Shortcut script"],
    [/^iPhone and iPad.*bookmark/, "iPhone and iPad", "Copy the bookmark"],
    [/^Mac or PC/, "Mac or PC", "Copy the bookmark for a computer"],
    [/^Android Chrome/, "Android Chrome", "Copy the bookmark for Android"],
  ] as const) {
    await page.getByRole("button", { name: "Set up the save button" }).click();
    await page.getByRole("button", { name: row }).click();
    await expect(page.getByRole("heading", { name: section, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: label, exact: true })).toBeVisible();
  }
  await checkPhoneLayout(page, "save-1-setup");

  await page.goto(`${SITE}/plain`);
  let tab = await tapSaveButton(page, script);
  await expect(tab.getByRole("heading", { name: "Saved: Plain Chicken Rice" })).toBeVisible();
  await expect(tab.getByText("3 ingredients · Dinner")).toBeVisible();
  // What came in the address is gone from it.
  expect(new URL(tab.url()).hash).toBe("");
  await checkPhoneLayout(tab, "save-2-saved");
  expect(await titles(tab)).toEqual(["Plain Chicken Rice"]);

  await tab.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(tab.getByRole("heading", { name: "Save undone" })).toBeVisible();
  expect(await titles(tab)).toEqual([]);
  await tab.close();

  tab = await tapSaveButton(page, script);
  await expect(tab.getByRole("heading", { name: "Saved: Plain Chicken Rice" })).toBeVisible();
  await tab.close();
  tab = await tapSaveButton(page, script);
  await expect(tab.getByRole("heading", { name: "Already saved" })).toBeVisible();
  await expect(tab.getByText("Plain Chicken Rice")).toBeVisible();
  await checkPhoneLayout(tab, "save-3-already");
  expect(await titles(tab)).toEqual(["Plain Chicken Rice"]);
  await tab.close();

  // A page whose security policy blocks requests to other sites.
  await page.goto(`${SITE}/locked-down`);
  const blocked = await page.evaluate((app) => fetch(`${app}/api/save`, { mode: "no-cors" }).then(() => "sent", () => "blocked"), APP);
  expect(blocked).toBe("blocked");
  tab = await tapSaveButton(page, script);
  await expect(tab.getByRole("heading", { name: "Saved: Locked Down Chicken Rice" })).toBeVisible();
  await tab.close();

  await emptyLibrary(page);
});

test("a page with no Recipe data: the selected ingredient list, or what to do", async ({ page, context }) => {
  await logIn(page);
  await emptyLibrary(page);
  await serveSite(context);
  const script = await copiedScript(page);

  await page.goto(`${SITE}/no-data`);
  let tab = await tapSaveButton(page, script);
  await expect(tab.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
  await expect(tab.getByText("Select the ingredient list on the page")).toBeVisible();
  await checkPhoneLayout(tab, "save-4-nothing");
  expect(await titles(tab)).toEqual([]);
  await tab.close();

  await page.evaluate(() => getSelection()!.selectAllChildren(document.querySelector("#list")!));
  tab = await tapSaveButton(page, script);
  await expect(tab.getByRole("heading", { name: "Saved: Grandma's flatbread" })).toBeVisible();
  const { cards } = await (await tab.request.get("/api/library")).json();
  expect(cards).toHaveLength(1);
  expect(cards[0].ingredients).toHaveLength(2);
  expect(JSON.stringify(cards)).not.toContain("Whisk");
  await tab.close();

  await emptyLibrary(page);
});

test("without the right key it asks first, and bad data is refused", async ({ page }) => {
  await logIn(page);
  await emptyLibrary(page);
  const data = { url: `${SITE}/asked`, title: "Asked-for Soup", ingredients: ["2 carrots", "1 onion"], keywords: ["Main", "Dinner"] };

  for (const k of [undefined, "not-the-key"]) {
    await page.goto(`/save${fragment({ k, d: data })}`);
    await expect(page.getByRole("heading", { name: "Save this recipe?" })).toBeVisible();
    expect(await titles(page)).toEqual([]);
    if (k === undefined) {
      await checkPhoneLayout(page, "save-5-ask");
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Not saved" })).toBeVisible();
    } else {
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Saved: Asked-for Soup" })).toBeVisible();
    }
    await page.goto("/library");
  }
  expect(await titles(page)).toEqual(["Asked-for Soup"]);

  const script = await copiedScript(page);
  const k = keyIn(script);
  for (const bad of [{ url: "ftp://files.example.test/soup", title: "Soup" }, { ...data, url: `${SITE}/big`, ingredients: Array.from({ length: 90 }, () => "x".repeat(250)) }]) {
    await page.goto(`/save${fragment({ k, d: bad })}`);
    await expect(page.getByRole("heading", { name: "Not saved" })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
    await page.goto("/library");
  }
  expect(await titles(page)).toEqual(["Asked-for Soup"]);

  await emptyLibrary(page);
});

test("saving while logged out finishes after logging in", async ({ page, browser }) => {
  await logIn(page);
  await emptyLibrary(page);
  const k = keyIn(await copiedScript(page));

  const context = await browser.newContext({ baseURL: APP, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  try {
    const phone = await context.newPage();
    const data = { url: `${SITE}/logged-out`, title: "Logged-out Stew", ingredients: ["2 carrots", "1 lb lentils"], keywords: ["Main", "Dinner"] };
    await phone.goto(`/save${fragment({ k, d: data })}`);
    await expect(phone.getByLabel("Email")).toBeVisible();
    expect(await titles(page)).toEqual([]);
    await phone.getByLabel("Email").fill(E2E_OWNER);
    await phone.getByRole("button", { name: "Sign in for testing" }).click();
    await expect(phone.getByRole("heading", { name: "Saved: Logged-out Stew" })).toBeVisible();
    expect(await titles(page)).toEqual(["Logged-out Stew"]);
  } finally {
    await context.close();
  }

  await emptyLibrary(page);
});
