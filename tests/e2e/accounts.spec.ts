// Accounts: two people on one app. The owner logs in with the password; Sam signs in through the
// local stand-in for Google. This needs sign-ups open and settings of its own, so it runs its own
// server with an empty database from the same build, and touches nothing the other specs share.
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import type { LibraryState } from "@/lib/library/types";
import type { PlanState } from "@/lib/plan/types";
import { mondayOf } from "@/lib/plan/week";
import { E2E_ENV, E2E_PASSWORD, E2E_PORT } from "./env";
import { openMenu } from "./nav";
import { openWeekMeals } from "./plan-navigation";

const PORT = E2E_PORT + 6;
const ORIGIN = `http://localhost:${PORT}`;
const PHONE = { width: 375, height: 812 };
const SPREAD = { width: 780, height: 844 };
const FIRST_DAY = 4;

test.describe.configure({ mode: "serial" });

let server: ChildProcess;
let log = "";
let ownerContext: BrowserContext;
let samContext: BrowserContext;
let owner: Page;
let sam: Page;
let samPerson: number;

const answers = () => fetch(`${ORIGIN}/login`).then((response) => response.ok).catch(() => false);
const today = () => {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
};
const week = mondayOf(today());
const planOf = async (page: Page): Promise<PlanState> => (await page.request.get(`/api/plan?week=${week}`)).json();
const libraryOf = async (page: Page): Promise<LibraryState> => (await page.request.get("/api/library")).json();
const cardNamed = async (page: Page, title: string) => (await libraryOf(page)).cards.find((card) => card.title === title)!;
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });

const newContext = (browser: Browser) =>
  browser.newContext({ baseURL: ORIGIN, viewport: PHONE, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

async function signInAs(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await button(page, "Sign in for testing").click();
}

async function post(page: Page, url: string, data?: unknown) {
  const response = await page.request.post(url, { data });
  expect(response.ok(), `${url}: ${response.status()} ${await response.text()}\n${log.slice(-2000)}`).toBe(true);
  return response;
}

/** No sideways scrolling, 44 px targets and nothing serious from axe. With ACCOUNTS_SHOTS set, a picture too. */
async function look(page: Page, name: string) {
  await expect(page.locator("#main")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name}: sideways scroll`).toBeLessThanOrEqual(0);
  const small = await page.locator("a, button, input, select, textarea").evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({ box: element.getBoundingClientRect(), text: element.outerHTML.slice(0, 120) }))
      .filter(({ box }) => box.width < 43.9 || box.height < 43.9)
      .map(({ text }) => text),
  );
  expect(small, `${name}: small tap targets`).toEqual([]);
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null))));
  const { violations } = await new AxeBuilder({ page }).analyze();
  const bad = violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical");
  expect(bad.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).slice(0, 4).join(" | ")}`), name).toEqual([]);
  const folder = process.env.ACCOUNTS_SHOTS;
  if (folder) await page.screenshot({ path: path.join(folder, `${name}.png`), scale: "css", animations: "disabled" });
}

/** `look` on a phone and on two pages, from the top each time. */
async function lookBothWays(page: Page, url: string, name: string, ready: () => Promise<void>) {
  for (const size of [PHONE, SPREAD]) {
    await page.setViewportSize(size);
    await page.goto(url);
    await ready();
    await look(page, `${name}-${size.width}x${size.height}`);
  }
  await page.setViewportSize(PHONE);
}

test.beforeAll(async ({ browser }) => {
  expect(await answers(), `something is already running on port ${PORT}`).toBe(false);
  server = spawn(process.execPath, [path.resolve("node_modules/next/dist/bin/next"), "start", "--port", `${PORT}`], {
    env: {
      ...process.env,
      ...E2E_ENV,
      NEXT_TELEMETRY_DISABLED: "1",
      SIGNUPS_OPEN: "1",
      ADMIN_EMAIL: "owner@example.test",
      // Made up. They only make the buttons show; nothing here goes to Google or Apple.
      GOOGLE_CLIENT_ID: "made-up-client",
      GOOGLE_CLIENT_SECRET: "made-up-secret",
      APPLE_CLIENT_ID: "made-up-service",
      APPLE_TEAM_ID: "made-up-team",
      APPLE_KEY_ID: "made-up-key",
      APPLE_PRIVATE_KEY: "made-up-private-key",
      AI_LIMIT_PERSON_FIRST_DAY: `${FIRST_DAY}`,
    },
  });
  server.stdout?.on("data", (data) => (log += data));
  server.stderr?.on("data", (data) => (log += data));
  await expect.poll(answers, { timeout: 30_000, message: "the server did not start" }).toBe(true);
  ownerContext = await newContext(browser);
  samContext = await newContext(browser);
  owner = await ownerContext.newPage();
  sam = await samContext.newPage();
});

