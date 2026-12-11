// Phase 9 in the browser: switching a template's main ingredient, typing in a new one,
// planning and making a batch, and the rule warnings. Cleans up after itself.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "./env";

test.describe.configure({ mode: "serial" });

async function openPrep(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  await page.getByRole("link", { name: "Prep", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Templates" })).toBeVisible();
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

/** The home screen needs a household. Returns how to take the added person away again. */
async function withHousehold(page: Page) {
  const people = (await (await page.request.get("/api/household")).json()).people as { id: number }[];
  if (!people.length) expect((await page.request.post("/api/people", { data: { name: "Prepper" } })).ok()).toBe(true);
  expect((await page.request.post("/api/onboarding/complete")).ok()).toBe(true);
  return async () => {
    if (people.length) return;
    const added = (await (await page.request.get("/api/household")).json()).people as { id: number }[];
    for (const { id } of added) await page.request.delete(`/api/people/${id}`);
  };
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const group = (page: Page, name: string) => page.getByRole("list", { name, exact: true });
/** A template's row, found by the name at the start of it. */
const template = (page: Page, list: string, name: string) =>
  group(page, list)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: new RegExp(`^${name}\\s*Makes`) }) });
const open = (page: Page, list: string, name: string) =>
  template(page, list, name).getByRole("button", { name: new RegExp(`^${name}\\s*Makes`) }).click();

async function deleteTemplate(page: Page, list: string, name: string) {
  const row = template(page, list, name);
  if ((await row.getByRole("button", { name: "Delete", exact: true }).count()) === 0) await open(page, list, name);
  await row.getByRole("button", { name: "Delete", exact: true }).click();
  await row.getByRole("button", { name: "Tap again to delete" }).click();
  await expect(row).toHaveCount(0);
}

test("switching the main ingredient updates the amounts, yield and keeping time", async ({ page }) => {
  await openPrep(page);
  await checkPhoneLayout(page, "prep-1-templates");

  await open(page, "Grains", "White rice");
  await template(page, "Grains", "White rice").getByRole("button", { name: "Copy" }).click();
  await open(page, "Grains", "White rice copy");
  const rice = template(page, "Grains", "White rice copy");
  await rice.getByRole("button", { name: "Edit" }).click();
  await expect(rice.getByLabel("Days in fridge")).toHaveValue("3");
  await rice.getByLabel("Main ingredient").selectOption("farro");
  await expect(rice.getByLabel("Name of input 1")).toHaveValue("farro");
  await expect(rice.getByLabel("Weight of water in grams")).toHaveValue("720");
  await expect(rice.getByLabel("Makes (grams)")).toHaveValue("432");
  await expect(rice.getByLabel("Time (minutes)")).toHaveValue("35");
  await expect(rice.getByLabel("Days in fridge")).toHaveValue("4");
  await checkPhoneLayout(page, "prep-2-editor");
  await rice.getByRole("button", { name: "Save template" }).click();
  await expect(rice.getByRole("button", { name: "Plan this batch" })).toBeVisible();
  await deleteTemplate(page, "Grains", "White rice copy");

  await open(page, "Beans and lentils", "Chickpeas");
  await template(page, "Beans and lentils", "Chickpeas").getByRole("button", { name: "Copy" }).click();
  await open(page, "Beans and lentils", "Chickpeas copy");
  const beans = template(page, "Beans and lentils", "Chickpeas copy");
  await beans.getByRole("button", { name: "Edit" }).click();
  await beans.getByLabel("Main ingredient").selectOption("black beans");
  await expect(beans.getByLabel("Makes (grams)")).toHaveValue("448");
  await expect(beans.getByLabel("Time (minutes)")).toHaveValue("90");
  await beans.getByLabel("Main ingredient").selectOption("kidney beans");
  await expect(beans.getByText(/Dry kidney beans must be fully boiled/)).toBeVisible();
  await beans.getByRole("button", { name: "Save template" }).click();
  await expect(beans.getByRole("button", { name: "Plan this batch" })).toBeVisible();
  await expect(beans.getByText(/Dry kidney beans must be fully boiled/)).toBeVisible();
  await checkPhoneLayout(page, "prep-3-kidney-warning");
  await deleteTemplate(page, "Beans and lentils", "Chickpeas copy");
});

