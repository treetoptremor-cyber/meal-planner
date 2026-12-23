// Verifier (phase 2, fix round 1): "Try again" must finish the action on paths the builder's
// tests don't take, and stray characters must not turn into server errors.
// Works whatever earlier spec files left in the database.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";


const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
type Person = { id: number; name: string; preferences?: { diet?: string }; hardRules: { label: string }[] };
const people = async (page: Page) => ((await (await page.request.get("/api/household")).json()).people as Person[]);
const named = async (page: Page, name: string) => (await people(page)).filter((p) => p.name === name);

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

/** Lose the next `method` request to a matching path, before it reaches the server. */
async function dropNext(page: Page, match: (pathname: string) => boolean, method: string) {
  let done = false;
  await page.route(
    (url) => match(url.pathname),
    (route) => {
      if (done || route.request().method() !== method) return route.fallback();
      done = true;
      return route.abort("connectionreset");
    },
  );
}

async function failThenRetry(page: Page, shot?: string) {
  const alert = page.getByRole("alert").filter({ hasText: "Couldn't reach the app" });
  await expect(alert).toBeVisible();
  if (shot && process.env.VERIFIER_SCREENSHOTS) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: path.join(process.env.VERIFIER_SCREENSHOTS, `verifier-${shot}.png`), scale: "css", fullPage: true });
  }
  const retry = button(page, "Try again");
  const box = await retry.boundingBox();
  expect(box && box.height >= 44 && box.width >= 44, "Try again is at least 44 px").toBe(true);
  await retry.click();
  await expect(alert).toHaveCount(0);
}

test("setup step 1: the new person's POST is lost, a rename is pending; Try again adds once and renames", async ({ page }) => {
  await logIn(page);
  const stamp = Date.now() % 100000;
  const newcomer = `V Add ${stamp}`;
  if (!(await people(page)).length) await page.request.post("/api/people", { data: { name: `V First ${stamp}` } });
  await page.goto("/onboarding?step=1");
  const [first] = await people(page);
  const original = first.name;
  try {
    await dropNext(page, (p) => p === "/api/people", "POST");
    await page.getByLabel(`Name of ${original}`).fill(`${original} R`);
    await page.getByLabel("Add a person").fill(newcomer);
    await button(page, "Next").click();
    await failThenRetry(page, "setup-retry-alert");
    await expect(heading(page, "Hard rules")).toBeVisible();
    expect(await named(page, newcomer)).toHaveLength(1);
    expect(await named(page, `${original} R`)).toHaveLength(1);
    // Going back shows the box empty, and Next again adds nobody.
    await button(page, "Back").click();
    await expect(page.getByLabel("Add a person")).toHaveValue("");
    await button(page, "Next").click();
    await expect(heading(page, "Hard rules")).toBeVisible();
    expect(await named(page, newcomer)).toHaveLength(1);
  } finally {
    await page.request.patch(`/api/people/${first.id}`, { data: { name: original } });
    for (const p of await named(page, newcomer)) await page.request.delete(`/api/people/${p.id}`);
  }
});

test("setup step 1: Add button (not Next) lost then retried adds once and clears the box", async ({ page }) => {
  await logIn(page);
  const newcomer = `V Btn ${Date.now() % 100000}`;
  await page.goto("/onboarding?step=1");
  try {
    await dropNext(page, (p) => p === "/api/people", "POST");
    await page.getByLabel("Add a person").fill(newcomer);
    await page.getByLabel("Add a person").press("Enter");
    await failThenRetry(page);
    await expect(page.getByLabel("Add a person")).toHaveValue("");
    await button(page, "Next").click();
    await expect(heading(page, "Hard rules")).toBeVisible();
    expect(await named(page, newcomer)).toHaveLength(1);
  } finally {
    for (const p of await named(page, newcomer)) await page.request.delete(`/api/people/${p.id}`);
  }
});

test("setup tastes and finish: a lost save, then Try again, completes the step", async ({ page }) => {
  await logIn(page);
  const newcomer = `V Taste ${Date.now() % 100000}`;
  const created = await page.request.post("/api/people", { data: { name: newcomer } });
  expect(created.ok()).toBe(true);
  try {
    await page.goto("/onboarding?step=4");
    await expect(heading(page, "Tastes and targets")).toBeVisible();
    await button(page, newcomer).click();
    await page.getByLabel("Eating style").fill("verifier diet");
    await dropNext(page, (p) => /^\/api\/people\/\d+$/.test(p), "PATCH");
    await button(page, "Next").click();
    await failThenRetry(page);
    await expect(heading(page, "Your kitchen")).toBeVisible();
    expect((await named(page, newcomer))[0].preferences?.diet).toBe("verifier diet");

    await dropNext(page, (p) => p === "/api/settings", "PUT");
    await button(page, "Finish setup").click();
    await failThenRetry(page);
    await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  } finally {
    for (const p of await named(page, newcomer)) await page.request.delete(`/api/people/${p.id}`);
  }
});

test("household text with NUL: nothing half-saved, and the app keeps working", async ({ page }) => {
  // No plan item covers control characters typed into household fields; the builder notes they
  // get the generic error. This checks the part that matters: no partial write, no crash.
  await logIn(page);
  const before = await people(page);
  const response = await page.request.post("/api/people", { data: { name: "Nul\u0000Person" } });
  const after = await people(page);
  if (response.ok()) {
    expect(JSON.stringify(after)).not.toContain("\\u0000");
    for (const p of after.filter((x) => x.name.startsWith("Nul"))) await page.request.delete(`/api/people/${p.id}`);
  } else {
    expect(await response.text()).not.toMatch(/Failed query|insert into|\\x00/);
    expect(after).toEqual(before);
  }
  const ok = await page.request.post("/api/people", { data: { name: "V After Nul" } });
  expect(ok.ok()).toBe(true);
  for (const p of await named(page, "V After Nul")) await page.request.delete(`/api/people/${p.id}`);
});

test("pantry text with NUL through the API is refused or cleaned, never a 500", async ({ page }) => {
  await logIn(page);
  const parse = await page.request.post("/api/pantry/parse", { multipart: { text: "kale\u0000, 3 carrots", today: "2026-12-10" } });
  expect(parse.status(), await parse.text()).toBeLessThan(500);
  const manual = await page.request.post("/api/pantry", {
    data: { source: "manual", items: [{ name: "ka\u0000le", category: "produce", kind: "tracked", qty: 1, unit: "item", grams: 100, status: "in", useBy: null }] },
  });
  expect(manual.status(), await manual.text()).toBeLessThan(500);
  expect(manual.ok()).toBe(false);
});
