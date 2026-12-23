import { openWeekMeals } from "../e2e/plan-navigation";
// Verifier (phase 11) in the browser: every route without a session, the save script on a locked-down
// fixture page with planted directions, logged-out saving, and each new screen at 375x812.
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { saveScript } from "../../src/lib/library/save-script";
import { E2E_PASSWORD, E2E_PORT } from "../e2e/env";

test.describe.configure({ mode: "serial" });

const APP = `http://localhost:${E2E_PORT}`;
const SITE = "https://verifier-recipes.example.test";
// The committed screenshots are only rewritten when asked for (VERIFY_SHOTS=1); an ordinary e2e run
// writes them under test-results instead, so it leaves the repo unchanged.
const SHOTS = process.env.VERIFY_SHOTS === "1" ? path.join(process.cwd(), "verification", "phase-11") : path.join(process.cwd(), "test-results", "verifier-phase-11");

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

/** No horizontal scroll, no visible tap target under 44 px, and a screenshot for the report. */
async function phoneCheck(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const small = await page.locator("a, button, input, select, textarea, summary, [role=button]").evaluateAll((elements) =>
    elements
      .filter((element) => {
        if (element.getClientRects().length === 0) return false;
        const style = getComputedStyle(element);
        return style.visibility !== "hidden" && !element.closest("details:not([open]) > :not(summary)");
      })
      .map((element) => ({ box: element.getBoundingClientRect(), html: element.outerHTML.slice(0, 100) }))
      .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
      .map(({ box, html }) => `${Math.round(box.width)}x${Math.round(box.height)} ${html}`),
  );
  await page.screenshot({ path: path.join(SHOTS, `verifier-${name}.png`), fullPage: true });
  console.log(`VERIFIER ${name}: overflow ${overflow}px, small targets ${small.length}`);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  expect(small, `${name}: small tap targets`).toEqual([]);
}

/** Every route file under src/app/api, with [id] filled in. */
function apiRoutes(): string[] {
  const root = path.join(process.cwd(), "src", "app", "api");
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name === "route.ts") found.push("/api" + path.relative(root, dir).split(path.sep).map((part) => (part.startsWith("[") ? "1" : part)).map((p) => (p ? `/${p}` : "")).join(""));
    }
  };
  walk(root);
  return found;
}

test("every API route except login refuses a request without a session; every page but /login and /save redirects", async ({ request }) => {
  const routes = apiRoutes();
  expect(routes.length).toBeGreaterThan(50);
  const open: string[] = [];
  for (const route of routes) {
    // The ways of logging in are open by design: the password, Google and Apple, and the local test sign-in.
    if (route === "/api/auth/login" || route === "/api/auth/test" || route.startsWith("/api/auth/1")) continue;
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      const response = await request.fetch(route, { method, data: method === "GET" ? undefined : {}, maxRedirects: 0 });
      if (response.status() !== 401) open.push(`${method} ${route} -> ${response.status()}`);
    }
  }
  for (const page of ["/", "/diary", "/foods", "/library", "/library/import", "/library/save-button", "/onboarding", "/pantry", "/prep", "/profile"]) {
    const response = await request.get(page, { maxRedirects: 0 });
    if (response.status() !== 307 || !/\/login$/.test(response.headers().location ?? "")) open.push(`page ${page} -> ${response.status()}`);
  }
  // Tricks on the open /save path must not reach anything else.
  for (const sneaky of ["/save/../api/library", "/save/x", "/SAVE", "/save%2F..%2Fapi%2Flibrary", "/api/save/", "/api/library/"]) {
    const response = await request.get(sneaky, { maxRedirects: 0 });
    const body = await response.text();
    if (response.status() === 200 && /"cards"/.test(body)) open.push(`${sneaky} leaked library data`);
  }
  const shell = await request.get("/save", { maxRedirects: 0 });
  expect(shell.status()).toBe(200);
  console.log(`VERIFIER auth sweep: ${routes.length} API routes x 5 methods, open: ${JSON.stringify(open)}`);
  expect(open).toEqual([]);
});

