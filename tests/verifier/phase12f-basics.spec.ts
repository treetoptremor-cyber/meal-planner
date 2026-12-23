// Verifier, phase 12f: the kitchen basics question and the Basics group, in the browser.
// Written independently of the builder's spec. The question is asked once per database, so each
// test starts its own server, with an empty database, on E2E_PORT + 4 from the same build.
// Run: E2E_PORT=3113 npx playwright test tests/verifier/phase12f-basics.spec.ts
// With VERIFY_SHOTS=verification/phase-12f it saves its screenshots there.
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { BASICS } from "@/lib/pantry/basics";
import type { PantryItem } from "@/lib/pantry/types";
import type { PlanState } from "@/lib/plan/types";
import { mondayOf } from "@/lib/plan/week";
import { E2E_ENV, E2E_OWNER, E2E_PORT } from "../e2e/env";

const PORT = E2E_PORT + 4;
const ORIGIN = `http://localhost:${PORT}`;
test.use({ baseURL: ORIGIN });

let server: ChildProcess | undefined;
let log = "";
const answers = () => fetch(`${ORIGIN}/login`).then((response) => response.ok).catch(() => false);

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test.beforeEach(async () => {
  expect(await answers(), `something is already running on port ${PORT}`).toBe(false);
  log = "";
  server = spawn(process.execPath, [path.resolve("node_modules/next/dist/bin/next"), "start", "--port", `${PORT}`], {
    env: { ...process.env, ...E2E_ENV, NEXT_TELEMETRY_DISABLED: "1" },
  });
  server.stdout?.on("data", (data) => (log += data));
  server.stderr?.on("data", (data) => (log += data));
  await expect.poll(answers, { timeout: 30_000, message: "the server did not start" }).toBe(true);
});

test.afterEach(async () => {
  const stopping = server;
  server = undefined;
  if (!stopping || stopping.exitCode !== null) return;
  const stopped = new Promise((resolve) => stopping.once("exit", resolve));
  stopping.kill();
  await stopped;
});

async function household(page: Page) {
  await login(page);
  expect((await page.request.post("/api/people", { data: { name: "Basil" } })).ok(), log).toBe(true);
  expect((await page.request.post("/api/onboarding/complete")).ok(), log).toBe(true);
}

const question = (page: Page) => page.getByRole("dialog", { name: "Which basics do you already have?" });
const needed = async (page: Page) => (await (await page.request.get("/api/pantry/basics")).json()).needed as boolean;
const pantry = async (page: Page): Promise<PantryItem[]> => (await (await page.request.get("/api/pantry")).json()).items;
const thisWeek = () => {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  return mondayOf(`${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`);
};
const plan = async (page: Page): Promise<PlanState> => (await page.request.get(`/api/plan?week=${thisWeek()}`)).json();

async function openPlan(page: Page) {
  const read = page.waitForResponse((response) => response.url().endsWith("/api/pantry/basics") && response.request().method() === "GET");
  await page.goto("/plan");
  await read;
}

/** Sideways scroll and tap targets under 44 px within a scope, then an optional screenshot. */
async function look(page: Page, scope: Locator, name: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null))));
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(sideways, `${name}: sideways scroll`).toBeLessThanOrEqual(0);
  const small = await scope.locator("a, button, input, select, textarea, [role=checkbox]").evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({ box: element.getBoundingClientRect(), text: (element.textContent || element.getAttribute("aria-label") || "").trim().slice(0, 40) }))
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ box, text }) => `${text} ${Math.round(box.width)}x${Math.round(box.height)}`),
  );
  expect(small, `${name}: tap targets under 44 px`).toEqual([]);
  const folder = process.env.VERIFY_SHOTS;
  if (folder) await page.screenshot({ path: `${folder}/${name}.png`, animations: "disabled", scale: "css" });
}

test("without a session the basics API is 401, the pages go to login, and nothing is answered", async ({ page, playwright }) => {
  const anonymous = await playwright.request.newContext({ baseURL: ORIGIN });
  const get = await anonymous.get("/api/pantry/basics");
  expect(get.status()).toBe(401);
  const post = await anonymous.post("/api/pantry/basics", { data: { have: ["salt"] } });
  expect(post.status()).toBe(401);
  const skip = await anonymous.post("/api/pantry/basics", { data: { have: [] } });
  expect(skip.status()).toBe(401);
  for (const url of ["/plan", "/pantry"]) {
    const response = await anonymous.get(url, { maxRedirects: 0 });
    expect([302, 303, 307, 308], url).toContain(response.status());
    expect(response.headers().location, url).toMatch(/\/login/);
  }
  await anonymous.dispose();
  await household(page);
  expect(await needed(page)).toBe(true);
  expect(await pantry(page)).toEqual([]);
});

