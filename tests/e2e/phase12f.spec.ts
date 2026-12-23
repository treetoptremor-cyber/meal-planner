// Phase 12f: the one-time question about kitchen basics, and the Basics group on the pantry page.
// The question is asked once for a household, ever, so each test starts its own server with an
// empty database from the same build. Nothing in the other specs' database is touched.
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { BASICS, type BasicsState } from "@/lib/pantry/basics";
import type { PantryItem } from "@/lib/pantry/types";
import type { PlanState } from "@/lib/plan/types";
import { mondayOf } from "@/lib/plan/week";
import { E2E_ENV, E2E_OWNER, E2E_PORT } from "./env";

const PORT = E2E_PORT + 2;
const ORIGIN = `http://localhost:${PORT}`;

test.use({ baseURL: ORIGIN });

let server: ChildProcess | undefined;
let log = "";

const answers = () => fetch(`${ORIGIN}/login`).then((response) => response.ok).catch(() => false);

test.beforeEach(async ({ page }) => {
  // A server already there would not be empty.
  expect(await answers(), `something is already running on port ${PORT}`).toBe(false);
  log = "";
  server = spawn(process.execPath, [path.resolve("node_modules/next/dist/bin/next"), "start", "--port", `${PORT}`], {
    env: { ...process.env, ...E2E_ENV, NEXT_TELEMETRY_DISABLED: "1" },
  });
  server.stdout?.on("data", (data) => (log += data));
  server.stderr?.on("data", (data) => (log += data));
  await expect.poll(answers, { timeout: 30_000, message: "the server did not start" }).toBe(true);

  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await button(page, "Sign in for testing").click();
  await expect(page).not.toHaveURL(/\/login/);
  expect((await page.request.post("/api/people", { data: { name: "Basil" } })).ok(), log).toBe(true);
  expect((await page.request.post("/api/onboarding/complete")).ok(), log).toBe(true);
});

test.afterEach(async () => {
  const stopping = server;
  server = undefined;
  if (!stopping || stopping.exitCode !== null) return;
  const stopped = new Promise((resolve) => stopping.once("exit", resolve));
  stopping.kill();
  await stopped;
});

const button = (page: Page | Locator, name: string) => page.getByRole("button", { name, exact: true });
const question = (page: Page) => page.getByRole("dialog", { name: "Which basics do you already have?" });
const basicsGroup = (page: Page) => page.getByRole("list", { name: "Basics", exact: true });
const row = (page: Page, name: string) => basicsGroup(page).getByRole("button", { name: new RegExp(`^${name}`, "i") });

const basics = async (page: Page): Promise<BasicsState> => (await page.request.get("/api/pantry/basics")).json();
const pantry = async (page: Page): Promise<PantryItem[]> => (await (await page.request.get("/api/pantry")).json()).items;
const thisWeek = () => {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  return mondayOf(`${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`);
};
const plan = async (page: Page): Promise<PlanState> => (await page.request.get(`/api/plan?week=${thisWeek()}`)).json();

/** The read the page starts with has answered, so no question is still on its way. */
async function openPlan(page: Page) {
  const read = page.waitForResponse((response) => response.url().endsWith("/api/pantry/basics") && response.request().method() === "GET");
  await page.goto("/plan");
  await read;
}

/** No sideways scrolling, 44 px targets and nothing serious from axe. With BASICS_SHOTS set, a picture too. */
async function look(page: Page, scope: Locator, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name}: sideways scroll`).toBeLessThanOrEqual(0);
  const small = await scope.locator("a, button, input, select, textarea").evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({ box: element.getBoundingClientRect(), text: element.outerHTML.slice(0, 120) }))
      .filter(({ box }) => box.width < 43.9 || box.height < 43.9)
      .map(({ text }) => text),
  );
  expect(small, `${name}: small tap targets`).toEqual([]);
  // The sheet rises into place; axe would read its colors half way.
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null))));
  const { violations } = await new AxeBuilder({ page }).analyze();
  const bad = violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical");
  expect(bad.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).slice(0, 4).join(" | ")}`), name).toEqual([]);
  const folder = process.env.BASICS_SHOTS;
  if (folder) await page.screenshot({ path: `${folder}/${name}.png`, scale: "css", animations: "disabled" });
}