test.afterAll(async () => {
  await ownerContext?.close();
  await samContext?.close();
  if (!server || server.exitCode !== null) return;
  const stopped = new Promise((resolve) => server.once("exit", resolve));
  server.kill();
  await stopped;
});

test("the sign-in page offers Google and Apple, and says what went wrong", async () => {
  await lookBothWays(sam, "/login", "login", async () => {
    await expect(sam.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
    await expect(sam.getByRole("link", { name: "Continue with Google" })).toBeVisible();
    await expect(sam.getByRole("link", { name: "Continue with Apple" })).toBeVisible();
    await expect(sam.getByLabel("Password")).toHaveCount(0);
  });
  const start = await sam.request.get("/api/auth/google", { maxRedirects: 0 });
  expect(start.status()).toBe(303);
  expect(new URL(start.headers().location).origin).toBe("https://accounts.google.com");

  for (const [error, text] of [
    ["oauth", "Sign-in didn't finish. Choose a sign-in method to try again."],
    ["provider", "That sign-in method isn't available here. Try another one below."],
    ["closed", "New accounts are closed. If you already have an account, use the method you signed up with."],
  ]) {
    await sam.goto(`/login?error=${error}`);
    await expect(sam.locator("#main").getByRole("alert")).toHaveText(text);
    await expect(sam.getByRole("link", { name: "Continue with Google" })).toBeVisible();
    await look(sam, `login-${error}-375x812`);
  }

  // A recipe on its way in is still finished after signing in, by either way in.
  await lookBothWays(sam, "/login?next=%2Fsave", "login-save", async () => {
    await expect(sam.getByRole("heading", { name: "Sign in to save your recipe" })).toBeVisible();
    await expect(sam.getByRole("link", { name: "Continue with Google" })).toHaveAttribute("href", "/api/auth/google?next=%2Fsave");
    await expect(sam.getByRole("link", { name: "Log in as the owner" })).toHaveAttribute("href", "/login?owner=1&next=%2Fsave");
  });
});

test("leaving for Google says so, and can be cancelled", async () => {
  await sam.goto("/login");
  // Stopped on the way out, so the page stays as it is on a slow connection.
  await sam.route("**/api/auth/google", (route) => route.abort("aborted"));
  await sam.getByRole("link", { name: "Continue with Google" }).click();
  await expect(sam.locator("#main").getByRole("status")).toHaveText("Opening Google…");
  await expect(sam.getByRole("link", { name: /^Continue with/ })).toHaveCount(0);
  await button(sam, "Cancel").click();
  await expect(sam.getByRole("link", { name: "Continue with Google" })).toBeVisible();
  await expect(sam).toHaveURL(`${ORIGIN}/login`);
  await sam.unroute("**/api/auth/google");
});

test("the owner's password has a page of its own", async () => {
  await sam.goto("/login");
  await sam.getByRole("link", { name: "Log in as the owner" }).click();
  await expect(sam.getByLabel("Password")).toBeVisible();
  await look(sam, "login-owner-375x812");
  await sam.getByLabel("Password").fill("not the password");
  await button(sam, "Log in").click();
  await expect(sam.locator("#main").getByRole("alert")).toHaveText("That password isn't right. Try again.");
  await expect(sam.getByLabel("Password")).toBeFocused();
  await sam.getByRole("link", { name: "Sign in with Google or Apple" }).click();
  await expect(sam.getByRole("link", { name: "Continue with Apple" })).toBeVisible();
});

test("the owner sets up a kitchen, a library and a week", async () => {
  await signInAs(owner, "owner@example.test");
  await expect(owner.getByRole("heading", { name: "Your week" })).toBeVisible();
  await post(owner, "/api/people", { name: "Basil" });
  await post(owner, "/api/onboarding/complete");
  await post(owner, "/api/pantry/basics", { have: ["salt"] });
  for (const [title, keywords, ingredients] of [
    ["Cumin bean pot", "Dinner, Main", ["200 g black beans", "2 tsp cumin", "1 tsp salt"]],
    ["Salted chickpea tray", "Dinner, Main", ["300 g chickpeas", "1 tsp salt", "200 g carrots"]],
    ["Lemon lentil bowl", "Dinner, Main", ["250 g lentils", "1 lemon", "100 g spinach"]],
    ["Mystery bake", "", ["200 g rice", "2 eggs"]],
  ] as const) {
    const d = { title, url: `https://recipes.example.test/${title.replace(/ /g, "-")}`, keywords, total_time: "20 minutes", yield: "2", ingredients };
    await post(owner, "/api/save", { confirmed: true, d });
  }
  expect((await cardNamed(owner, "Mystery bake")).check).toBeTruthy();
  await post(owner, "/api/plan", { week });
  expect((await planOf(owner)).planned).toBe(true);
});

test("someone new signs in to an app with nothing of the owner's in it", async () => {
  await signInAs(sam, "sam@example.test");
  await expect(sam).toHaveURL(`${ORIGIN}/`);
  await expect(sam.getByRole("link", { name: "Set up your household" })).toBeVisible();
  await look(sam, "new-account-home-375x812");
  const household = await (await post(sam, "/api/people", { name: "Sam" })).json();
  samPerson = household.people[0].id;
  await post(sam, "/api/onboarding/complete");

  const failed: string[] = [];
  sam.on("response", (response) => {
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
  });
  for (const size of [PHONE, SPREAD]) {
    await sam.setViewportSize(size);
    for (const url of ["/", "/today", "/pantry", "/shopping", "/library", "/prep", "/foods", "/notes", "/profile", "/onboarding", "/plan"]) {
      await sam.goto(url);
      await sam.waitForLoadState("networkidle");
      await expect(sam.locator("#main"), url).not.toBeEmpty();
      await expect(sam.getByText("Something went wrong"), url).toHaveCount(0);
      await expect(sam.getByText("Basil"), url).toHaveCount(0);
    }
  }
  expect(failed).toEqual([]);
  await sam.setViewportSize(PHONE);
  expect((await planOf(sam)).planned).toBe(false);
});

test("they answer the basics question and plan a week for themselves, and the owner's stays as it was", async () => {
  const before = { plan: await planOf(owner), pantry: await (await owner.request.get("/api/pantry")).json() };
  await sam.goto("/plan");
  const question = sam.getByRole("dialog", { name: "Which basics do you already have?" });
  await question.getByRole("button", { name: "olive oil" }).click();
  await question.getByRole("button", { name: "Add to pantry" }).click();
  await expect(question).toBeHidden();
  await button(sam, "Make the plan").click();
  await expect(sam.getByRole("link", { name: "Save my week" })).toBeVisible({ timeout: 60_000 });
  // A recipe the owner has yet to sort is the owner's to sort.
  await expect(button(sam, /Check these/)).toHaveCount(0);

  const plan = await planOf(sam);
  expect(plan.planned).toBe(true);
  const dinner = plan.days.flatMap((day) => day.meals).find((meal) => meal.slot === "dinner" && meal.kind === "idea")!;
  const swaps = await (await sam.request.get(`/api/plan/meals/${dinner.id}/swap`)).json();
  if (swaps.eligible.length) await post(sam, `/api/plan/meals/${dinner.id}/swap`, { choice: swaps.eligible[0].key });
  await sam.request.patch(`/api/plan/shopping/${plan.shopping[0].id}`, { data: { checked: true, today: today() } });

  // By id, the owner's meals and list aren't there for Sam.
  const theirs = before.plan.days.flatMap((day) => day.meals)[0];
  expect((await sam.request.patch(`/api/plan/meals/${theirs.id}/portion`, { data: { action: "remove" } })).status()).toBe(404);
  expect((await sam.request.get(`/api/plan/meals/${theirs.id}/swap`)).status()).toBe(404);
  expect((await sam.request.patch(`/api/plan/shopping/${before.plan.shopping[0].id}`, { data: { checked: true } })).status()).toBe(404);
  expect({ plan: await planOf(owner), pantry: await (await owner.request.get("/api/pantry")).json() }).toEqual(before);

  await owner.goto("/plan");
  await expect(button(owner, /Check these/)).toBeVisible();
});

test("they browse the shared library, and nothing in it offers to change it", async () => {
  const card = await cardNamed(sam, "Cumin bean pot");
  const mystery = await cardNamed(sam, "Mystery bake");
  const editing = /^(Edit|Delete|Read again|Read the link again|Add recipes by link|Add to library|Use the keywords|Use the AI's answer|Check these.*)$/;
  const adding = /Set up the save button|Import a file/;

  for (const size of [PHONE, SPREAD]) {
    await sam.setViewportSize(size);
    for (const url of ["/library", `/library?card=${card.id}`, `/library?edit=${card.id}`, `/library?card=${mystery.id}`]) {
      await sam.goto(url);
      await sam.waitForLoadState("networkidle");
      await expect(sam.getByText(url === "/library" ? "Cumin bean pot" : url.includes(`${mystery.id}`) ? "Mystery bake" : "Cumin bean pot").first(), url).toBeVisible();
      await expect(button(sam, editing), url).toHaveCount(0);
      await expect(sam.getByRole("link", { name: adding }), url).toHaveCount(0);
      await expect(sam.getByText("Check this one"), url).toHaveCount(0);
      await look(sam, `library${url.includes("edit") ? "-edit-link" : url.includes(`${mystery.id}`) ? "-unsorted" : url.includes("card") ? "-recipe" : ""}-${size.width}x${size.height}`);
    }
  }
  await sam.setViewportSize(PHONE);
  for (const url of ["/library/import", "/library/save-button"]) {
    await sam.goto(url);
    await expect(sam, url).toHaveURL(`${ORIGIN}/library`);
  }

  await button(sam, "Recipe library").click();
  const quick = sam.getByRole("dialog", { name: "Recipe library" });
  await expect(quick.getByText("Search recipes")).toBeVisible();
  await expect(quick.getByText("Cumin bean pot")).toBeVisible();
  await expect(quick.getByText("Check these")).toHaveCount(0);

  // The owner has all of it.
  await owner.goto(`/library?card=${card.id}`);
  await expect(button(owner, "Edit")).toBeVisible();
  await expect(button(owner, "Delete")).toBeVisible();
  await owner.goto("/library");
  await expect(button(owner, "Add recipes by link")).toBeVisible();
  await expect(owner.getByRole("link", { name: "Import a file" })).toBeVisible();
  await expect(button(owner, "Check these (1)")).toBeVisible();
});

test("food matches and typed breakfasts are the owner's to change too", async () => {
  await post(owner, "/api/pantry", { items: [{ name: "Rice", category: "grains", kind: "measured", qty: 500, unit: "g", grams: 500, status: "in", useBy: null }], source: "typed" }).catch(() => null);
  await post(owner, `/api/library/${(await cardNamed(owner, "Cumin bean pot")).id}/nutrition`);
  const { foods } = await (await sam.request.get("/api/foods")).json();
  expect(foods.length).toBeGreaterThan(0);
  const name = foods[0].name as string;
  for (const [page, count] of [[sam, 0], [owner, 1]] as const) {
    await page.goto("/foods");
    await button(page, new RegExp(name, "i")).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(new RegExp(name, "i"));
    await expect(page.getByLabel("Search for a different food")).toHaveCount(count);
    await expect(button(page, "Nothing fits")).toHaveCount(count);
    if (page === sam) {
      await expect(button(page, "This is right")).toHaveCount(0);
      await look(page, "food-375x812");
    }
  }
  expect((await sam.request.put(`/api/foods/${foods[0].id}`, { data: { fdcId: null } })).status()).toBe(403);

  for (const [page, count] of [[sam, 0], [owner, 1]] as const) {
    // Next week isn't planned, so the plan page starts with its form.
    const next = new Date(`${week}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 7);
    await page.goto(`/plan?week=${next.toISOString().slice(0, 10)}`);
    await button(page, "My breakfasts").click();
    await expect(button(page, "Search your library")).toBeEnabled();
    await expect(button(page, "Type breakfasts in")).toHaveCount(count);
    await button(page, "Search your library").click();
    await expect(page.getByLabel("Search your library")).toBeVisible();
    await expect(button(page, "Type breakfasts in")).toHaveCount(count);
  }
});

test("Account shows what AI is left and the ways to sign in", async () => {
  await lookBothWays(sam, "/profile", "profile", async () => {
    await expect(button(sam, /^Account 4 of 4 AI requests left$/)).toBeVisible();
    await expect(sam.getByRole("link", { name: /Save button/ })).toHaveCount(0);
  });
  await lookBothWays(sam, "/profile?account=1", "account", async () => {
    await expect(sam.getByText("Personal account")).toBeVisible();
    await expect(sam.getByRole("heading", { name: "Your first 24 hours" })).toBeVisible();
    await expect(sam.getByText("4 of 4 left")).toBeVisible();
    await expect(sam.getByText(/Planning a week has its own allowance: 2 of 3 left today/)).toBeVisible();
    await expect(sam.getByText("✓ Connected")).toHaveCount(1);
    await expect(sam.getByRole("link", { name: "Connect Apple" })).toHaveAttribute("href", "/api/auth/apple?link=1");
    await expect(sam.getByRole("link", { name: "Connect Google" })).toHaveCount(0);
  });
  await lookBothWays(sam, "/profile?taken=apple", "account-taken", async () => {
    await expect(sam.getByText("That Apple sign-in already opens another account. Your account hasn't changed.")).toBeVisible();
  });

  await owner.goto("/profile");
  await expect(owner.getByRole("link", { name: /Save button/ })).toBeVisible();
  await button(owner, "Account Owner · Ways to sign in").click();
  await expect(owner.getByText("App owner")).toBeVisible();
  await expect(owner.getByText(/AI requests/)).toHaveCount(0);
  await look(owner, "account-owner-375x812");
});

test("one new meal is one AI request, and running out leaves swapping", async () => {
  const dinner = (await planOf(sam)).days.flatMap((day) => day.meals).find((meal) => meal.slot === "dinner" && meal.kind === "idea")!;
  const allowance = async () => (await (await sam.request.get("/api/ai/allowance")).json()).allowance;
  const openIdea = async () => {
    await sam.goto("/");
    await openWeekMeals(sam);
    const card = sam.getByRole("listitem", { name: "Monday dinner" });
    if (!(await card.getByRole("button", { name: "Something new" }).isVisible())) await card.getByRole("button").first().click();
    await card.getByRole("button", { name: "Something new" }).click();
    return sam.getByRole("dialog", { name: "Something new" });
  };
  let sheet = await openIdea();
  await expect(sheet.getByText("Uses 1 AI request · 4 of 4 left")).toBeVisible();
  await look(sam, "something-new-375x812");
  await sheet.getByRole("button", { name: "Write a new idea" }).click();
  await expect(sheet).toBeHidden();
  expect(await allowance()).toMatchObject({ left: 3, of: 4, first: true });

  let refused = "";
  for (let i = 0; i < FIRST_DAY && !refused; i += 1) {
    const response = await sam.request.post("/api/intake", { data: { person: samPerson, date: today(), text: `toast number ${i} with jam` } });
    if (response.status() === 429) refused = (await response.json()).error;
  }
  expect(refused).toMatch(/^You've used the 4 AI requests for your first day\./);
  expect(await allowance()).toMatchObject({ left: 0 });
  // By its address too, with the same words, and the meal stays as it is.
  const before = await planOf(sam);
  const asked = await sam.request.post(`/api/plan/meals/${dinner.id}/new`);
  expect([asked.status(), (await asked.json()).error]).toEqual([429, refused]);
  expect((await planOf(sam)).days).toEqual(before.days);

  sheet = await openIdea();
  await expect(sheet.getByText(/^No AI requests left\. You'll get more in about/)).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Write a new idea" })).toHaveCount(0);
  await look(sam, "something-new-used-up-375x812");
  await sheet.getByRole("button", { name: "Swap from library" }).click();
  const swap = sam.getByRole("dialog", { name: "Swap" });
  await expect(swap).toBeVisible();
  // Typing a dish in adds a recipe to the shared library, so only the owner is offered it.
  await expect(swap.getByRole("button", { name: /^Type your own dish/ })).toHaveCount(0);
  expect((await planOf(sam)).canType).toBe(false);
  await expect(swap).toContainText("Not sorted yet");
  await expect(swap).not.toContainText("Check these");
  await look(sam, "swap-375x812");

  sheet = await openIdea();
  await sheet.getByRole("link", { name: "View account" }).click();
  await expect(sam.getByText("0 of 4 left")).toBeVisible();
  await lookBothWays(sam, "/profile?account=1", "account-used-up", async () => {
    await expect(sam.getByText("You've used your requests. You can still swap meals, browse recipes and use your shopping list.")).toBeVisible();
  });
});

test("a log-out that fails says so, and can be tried again", async () => {
  await sam.goto("/profile?account=1");
  await sam.route("**/api/auth/logout", (route) => route.abort());
  await button(sam, "Log out").click();
  await expect(sam.getByText("Couldn't log out. You're still signed in.")).toBeVisible();
  await look(sam, "account-logout-failed-375x812");
  await sam.unroute("**/api/auth/logout");
  await button(sam, "Try logging out again").click();
  await expect(sam).toHaveURL(/\/login$/);
  await signInAs(sam, "sam@example.test");
  await expect(sam).toHaveURL(`${ORIGIN}/`);
});

test("logging out and in as someone else on the same phone shows only their own things", async () => {
  const menu = await openMenu(sam);
  await menu.getByRole("button", { name: "Log out" }).click();
  await expect(sam).toHaveURL(/\/login$/);
  await sam.getByRole("link", { name: "Log in as the owner" }).click();
  await sam.getByLabel("Password").fill(E2E_PASSWORD);
  await button(sam, "Log in").click();
  await expect(sam).toHaveURL(`${ORIGIN}/`);
  await sam.goto("/profile");
  await expect(button(sam, /^Basil/)).toBeVisible();
  await expect(button(sam, /^Sam/)).toHaveCount(0);
});
