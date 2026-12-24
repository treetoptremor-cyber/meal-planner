// The app on a phone's Home Screen: what makes it installable, and the shopping list with no signal.
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { PlanState } from "@/lib/plan/types";
import { E2E_OWNER } from "./env";
import { logOut } from "./nav";

test.describe.configure({ mode: "serial" });
// Every other spec runs without the worker.
test.use({ serviceWorkers: "allow" });

/** A Monday far from the weeks other tests plan. */
const WEEK = "2028-09-04";
const LIST = `/shopping?week=${WEEK}`;

const planOf = async (page: Page): Promise<PlanState> => (await page.request.get(`/api/plan?week=${WEEK}`)).json();
const box = (page: Page, name: string) => page.getByRole("checkbox", { name: new RegExp(`^(✓\\s*)?${name}`, "i") });
/** Resolves once the offline page and everything it needs are kept. */
const workerReady = (page: Page) =>
  page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
  });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function look(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page.locator("a, button").evaluateAll((elements) =>
    elements.filter((element) => element.getClientRects().length > 0).map((element) => ({ box: element.getBoundingClientRect(), html: element.outerHTML.slice(0, 120) }))
      .filter(({ box: { width, height } }) => width < 43.9 || height < 43.9).map(({ html }) => html));
  expect(small, `${name}: small tap targets`).toEqual([]);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.filter(({ impact }) => impact === "serious" || impact === "critical").map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
  if (process.env.SCREENSHOTS_DIR) await page.screenshot({ path: path.join(process.env.SCREENSHOTS_DIR, `${name}.png`) });
}

test("a phone can install it without signing in, and nothing private is open", async ({ page, request }) => {
  await page.goto("/login");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (await request.get(href!)).json();
  expect(manifest).toMatchObject({ name: "Déjeuner", start_url: "/", display: "standalone" });
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
  for (const src of [apple!, ...manifest.icons.map((icon: { src: string }) => icon.src)]) {
    const icon = await request.get(src, { maxRedirects: 0 });
    expect(icon.status(), src).toBe(200);
    expect(icon.headers()["content-type"], src).toBe("image/png");
  }
  const worker = await request.get("/sw.js", { maxRedirects: 0 });
  expect(worker.status()).toBe(200);
  expect(worker.headers()["cache-control"]).toBe("no-cache");
  expect((await request.get("/offline", { maxRedirects: 0 })).status()).toBe(200);

  // Close to those names, but still behind the login.
  for (const url of ["/icons/../shopping", "/icons/x", "/sw.js/x", "/offline/x", "/shopping"]) {
    expect((await request.get(url, { maxRedirects: 0 })).status(), url).toBe(307);
  }
});