test("an empty pantry is asked once, and the basics chosen stay off the shopping list", async ({ page }) => {
  // Two saved dinners that use salt and cumin, so the week is sure to want them.
  for (const [title, ingredients] of [
    ["Cumin bean pot", ["200 g black beans", "2 tsp cumin", "1 tsp salt", "1 tbsp olive oil"]],
    ["Salted chickpea tray", ["300 g chickpeas", "1 tsp salt", "1 tsp cumin", "200 g carrots"]],
  ] as const) {
    const d = { title, url: `https://recipes.example.test/${title.replace(/ /g, "-")}`, keywords: "Dinner, Main", total_time: "20 minutes", yield: "2", ingredients };
    expect((await page.request.post("/api/save", { data: { confirmed: true, d } })).ok()).toBe(true);
  }
  expect(await pantry(page)).toEqual([]);
  expect(await basics(page)).toEqual({ needed: true, basics: BASICS });

  // Two pages: the form opens at the preps, and the question is asked there too.
  await page.setViewportSize({ width: 780, height: 844 });
  await openPlan(page);
  await expect(question(page)).toBeVisible();
  await look(page, question(page), "question-780x844");

  await page.setViewportSize({ width: 375, height: 812 });
  await openPlan(page);
  const sheet = question(page);
  await expect(sheet).toBeFocused();
  await expect(page.getByRole("heading", { name: "Anything new?", includeHidden: true })).toBeAttached();
  await expect(sheet.getByRole("button", { name: "Add to pantry" })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: "Skip" })).toBeEnabled();
  for (const basic of BASICS) await expect(sheet.getByRole("button", { name: basic.name })).toHaveAttribute("aria-pressed", "false");
  await look(page, sheet, "question-375x812");

  for (const name of ["salt", "olive oil", "honey"]) {
    await sheet.getByRole("button", { name }).click();
    await expect(sheet.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
  }
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Added 3 basics to your pantry." })).toBeInViewport();
  expect((await pantry(page)).map((item) => [item.name, item.kind, item.status])).toEqual([
    ["honey", "staple", "in"],
    ["olive oil", "staple", "in"],
    ["salt", "staple", "in"],
  ]);

  // Once: not on a second visit.
  await openPlan(page);
  await expect(page.getByRole("heading", { name: "Anything new?" })).toBeVisible();
  await expect(question(page)).toHaveCount(0);

  await button(page, "Make the plan").click();
  await expect(page.getByRole("link", { name: "Save my week" })).toBeVisible({ timeout: 60_000 });

  const week = await plan(page);
  const used = new Set(week.days.flatMap((day) => day.meals.flatMap((meal) => meal.ingredients.map((item) => item.name))));
  for (const name of ["salt", "olive oil", "honey", "cumin"]) expect([...used], name).toContain(name);
  const listed = week.shopping.map((line) => line.name);
  for (const name of ["salt", "olive oil", "honey"]) expect(listed).not.toContain(name);
  // One the week uses but that wasn't chosen is still bought.
  expect(listed).toContain("cumin");

  // Every other line can be ticked, to the last one.
  await page.goto("/shopping");
  const lines = page.getByRole("checkbox");
  await expect(lines).toHaveCount(week.shopping.length);
  await expect(page.getByRole("checkbox", { name: /^salt\b/i })).toHaveCount(0);
  const left = page.getByRole("checkbox", { checked: false });
  for (let count = week.shopping.length; count > 0; count -= 1) {
    await expect(left).toHaveCount(count);
    await left.first().click();
  }
  await expect(left).toHaveCount(0);
  await expect(page.getByText(`0 of ${week.shopping.length} left to pick up`)).toBeVisible();
  expect((await plan(page)).shopping.filter((line) => !line.checked)).toEqual([]);
});

test("a question that doesn't load or save never blocks planning, and Skip ends it for good", async ({ page }) => {
  const url = "**/api/pantry/basics";

  // A first read that fails says so and offers Load again. Planning is still there.
  await page.route(url, (route) => route.fulfill({ status: 503, json: { error: "The basics are resting." } }));
  await page.goto("/plan");
  await expect(page.getByText("Your kitchen basics didn't load.")).toBeInViewport();
  await expect(button(page, "Make the plan")).toBeEnabled();
  await page.unroute(url);
  await button(page, "Load again").click();
  const sheet = question(page);
  await expect(sheet).toBeVisible();

  // A save that fails says so in the sheet and keeps what was chosen.
  await page.route(url, (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 503, json: { error: "Couldn't save the basics." } }) : route.continue(),
  );
  await sheet.getByRole("button", { name: "paprika" }).click();
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("Couldn't save the basics.");
  await expect(sheet.getByRole("alert")).toHaveClass(/text-red-700/);
  await expect(sheet.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "paprika" })).toHaveAttribute("aria-pressed", "true");

  // Skip is there all the same. While it can't be saved, the page says so.
  await sheet.getByRole("button", { name: "Skip" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't save the basics." })).toBeVisible();
  await expect(button(page, "Make the plan")).toBeEnabled();
  await page.unroute(url);
  await button(page, "Try again").click();
  await expect.poll(async () => (await basics(page)).needed).toBe(false);

  expect(await pantry(page)).toEqual([]);
  await openPlan(page);
  await expect(page.getByRole("heading", { name: "Anything new?" })).toBeVisible();
  await expect(question(page)).toHaveCount(0);
});