test("Close and a tap outside each count as Skip, and stay answered after a reload", async ({ page }) => {
  await household(page);
  await openPlan(page);
  await expect(question(page)).toBeVisible();
  await look(page, question(page), "verifier-question-375x812");
  const posted = page.waitForResponse((response) => response.url().endsWith("/api/pantry/basics") && response.request().method() === "POST");
  await question(page).getByRole("button", { name: "Close" }).click();
  expect(JSON.parse((await posted).request().postData() ?? "{}")).toEqual({ have: [] });
  await expect(question(page)).toBeHidden();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Anything new?" })).toBeVisible();
  await expect(question(page)).toHaveCount(0);
  expect(await needed(page)).toBe(false);
  expect(await pantry(page)).toEqual([]);
});

test("a tap on the dimmed page outside the sheet is remembered as Skip", async ({ page }) => {
  await household(page);
  await openPlan(page);
  await expect(question(page)).toBeVisible();
  const posted = page.waitForResponse((response) => response.url().endsWith("/api/pantry/basics") && response.request().method() === "POST");
  await page.mouse.click(10, 10);
  expect(JSON.parse((await posted).request().postData() ?? "{}")).toEqual({ have: [] });
  await expect(question(page)).toBeHidden();
  expect(await needed(page)).toBe(false);
});

test("the week can't be planned behind the open sheet, and can be the moment it is skipped", async ({ page }) => {
  await household(page);
  let plans = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/plan") plans += 1;
  });
  await openPlan(page);
  const sheet = question(page);
  await expect(sheet).toBeVisible();
  // The page behind is inert: neither a tap nor the keyboard reaches Make the plan.
  const make = page.getByRole("button", { name: "Make the plan" });
  await expect(make).toBeAttached();
  expect(await make.evaluate((node) => !!node.closest("[inert]")), "Make the plan sits in an inert page").toBe(true);
  // A real tap lands on the dimmed overlay, which skips; so try it only as a trial.
  await expect(make.click({ trial: true, timeout: 1500 })).rejects.toThrow();
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]")), `Tab ${step} left the sheet`).toBe(true);
  }
  await page.keyboard.press("Enter");
  expect(plans).toBe(0);
  // Saving the skip reloads the plan, and a tap in the few milliseconds that takes is lost.
  const reloaded = page.waitForResponse((response) => response.request().method() === "GET" && new URL(response.url()).pathname === "/api/plan");
  await sheet.getByRole("button", { name: "Skip" }).click();
  await expect(sheet).toBeHidden();
  await reloaded;
  await page.getByRole("button", { name: "Make the plan" }).click();
  await expect(page.getByRole("link", { name: "Save my week" })).toBeVisible({ timeout: 60_000 });
  expect(plans).toBe(1);
  expect((await plan(page)).planned).toBe(true);
});

test("a failed save keeps the draft; a double tap sends once and Try again sends once more", async ({ page }) => {
  await household(page);
  const posts: string[] = [];
  let fail = true;
  await page.route("**/api/pantry/basics", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    posts.push(route.request().postData() ?? "");
    if (fail) return route.fulfill({ status: 503, json: { error: "The pantry is resting." } });
    return route.continue();
  });
  await openPlan(page);
  const sheet = question(page);
  for (const name of ["cumin", "salt"]) await sheet.getByRole("button", { name, exact: true }).click();
  const add = sheet.getByRole("button", { name: "Add to pantry" });
  await add.dblclick();
  await expect(sheet.getByRole("alert")).toContainText("The pantry is resting.");
  await expect(sheet.getByRole("alert")).toContainText(/\S/);
  expect(posts).toHaveLength(1);
  for (const name of ["cumin", "salt"]) await expect(sheet.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
  await look(page, sheet, "verifier-question-failed-375x812");
  fail = false;
  await sheet.getByRole("button", { name: "Try again" }).click();
  await expect(sheet).toBeHidden();
  expect(posts).toHaveLength(2);
  expect(JSON.parse(posts[1])).toEqual(JSON.parse(posts[0]));
  expect(JSON.parse(posts[1]).have.sort()).toEqual(["cumin", "salt"]);
  expect((await pantry(page)).map((item) => [item.name, item.status]).sort()).toEqual([
    ["cumin", "in"],
    ["salt", "in"],
  ]);
  await expect(page.getByRole("status").filter({ hasText: "Added 2 basics to your pantry." })).toBeVisible();
});