test("the shopping list can be ticked with no signal, and the ticks arrive later", async ({ page, context }) => {
  await signIn(page);
  const people = (await (await page.request.get("/api/household")).json()).people as { id: number; name: string }[];
  const added = people.length ? null : ((await (await page.request.post("/api/people", { data: { name: "Hardy" } })).json()) as unknown);
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  expect((await page.request.post("/api/plan", { data: { week: WEEK } })).ok()).toBe(true);
  const [first, second, third] = (await planOf(page)).shopping.filter((item) => !item.checked && !item.uncertain && item.qty !== null);
  expect(third, "the week needs at least three things").toBeDefined();
  const stateOf = async (id: number) => (await planOf(page)).shopping.find((item) => item.id === id)?.checked;

  await page.goto(LIST);
  await expect(box(page, first.name)).toBeEnabled();
  await workerReady(page);

  // The signal goes while the list is open.
  await context.setOffline(true);
  await box(page, first.name).click();
  await expect(box(page, first.name)).toBeChecked();
  await expect(page.getByText("1 tick is kept on this phone")).toBeVisible();
  await look(page, "pwa-1-list-lost-signal");

  // Opened again with no signal, the phone shows its own copy with that tick.
  await page.goto(LIST);
  await expect(page).toHaveURL(/\/offline\?from=/);
  await expect(page.getByRole("heading", { name: "Shopping List" })).toBeVisible();
  await expect(box(page, first.name)).toBeChecked();
  await box(page, second.name).click();
  await box(page, third.name).click();
  await box(page, third.name).click();
  await expect(box(page, second.name)).toBeChecked();
  await expect(box(page, third.name)).not.toBeChecked();
  await expect(page.getByRole("status")).toContainText("3 ticks are kept");
  expect(await page.evaluate(() => document.fonts.check('italic 36px "fraunces"') || document.fonts.size > 0)).toBe(true);
  await look(page, "pwa-2-offline");

  // Back online, it returns to the list by itself and sends them.
  await context.setOffline(false);
  await expect(page).toHaveURL(new RegExp(`/shopping\\?week=${WEEK}`));
  await expect.poll(() => stateOf(second.id)).toBe(true);
  expect(await stateOf(first.id)).toBe(true);
  expect(await stateOf(third.id)).toBe(false);
  await expect(box(page, second.name)).toBeChecked();
  await expect(page.getByText(/kept on this phone/)).toHaveCount(0);

  // Leaving mid-save keeps the tick. Unticking it straight away must still win over the first one.
  let held = 0;
  await page.route(`**/api/plan/shopping/${third.id}`, async (route) => {
    if (!held++) return route.abort("aborted");
    if (held === 2) await new Promise((resolve) => setTimeout(resolve, 700));
    return route.continue();
  });
  await box(page, third.name).click();
  await expect(box(page, third.name)).toBeChecked();
  await box(page, third.name).click();
  await expect(box(page, third.name)).not.toBeChecked();
  await expect(page.getByText(/kept on this phone/)).toHaveCount(0);
  expect(await stateOf(third.id)).toBe(false);
  await page.unrouteAll({ behavior: "wait" });

  // Coming back on the Pantry instead: it shows the food even if it loaded before the tick arrived.
  await page.route(`**/api/plan/shopping/${third.id}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return route.continue();
  });
  await page.evaluate(({ id, name }) => {
    localStorage.setItem("dejeuner:offline-ticks", JSON.stringify([{ id, name, checked: true, today: "2028-09-04" }]));
  }, third);
  await page.goto("/pantry");
  await expect(page.getByRole("heading", { name: "Pantry", exact: true })).toBeAttached();
  const shelf = page.getByRole("main").getByText(new RegExp(`^${third.name}`, "i"));
  const before = await shelf.count();
  await expect.poll(() => shelf.count()).toBeGreaterThan(before);
  await page.unrouteAll({ behavior: "wait" });
  await page.goto(LIST);

  // A tick for something that has left the list says so instead of vanishing.
  await page.evaluate(() => {
    localStorage.setItem("dejeuner:offline-ticks", JSON.stringify([{ id: 99999999, name: "saffron", checked: true, today: "2028-09-04" }]));
  });
  await page.reload();
  await expect(page.getByText(/weren't ticked off: saffron/)).toBeVisible();
  await look(page, "pwa-3-list-changed");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByText(/saffron/)).toHaveCount(0);

  if (added) for (const { id, name } of (await (await page.request.get("/api/household")).json()).people) if (name === "Hardy") await page.request.delete(`/api/people/${id}`);
});

test("logging out clears the phone's copy, and no page or answer was kept", async ({ page, context }) => {
  await signIn(page);
  await page.goto(LIST);
  await expect(page.getByRole("checkbox").first()).toBeEnabled();
  await workerReady(page);
  expect(await page.evaluate(() => localStorage.getItem("dejeuner:offline-list"))).toContain(WEEK);
  const kept = await page.evaluate(async () => {
    const urls = [];
    for (const name of await caches.keys()) for (const request of await (await caches.open(name)).keys()) urls.push(new URL(request.url).pathname);
    return urls;
  });
  expect(kept.filter((url) => url !== "/offline" && !url.startsWith("/_next/static/"))).toEqual([]);

  await logOut(page);
  await expect(page).toHaveURL(/\/login/);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("dejeuner:offline")))).toEqual([]);
  await context.setOffline(true);
  await page.goto("/shopping");
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await look(page, "pwa-4-offline-empty");
});