test("Escape puts the question away for good, and the week can be planned", async ({ page }) => {
  await openPlan(page);
  await expect(question(page)).toBeFocused();
  const answered = page.waitForResponse((response) => response.url().endsWith("/api/pantry/basics") && response.request().method() === "POST");
  await page.keyboard.press("Escape");
  await expect(question(page)).toBeHidden();
  expect((await answered).ok()).toBe(true);
  await button(page, "Make the plan").click();
  await expect(page.getByRole("link", { name: "Save my week" })).toBeVisible({ timeout: 60_000 });
  expect((await plan(page)).planned).toBe(true);
  expect((await basics(page)).needed).toBe(false);
  expect(await pantry(page)).toEqual([]);
});

test("the pantry's Basics group shows each basic's state and changes it", async ({ page }) => {
  await page.goto("/pantry");
  await expect(page.getByRole("heading", { name: "Empty pantry" })).toBeVisible();
  await expect(basicsGroup(page).getByRole("listitem")).toHaveCount(BASICS.length);
  for (const basic of BASICS) await expect(row(page, basic.name)).toContainText("Not listed");

  // Not listed, then in, low, out and in again, each saved through the pantry's own requests.
  await row(page, "salt").click();
  await expect(row(page, "salt")).toHaveText(/salt\s*In$/i);
  expect(await pantry(page)).toMatchObject([{ name: "salt", kind: "staple", status: "in", category: "spices" }]);
  for (const [label, status] of [["Low", "low"], ["Out", "out"], ["In", "in"]] as const) {
    await row(page, "salt").click();
    await expect(row(page, "salt")).toHaveText(new RegExp(`salt\\s*${label}$`, "i"));
    expect((await pantry(page))[0].status).toBe(status);
  }
  expect(await pantry(page)).toHaveLength(1);

  // A low staple is on the week's shopping list, as any staple is.
  await row(page, "salt").click();
  await expect(row(page, "salt")).toHaveText(/Low$/);
  expect((await page.request.post("/api/plan", { data: { week: thisWeek() } })).ok()).toBe(true);
  expect((await plan(page)).shopping.map((line) => line.name)).toContain("salt");

  // Listed under another wording, and as a measured amount.
  const add = (item: object) => page.request.post("/api/pantry", { data: { source: "manual", items: [item] } });
  const staple = { category: "oils_condiments", kind: "staple", qty: null, unit: null, grams: null, status: "out", useBy: null };
  expect((await add({ ...staple, name: "extra virgin olive oil" })).ok()).toBe(true);
  expect((await add({ ...staple, name: "honey", kind: "tracked", qty: 1, unit: "jar", grams: 340, status: "in" })).ok()).toBe(true);
  await page.reload();
  await expect(row(page, "olive oil")).toHaveText(/Out$/);
  await expect(row(page, "honey")).toHaveText(/In$/);
  await expect(row(page, "cumin")).toContainText("Not listed");

  // A change that fails says so and leaves the basic as it was.
  await page.route("**/api/pantry", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 503, json: { error: "Couldn't add it." } }) : route.continue(),
  );
  await row(page, "cumin").click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't add it." })).toBeVisible();
  await expect(row(page, "cumin")).toContainText("Not listed");
  await page.unroute("**/api/pantry");
  await button(page, "Try again").click();
  await expect(row(page, "cumin")).toHaveText(/In$/);

  await basicsGroup(page).locator("xpath=preceding-sibling::h2[1]").evaluate((node) => node.scrollIntoView({ block: "start" }));
  await look(page, basicsGroup(page), "pantry-basics-375x812");
  await page.setViewportSize({ width: 780, height: 844 });
  await page.reload();
  await expect(row(page, "cumin")).toHaveText(/In$/);
  await basicsGroup(page).locator("xpath=preceding-sibling::h2[1]").evaluate((node) => node.scrollIntoView({ block: "start" }));
  await look(page, basicsGroup(page), "pantry-basics-780x844");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.reload();

  // A measured amount isn't cycled: it opens to be edited.
  await row(page, "honey").click();
  await expect(page.getByRole("heading", { name: "Edit item" })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("honey");
});

test("a Basics group that doesn't load offers Load again", async ({ page }) => {
  await page.route("**/api/pantry/basics", (route) => route.fulfill({ status: 503, json: { error: "Not now." } }));
  await page.goto("/pantry");
  await expect(page.getByText("Your kitchen basics didn't load.")).toBeVisible();
  await expect(button(page, "Add food")).toBeEnabled();
  await page.unroute("**/api/pantry/basics");
  await button(page, "Load again").click();
  await expect(basicsGroup(page).getByRole("listitem")).toHaveCount(BASICS.length);
});