test("a typed-in grain can be saved, planned, made and undone", async ({ page }) => {
  await openPrep(page);
  const leave = await withHousehold(page);
  await button(page, "New template").click();
  await page.getByLabel("Main ingredient").selectOption("other");
  await page.getByLabel("Which ingredient?").fill("freekeh");
  await button(page, "Use it").click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Freekeh");
  await expect(page.getByText(/are guesses/)).toBeVisible();
  await checkPhoneLayout(page, "prep-4-new-template");
  await button(page, "Save template").click();
  await expect(template(page, "Grains", "Freekeh")).toContainText("guesses");

  await open(page, "Grains", "Freekeh");
  await template(page, "Grains", "Freekeh").getByLabel("Batches").fill("2");
  await button(page, "Plan this batch").click();
  const planned = group(page, "Planned batches");
  await expect(planned).toContainText("Still to buy: freekeh.");
  await checkPhoneLayout(page, "prep-5-planned");

  await page.getByRole("link", { name: "Meal Planner" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  const toggle = page.getByRole("button", { name: /^Shopping list/ });
  await expect(toggle.or(page.getByRole("heading", { name: "Shopping for batch prep" }))).toBeVisible();
  if (await toggle.isVisible()) await toggle.click();
  await expect(page.getByRole("checkbox", { name: /freekeh/ })).toBeVisible();
  await checkPhoneLayout(page, "prep-5b-shopping");
  await page.getByRole("link", { name: "Prep", exact: true }).click();

  await planned.getByRole("button", { name: "Made it" }).click();
  await expect(planned.getByRole("button", { name: "Add to pantry" })).toBeVisible();
  await checkPhoneLayout(page, "prep-6-made-it");
  await planned.getByRole("button", { name: "Add to pantry" }).click();
  await expect(group(page, "Made batches")).toContainText("Freekeh");

  await page.getByRole("link", { name: "Pantry", exact: true }).click();
  const entry = page.getByRole("listitem").filter({ hasText: "cooked freekeh" });
  await expect(entry).toContainText("Made from freekeh, water");
  await expect(entry).toContainText("Use by");
  await checkPhoneLayout(page, "prep-7-pantry");

  await page.getByRole("link", { name: "Prep", exact: true }).click();
  await button(page, "Undo making Freekeh").click();
  await group(page, "Planned batches").getByRole("button", { name: "Remove batch" }).click();
  await expect(group(page, "Planned batches")).toHaveCount(0);
  await deleteTemplate(page, "Grains", "Freekeh");
  const items = (await (await page.request.get("/api/pantry")).json()).items as { name: string }[];
  expect(items.filter((item) => item.name.includes("freekeh"))).toEqual([]);
  await leave();
});

test("the Prep screen says who a batch isn't safe for", async ({ page }) => {
  await openPrep(page);
  expect((await page.request.post("/api/people", { data: { name: "Sesa" } })).ok()).toBe(true);
  const household = await (await page.request.get("/api/household")).json();
  const { id } = (household.people as { id: number; name: string }[]).find((person) => person.name === "Sesa")!;
  try {
    expect((await page.request.post(`/api/people/${id}/rules`, { data: { text: "sesame", kind: "allergy" } })).ok()).toBe(true);
    await page.reload();
    await expect(template(page, "Dressings", "Lemon tahini dressing")).toContainText(/Breaks Sesa's .*tahini/);
    await checkPhoneLayout(page, "prep-8-rule-warning");
  } finally {
    await page.request.delete(`/api/people/${id}`);
  }
});