test("basics ticked under the list's name aren't bought under a recipe's usual wording", async ({ page }) => {
  await household(page);
  for (const [title, ingredients] of [
    ["Chili bean pot", ["200 g black beans", "1 tsp red pepper flakes", "1 tsp fine sea salt", "200 g tomatoes"]],
    ["Salty noodle bowl", ["200 g noodles", "2 tbsp low-sodium soy sauce", "1 tbsp neutral oil", "200 g carrots"]],
  ] as const) {
    const d = { title, url: `https://recipes.example.test/${title.replace(/ /g, "-")}`, keywords: "Dinner, Main", total_time: "20 minutes", yield: "2", ingredients };
    expect((await page.request.post("/api/save", { data: { confirmed: true, d } })).ok()).toBe(true);
  }
  await openPlan(page);
  const sheet = question(page);
  for (const name of ["chili flakes", "salt", "soy sauce", "vegetable oil"]) await sheet.getByRole("button", { name, exact: true }).click();
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "Make the plan" }).click();
  await expect(page.getByRole("link", { name: "Save my week" })).toBeVisible({ timeout: 60_000 });
  const week = await plan(page);
  const used = new Set(week.days.flatMap((day) => day.meals.flatMap((meal) => meal.ingredients.map((item) => item.name))));
  const wordings = ["red pepper flakes", "fine sea salt", "low-sodium soy sauce", "neutral oil"].filter((name) => used.has(name));
  expect(wordings.length, "the saved recipes were planned").toBeGreaterThan(0);
  await page.goto("/shopping");
  // The screenshot shows the end of the list, where spices and oils are; it doesn't depend on what is listed.
  const last = page.getByRole("checkbox").last();
  await expect(last).toBeAttached();
  await last.scrollIntoViewIfNeeded();
  await look(page, page.locator("main"), "verifier-shopping-after-basics-375x812");
  const listed = week.shopping.map((line) => line.name);
  expect(listed.filter((name) => wordings.includes(name)), "ticked basics on the first list").toEqual([]);
});

test("the Pantry page's Basics group at phone size, and its failure state", async ({ page }) => {
  await household(page);
  expect((await page.request.post("/api/pantry/basics", { data: { have: ["salt", "olive oil"] } })).ok()).toBe(true);
  const salt = (await pantry(page)).find((item) => item.name === "salt")!;
  expect((await page.request.patch(`/api/pantry/${salt.id}`, { data: { status: "low" } })).ok()).toBe(true);
  await page.goto("/pantry");
  const group = page.getByRole("list", { name: "Basics", exact: true });
  await expect(group.getByRole("listitem")).toHaveCount(BASICS.length);
  await expect(group.getByRole("button", { name: /^salt/i })).toHaveText(/Low$/);
  await expect(group.getByRole("button", { name: /^olive oil/i })).toHaveText(/In$/);
  await expect(group.getByRole("button", { name: /^cumin/i })).toHaveText(/Not listed$/);
  await group.evaluate((node) => node.previousElementSibling?.previousElementSibling?.scrollIntoView({ block: "start" }));
  await look(page, group, "verifier-pantry-basics-375x812");

  // A failed change says so in words, in the failure colour, and leaves the row as it was.
  await page.route(`**/api/pantry/${salt.id}`, (route) => route.fulfill({ status: 503, json: { error: "Couldn't change it." } }));
  await group.getByRole("button", { name: /^salt/i }).click();
  const alert = page.getByRole("alert").filter({ hasText: "Couldn't change it." });
  await expect(alert).toBeVisible();
  await expect(group.getByRole("button", { name: /^salt/i })).toHaveText(/Low$/);
  await look(page, page.locator("body"), "verifier-pantry-basics-failed-375x812");
  await page.unroute(`**/api/pantry/${salt.id}`);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(group.getByRole("button", { name: /^salt/i })).toHaveText(/Out$/);
  expect((await pantry(page)).filter((item) => item.name === "salt")).toHaveLength(1);
});
