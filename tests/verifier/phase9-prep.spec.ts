import { finishReview } from "../e2e/plan-navigation";
// Verifier (phase 9): every batch-prep screen at 375x812, with no sideways scrolling and no
// tap target under 44 px. VERIFIER_SCREENSHOTS=verification/phase-9 saves screenshots.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";
// Phase 12a: the pages are in the menu, and the app is called Déjeuner.
import { goTo } from "../e2e/nav";

test.describe.configure({ mode: "serial" });

async function phoneLayout(page: Page, name: string) {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, summary, [role=button], [role=checkbox], [role=link]")
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => ({ box: element.getBoundingClientRect(), html: element.outerHTML.slice(0, 100) }))
        .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
        .map(({ box, html }) => `${Math.round(box.width)}x${Math.round(box.height)} ${html}`),
    );
  expect(small, `${name}: tap targets under 44px`).toEqual([]);
  if (process.env.VERIFIER_SCREENSHOTS) {
    await page.screenshot({ path: path.join(process.env.VERIFIER_SCREENSHOTS, `verifier-${name}.png`), scale: "css", fullPage: true });
  }
}

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const group = (page: Page, name: string) => page.getByRole("list", { name, exact: true });
const template = (page: Page, list: string, name: string) =>
  group(page, list)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: new RegExp(`^${name}`) }) });
const open = (page: Page, list: string, name: string) =>
  template(page, list, name).getByRole("button", { name: new RegExp(`^${name}`) }).click();

async function clearAll(page: Page) {
  for (const [url, key] of [["/api/pantry", "items"], ["/api/library", "cards"]] as const) {
    const saved = (await (await page.request.get(url)).json())[key] as { id: number }[];
    for (const entry of saved) await page.request.delete(`${url}/${entry.id}`);
  }
}

test("every prep screen at phone size, with a sesame rule, methods, made it and the week view", async ({ page }) => {
  test.setTimeout(180_000);
  await logIn(page);
  await clearAll(page);
  const before = (await (await page.request.get("/api/household")).json()).people as { id: number }[];
  for (const name of ["Vera", "Sesa"]) expect((await page.request.post("/api/people", { data: { name } })).ok()).toBe(true);
  const people = (await (await page.request.get("/api/household")).json()).people as { id: number; name: string }[];
  const added = people.filter((person) => !before.some((old) => old.id === person.id));
  const sesa = added.find((person) => person.name === "Sesa")!;
  expect((await page.request.post(`/api/people/${sesa.id}/rules`, { data: { text: "sesame", kind: "allergy" } })).ok()).toBe(true);
  await page.request.post("/api/onboarding/complete");

  try {
    await goTo(page, "Prep");
    await expect(page.getByRole("heading", { name: "Templates" })).toBeVisible();
    await phoneLayout(page, "p9-01-templates");

    // Each kind's template opened.
    for (const [list, name] of [
      ["Dressings", "Lemon tahini dressing"],
      ["Cooked proteins", "Chicken thighs"],
      ["Quick pickles", "Pickled red onion"],
      ["Ferments", "Sauerkraut"],
    ] as const) {
      await open(page, list, name);
      if (name === "Chicken thighs") await expect(page.locator("main")).toContainText("165°F");
      if (name === "Pickled red onion") await expect(page.locator("main")).toContainText(/not canned/);
      await button(page, "Back").click();
    }
    await expect(template(page, "Dressings", "Lemon tahini dressing")).toContainText(/Breaks Sesa's .*tahini/);
    await phoneLayout(page, "p9-02-kinds-open");

    // Beans between stovetop and pressure cooker.
    await open(page, "Beans and lentils", "Black beans");
    const beans = page;
    await beans.getByRole("button", { name: "Edit" }).click();
    const water = beans.getByLabel("Weight of water in grams");
    const time = beans.getByLabel("Time (minutes)");
    const stoveWater = await water.inputValue();
    const stoveTime = await time.inputValue();
    await beans.getByLabel("Cooking method").selectOption("pressure_cooker");
    await expect(water).not.toHaveValue(stoveWater);
    await expect(time).not.toHaveValue(stoveTime);
    await phoneLayout(page, "p9-03-beans-pressure");
    await beans.getByLabel("Cooking method").selectOption("stovetop");
    await expect(water).toHaveValue(stoveWater);
    await expect(time).toHaveValue(stoveTime);
    await beans.getByRole("button", { name: "Cancel" }).click();

    // Grain switch, plan, make in the freezer, pantry.
    await button(page, "Back").click();
    await open(page, "Grains", "Barley");
    const barley = page;
    await barley.getByRole("button", { name: "Plan this batch" }).click();
    const planned = group(page, "Planned batches");
    await expect(planned).toContainText("Barley");
    await phoneLayout(page, "p9-04-planned");
    await planned.getByRole("button", { name: /^Barley/ }).click();
    await button(page, "Made it").click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: "Add to pantry" })).toBeVisible();
    await phoneLayout(page, "p9-05-made-it");
    await button(page, "Freezer").click();
    await sheet.getByRole("button", { name: "Add to pantry" }).click();
    await expect(group(page, "Made batches")).toContainText("Barley");
    await phoneLayout(page, "p9-06-made");
    await goTo(page, "Pantry");
    await expect(page.getByRole("listitem").filter({ hasText: "cooked barley" })).toContainText("Use by");
    await phoneLayout(page, "p9-07-pantry");

    // Plan my week with a tahini dressing that Sesa can't eat: named, never used.
    await page.getByRole("link", { name: "Déjeuner", exact: true }).click();
    const heading = page.getByRole("heading", { name: /^Week of / });
    // Other tests share this server's database and plan weeks of their own: go to one that
    // nobody has planned, at least 20 weeks ahead.
    for (let step = 0; step < 60; step++) {
      if (step >= 20 && (await page.getByText(/Nothing planned for this week yet/).count())) break;
      const was = await heading.textContent();
      await button(page, "Next week").click();
      await expect(heading).not.toHaveText(was!);
    }
    await page.getByRole("link", { name: "Plan my week" }).click({ timeout: 10_000 });
    await page.getByRole("button", { name: /^This week's preps/ }).click();
    const picker = page.getByRole("region", { name: "This week's preps" });
    for (const name of ["Lemon tahini dressing", "Quinoa"]) {
      await button(page, "Add a batch prep").click();
      await page.getByRole("dialog").getByRole("button", { name: new RegExp("^" + name) }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Add prep" }).click();
      await expect(page.getByRole("dialog").getByRole("button", { name: "Add prep" })).toHaveCount(0);
    }
    await phoneLayout(page, "p9-08-picker");
    await expect(picker).toContainText(/quinoa/i);
    await button(page, "Plan my meals").click();
    await finishReview(page);
    const days = await page.locator("main").innerText();
    expect(days.toLowerCase().split("this week's preps")[0]).not.toMatch(/tahini/);
    await button(page, "This week's preps").click();
    const rows = page.getByRole("list", { name: "This week's preps" }).getByRole("listitem");
    await expect(rows.filter({ hasText: "lemon tahini dressing" })).not.toContainText(/Used in/);
    await expect(rows.filter({ hasText: "cooked quinoa" })).toContainText(/Used in/);
    await phoneLayout(page, "p9-09-week");
  } finally {
    for (const person of added) await page.request.delete(`/api/people/${person.id}`);
  }
});