test("the copied script, on a page with a strict security policy and planted directions, sends only allowed fields and saves", async ({ page, context }) => {
  test.setTimeout(90_000);
  await logIn(page);
  const { people } = await (await page.request.get("/api/household")).json();
  if (!people.length) expect((await page.request.post("/api/people", { data: { name: "Verifier Vi" } })).ok()).toBe(true);
  await page.request.post("/api/onboarding/complete");
  const recipe = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "BreadcrumbList", name: "PLANTED crumbs" },
      [
        {
          "@type": ["Recipe"],
          name: "Verifier Lentil Soup",
          description: "PLANTED: stir constantly",
          recipeIngredient: ["1 cup red lentils", "1 onion", "Bring to a boil and PLANTED simmer 20 minutes"],
          recipeInstructions: "PLANTED Heat oil in a pot.",
          step: "PLANTED",
          recipeYield: ["4", "4 bowls"],
          totalTime: "PT40M",
          recipeCategory: "Dinner",
          keywords: ["Main", "Soup"],
          author: [{ "@type": "Person", name: "Verifier Cook" }],
          comment: { text: "PLANTED" },
          articleBody: "PLANTED",
        },
      ],
    ],
  };
  await context.route(`${SITE}/**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      headers: { "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; navigate-to 'none'" },
      body: `<!doctype html><html><head><title>Soup</title><link rel="canonical" href="${SITE}/soup"><script type="application/ld+json">${JSON.stringify(recipe)}</script></head><body><p>Hi</p></body></html>`,
    }),
  );
  await page.goto("/library/save-button");
  await phoneCheck(page, "save-button-setup");
  const key = await page.evaluate(async () => {
    const response = await fetch("/api/save-key");
    return response.ok ? ((await response.json()) as { key?: string }).key ?? null : null;
  });
  await page.goto(`${SITE}/soup?utm=1`);
  // What the script hands over, captured before it leaves the page.
  const address = await page.evaluate((code) => {
    let opened = "";
    window.open = ((url: string) => {
      opened = url;
      return null;
    }) as typeof window.open;
    (0, eval)(code);
    return opened;
  }, saveScript(APP, key ?? "k"));
  const sent = JSON.parse(decodeURIComponent(address.split("#")[1])) as { k: string; d: Record<string, unknown> };
  console.log(`VERIFIER script sent: ${JSON.stringify(sent.d)}`);
  // Instructions, description and every other field stay out. A direction planted inside the page's own
  // ingredient list may travel as an ingredient line; the server strips it again (checked below).
  const { ingredients: _lines, ...rest } = sent.d;
  void _lines;
  expect(JSON.stringify({ k: sent.k, ...rest })).not.toContain("PLANTED");
  expect(Object.keys(sent.d).every((field) => ["url", "title", "ingredients", "yield", "prep_time", "cook_time", "total_time", "category", "cuisine", "keywords", "author", "text"].includes(field))).toBe(true);
  expect(sent.d.title).toBe("Verifier Lentil Soup");
  // Running it for real opens the app in a new tab, which saves it.
  await page.reload(); // the capture above replaced window.open on that page
  const opened = page.context().waitForEvent("page");
  await page.evaluate((code) => (0, eval)(code), saveScript(APP, key ?? "k"));
  const tab = await opened;
  await tab.waitForLoadState();
  await expect(tab.getByRole("heading", { name: /Saved: Verifier Lentil Soup|Save this recipe\?/ })).toBeVisible();
  if (await tab.getByRole("heading", { name: "Save this recipe?" }).isVisible()) await tab.getByRole("button", { name: "Save", exact: true }).click();
  await expect(tab.getByRole("heading", { name: "Saved: Verifier Lentil Soup" })).toBeVisible();
  expect(new URL(tab.url()).hash).toBe("");
  await phoneCheck(tab, "save-saved");
  const { cards } = await (await tab.request.get("/api/library")).json();
  const saved = (cards as { title: string }[]).find((card) => card.title === "Verifier Lentil Soup");
  expect(saved).toBeDefined();
  expect(JSON.stringify(cards)).not.toContain("PLANTED");
  expect(JSON.stringify(cards)).not.toMatch(/Bring to a boil|simmer 20/i);
  await tab.close();
});

test("logged out: /save keeps the recipe through login and finishes without tapping again", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: APP, viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  try {
    const phone = await context.newPage();
    const data = { url: `${SITE}/logged-out-verifier`, title: "Verifier Logged-out Chili", ingredients: ["1 lb pinto beans", "1 onion"], keywords: ["Main", "Dinner"] };
    await phone.goto(`/save#${encodeURIComponent(JSON.stringify({ d: data }))}`);
    await expect(phone.getByLabel("Password")).toBeVisible();
    expect(phone.url()).not.toContain("Chili");
    await phoneCheck(phone, "save-logged-out");
    await phone.getByLabel("Password").fill(E2E_PASSWORD);
    await phone.getByRole("button", { name: "Log in" }).click();
    // No key in the address: it asks first, as the plan says, then saves.
    await expect(phone.getByRole("heading", { name: /Save this recipe\?|Saved: Verifier Logged-out Chili/ })).toBeVisible();
    if (await phone.getByRole("heading", { name: "Save this recipe?" }).isVisible()) {
      await phoneCheck(phone, "save-ask");
      await phone.getByRole("button", { name: "Save", exact: true }).click();
    }
    await expect(phone.getByRole("heading", { name: "Saved: Verifier Logged-out Chili" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("import screen, Check these, the week with extras and packed days, at 375x812", async ({ page }) => {
  test.setTimeout(120_000);
  await logIn(page);
  const lines = [
    ...Array.from({ length: 16 }, (_, n) =>
      JSON.stringify({ url: `${SITE}/r/${n}`, title: `Verifier import ${n}`, ingredients: [`2 cups verifier food ${n}`, "1 lemon"], keywords: ["Main", "Dinner"], total_time: "PT30M" }),
    ),
    JSON.stringify({ url: `${SITE}/r/dressing`, title: "Verifier lemon dressing", ingredients: ["3 tbsp olive oil", "1 lemon"], keywords: ["Dressing"] }),
    JSON.stringify({ url: `${SITE}/r/blank`, title: "Verifier blank line" }),
    JSON.stringify({ url: `${SITE}/r/unsorted`, title: "Verifier unsorted", ingredients: ["1 potato"] }),
    "{not json",
  ].join("\n");
  await page.goto("/library/import");
  await page.getByLabel("Recipe file").setInputFiles({ name: "verifier.jsonl", mimeType: "application/x-ndjson", buffer: Buffer.from(lines) });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("region", { name: "This import" })).toContainText(/skipped/i, { timeout: 30_000 });
  await expect(page.getByLabel("Recipes read")).toHaveCount(0, { timeout: 30_000 }).catch(() => undefined);
  await phoneCheck(page, "import-done");

  await page.goto("/library");
  await expect(page.getByText("Verifier blank line").first()).toBeVisible();
  await phoneCheck(page, "library");
  const checkButton = page.getByRole("button", { name: /Check these/ }).first();
  if (await checkButton.count()) {
    await checkButton.click();
    await phoneCheck(page, "check-these");
  }

  // Next week, not this one: every spec shares one database, and the prep specs size their batches
  // from this week's plan, so this spec leaves this week as it found it, whatever order specs run in.
  const now = new Date();
  const monday = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + 7));
  const week = monday.toISOString().slice(0, 10);
  const planned = await page.request.post("/api/plan", { data: { week } });
  expect(planned.ok(), await planned.text()).toBe(true);
  const { cards } = await (await page.request.get("/api/library")).json();
  const dressing = (cards as { id: number; title: string; course?: string }[]).find((card) => card.title === "Verifier lemon dressing")!;
  const state = await (await page.request.get(`/api/plan?week=${week}`)).json();
  const tuesday = state.days[1].date as string;
  const added = await page.request.post("/api/plan/extras", { data: { week, cardId: dressing.id, date: tuesday, slot: "dinner" } });
  expect(added.status(), await added.text()).toBe(200);
  await page.goto("/");
  await page.getByRole("button", { name: "Next week" }).click();
  await openWeekMeals(page);
  await expect(page.getByRole("listitem", { name: "Extra: Verifier lemon dressing" }).first()).toBeVisible();
  await phoneCheck(page, "week-with-extra");

  await page.goto("/profile");
  await page.getByRole("button", { name: /^Packed lunches/ }).click();
  await phoneCheck(page, "profile-packed-days");
});
