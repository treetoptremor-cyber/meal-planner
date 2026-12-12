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

test("the weight made follows the amount taken until one is typed", async ({ page }) => {
  await openPrep(page);
  const rice = { name: "white rice", category: "grains_pasta", kind: "tracked", qty: 1000, unit: "g", grams: 1000 };
  const added = await page.request.post("/api/pantry", {
    data: { source: "manual", items: [{ ...rice, status: "in", useBy: null }] },
  });
  expect(added.ok()).toBe(true);
  await open(page, "Grains", "White rice");
  await template(page, "Grains", "White rice").getByRole("button", { name: "Plan this batch" }).click();
  const planned = group(page, "Planned batches");
  await planned.getByRole("button", { name: "Made it" }).click();
  const made = planned.getByLabel("How much did it make? (grams)");
  await expect(made).toHaveValue("555");
  await planned.getByLabel("Amount of white rice to take").fill("100");
  await expect(made).toHaveValue("300");
  await made.fill("280");
  await planned.getByLabel("Amount of white rice to take").fill("120");
  await expect(made).toHaveValue("280");
  await checkPhoneLayout(page, "prep-15-weighed");
  await planned.getByRole("button", { name: "Add to pantry" }).click();
  await expect(group(page, "Made batches")).toContainText("White rice");

  await button(page, "Undo making White rice").click();
  await group(page, "Planned batches").getByRole("button", { name: "Remove batch" }).click();
  await expect(group(page, "Planned batches")).toHaveCount(0);
  const items = (await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[];
  for (const item of items.filter((entry) => entry.name === "white rice")) {
    await page.request.delete(`/api/pantry/${item.id}`);
  }
});

test("Made it says the amount taken is the amount used when the pantry is short", async ({ page }) => {
  await openPrep(page);
  const rice = { name: "white rice", category: "grains_pasta", kind: "tracked", qty: 100, unit: "g", grams: 100 };
  const added = await page.request.post("/api/pantry", {
    data: { source: "manual", items: [{ ...rice, status: "in", useBy: null }] },
  });
  expect(added.ok()).toBe(true);
  await open(page, "Grains", "White rice");
  await template(page, "Grains", "White rice").getByRole("button", { name: "Plan this batch" }).click();
  const planned = group(page, "Planned batches");
  await planned.getByRole("button", { name: "Made it" }).click();
  const made = planned.getByLabel("How much did it make? (grams)");
  const note = planned.getByRole("status").filter({ hasText: "less white rice than this batch takes" });
  await expect(note).toContainText("The amount you take is the amount counted as used: 100 g of white rice");
  await expect(note).toContainText("If you used more, change the amount to what you used");
  await expect(made).toHaveValue("300");
  await planned.getByLabel("Amount of white rice to take").fill("185");
  await expect(note).toContainText("185 g of white rice");
  await expect(made).toHaveValue("555");
  await checkPhoneLayout(page, "prep-16-short-pantry");

  await planned.getByRole("button", { name: "Cancel" }).click();
  await group(page, "Planned batches").getByRole("button", { name: "Remove batch" }).click();
  await expect(group(page, "Planned batches")).toHaveCount(0);
  const items = (await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[];
  for (const item of items.filter((entry) => entry.name === "white rice")) {
    await page.request.delete(`/api/pantry/${item.id}`);
  }
});

test("Made it counts canned beans as cooked weight and a short dressing input as the amount taken", async ({ page }) => {
  await openPrep(page);
  const entry = (name: string, qty: number, unit: string, grams: number, category: string) => ({
    name, category, kind: "tracked", qty, unit, grams, status: "in", useBy: null,
  });
  const added = await page.request.post("/api/pantry", {
    data: {
      source: "manual",
      items: [
        entry("canned black beans", 1, "can", 425, "canned_jarred"),
        entry("plain yogurt", 100, "g", 100, "dairy_eggs"),
      ],
    },
  });
  expect(added.ok()).toBe(true);
  const planned = group(page, "Planned batches");

  await open(page, "Beans and lentils", "Black beans");
  await template(page, "Beans and lentils", "Black beans").getByRole("button", { name: "Plan this batch" }).click();
  await planned.getByRole("button", { name: "Made it" }).click();
  const can = planned.getByLabel("Amount of canned black beans to take");
  await can.fill("1");
  await expect(planned.getByRole("status").filter({ hasText: "already cooked" })).toContainText("canned black beans is already cooked");
  await planned.getByRole("button", { name: "Cancel" }).click();
  await planned.getByRole("button", { name: "Remove batch" }).click();
  await expect(group(page, "Planned batches")).toHaveCount(0);

  await open(page, "Dressings", "Yogurt herb dressing");
  await template(page, "Dressings", "Yogurt herb dressing").getByRole("button", { name: "Plan this batch" }).click();
  await planned.getByRole("button", { name: "Made it" }).click();
  const note = planned.getByRole("status").filter({ hasText: "of plain yogurt" });
  await expect(note).toContainText("100 g of plain yogurt (the recipe takes 245 g)");
  await expect(planned.getByLabel("How much did it make? (grams)")).toHaveValue(/^1\d\d$/);
  await checkPhoneLayout(page, "prep-17-short-dressing");
  await planned.getByRole("button", { name: "Cancel" }).click();
  await planned.getByRole("button", { name: "Remove batch" }).click();

  const items = (await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[];
  for (const item of items.filter((one) => ["canned black beans", "plain yogurt"].includes(one.name))) {
    await page.request.delete(`/api/pantry/${item.id}`);
  }
});

test("the Already cooked switch decides what a taken item counts as, whatever its name", async ({ page }) => {
  await openPrep(page);
  const entry = (name: string, grams: number) => ({
    name, category: "other", kind: "tracked", qty: grams, unit: "g", grams, status: "in", useBy: null,
  });
  // The first name sounds dry but the beans are cooked leftovers; the second sounds ready to eat but is a bag of dry lentils.
  const added = await page.request.post("/api/pantry", {
    data: { source: "manual", items: [entry("Mom's black beans", 450), entry("microwave-safe lentils", 500)] },
  });
  expect(added.ok()).toBe(true);
  const planned = group(page, "Planned batches");
  const weight = async () => Number(await planned.getByLabel("How much did it make? (grams)").inputValue());
  const cooked = (name: string) => planned.getByRole("group", { name: `Is ${name} already cooked?` });

  // Dry by the guess: flipped to cooked, the weight the field starts from falls and the note appears.
  await open(page, "Beans and lentils", "Black beans");
  await template(page, "Beans and lentils", "Black beans").getByRole("button", { name: "Plan this batch" }).click();
  await planned.getByRole("button", { name: "Made it" }).click();
  await planned.getByLabel("Add another pantry item").selectOption({ label: "Mom's black beans (450 g)" });
  await planned.getByLabel("Amount of Mom's black beans to take").fill("450");
  const beans = cooked("Mom's black beans");
  await expect(beans.getByRole("button", { name: "Dry / raw" })).toHaveAttribute("aria-pressed", "true");
  await expect(planned.getByRole("status").filter({ hasText: "already cooked" })).toHaveCount(0);
  const dry = await weight();
  await checkPhoneLayout(page, "prep-18-switch-guessed-dry");
  await beans.getByRole("button", { name: "Already cooked" }).click();
  await expect(beans.getByRole("button", { name: "Already cooked" })).toHaveAttribute("aria-pressed", "true");
  await expect(planned.getByRole("status").filter({ hasText: "already cooked" })).toContainText("Mom's black beans is already cooked");
  const wet = await weight();
  expect(wet).toBeLessThan(dry / 2);
  await checkPhoneLayout(page, "prep-19-switch-flipped-cooked");
  await planned.getByRole("button", { name: "Add to pantry" }).click();
  await expect(group(page, "Made batches")).toContainText("Black beans");
  const items = (await (await page.request.get("/api/pantry")).json()).items as {
    id: number; name: string; grams: number; madeFrom?: { ratio: number | null } | null;
  }[];
  const made = items.find((one) => one.name === "cooked black beans")!;
  // The batch is counted as made from 450 g of cooked beans, which is about 195 g dry.
  expect(made.madeFrom!.ratio).toBeCloseTo(made.grams / (450 / 2.3), 1);
  await button(page, "Undo making Black beans").click();
  await planned.getByRole("button", { name: "Remove batch" }).click();

  // Cooked by the guess: flipped to dry, the weight the field starts from rises.
  await open(page, "Beans and lentils", "Lentils");
  await template(page, "Beans and lentils", "Lentils").getByRole("button", { name: "Plan this batch" }).click();
  await planned.getByRole("button", { name: "Made it" }).click();
  await planned.getByLabel("Add another pantry item").selectOption({ label: "microwave-safe lentils (500 g)" });
  await planned.getByLabel("Amount of microwave-safe lentils to take").fill("500");
  const lentils = cooked("microwave-safe lentils");
  await expect(lentils.getByRole("button", { name: "Already cooked" })).toHaveAttribute("aria-pressed", "true");
  const guessed = await weight();
  await lentils.getByRole("button", { name: "Dry / raw" }).click();
  await expect(planned.getByRole("status").filter({ hasText: "already cooked" })).toHaveCount(0);
  expect(await weight()).toBeGreaterThan(guessed * 2);
  await checkPhoneLayout(page, "prep-20-switch-flipped-dry");
  await planned.getByRole("button", { name: "Cancel" }).click();
  await planned.getByRole("button", { name: "Remove batch" }).click();
  await expect(group(page, "Planned batches")).toHaveCount(0);

  const left = (await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[];
  for (const one of left.filter((row) => ["Mom's black beans", "microwave-safe lentils", "cooked black beans"].includes(row.name))) {
    await page.request.delete(`/api/pantry/${one.id}`);
  }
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

async function empty(page: Page, url: "/api/pantry" | "/api/library", key: "items" | "cards") {
  const saved = (await (await page.request.get(url)).json())[key] as { id: number }[];
  for (const entry of saved) await page.request.delete(`${url}/${entry.id}`);
}

test("a week is planned around the preps chosen for it", async ({ page }) => {
  await openPrep(page);
  const leave = await withHousehold(page);
  await empty(page, "/api/library", "cards");
  await empty(page, "/api/pantry", "items");
  await page.getByRole("link", { name: "Meal Planner" }).click();
  const heading = page.getByRole("heading", { name: /^Week of / });
  // Far enough ahead that no other test plans or looks at this week.
  for (let step = 0; step < 9; step++) {
    const before = await heading.textContent();
    await button(page, "Next week").click();
    await expect(heading).not.toHaveText(before!);
  }
  await button(page, "Plan my week").click();
  await expect(page.getByRole("heading", { name: "Anything new?" })).toBeVisible();
  const picker = page.getByRole("region", { name: "This week's preps" });
  for (const name of ["White rice", "Chickpeas", "Sauerkraut"]) {
    await picker.getByLabel("Add another prep").selectOption({ label: name });
    await picker.getByRole("button", { name: "Add prep" }).click();
    await expect(picker.getByRole("button", { name: "Add prep" })).toHaveCount(0);
  }
  const chosen = picker.getByRole("list", { name: "Preps to plan around" });
  await expect(chosen.getByRole("button", { name: /cooked white rice/i })).toHaveAttribute("aria-pressed", "true");
  await expect(chosen).toContainText("ready 21 days after you start it");
  await checkPhoneLayout(page, "prep-9-picker");
  await button(page, "Make the plan").click();

  const week = page.getByRole("list", { name: "This week's preps" });
  const rows = week.getByRole("listitem");
  await expect(rows.filter({ hasText: "cooked white rice" })).toContainText(/Used in \w+day (lunch|dinner)/);
  await expect(rows.filter({ hasText: "cooked chickpeas" })).toContainText(/Used in/);
  await expect(rows.filter({ hasText: "sauerkraut" })).toContainText("Not ready until");
  await expect(page.getByText(/^Uses prep: .*cooked white rice/).first()).toBeVisible();
  await checkPhoneLayout(page, "prep-10-week");

  await button(page, "Re-plan unlocked").click();
  await expect(rows.filter({ hasText: "cooked white rice" })).toContainText(/Used in/);

  await page.getByRole("link", { name: "Prep", exact: true }).click();
  const planned = group(page, "Planned batches");
  await expect(planned.getByRole("button", { name: "Remove batch" })).toHaveCount(3);
  for (let left = 3; left > 0; left--) {
    await planned.getByRole("button", { name: "Remove batch" }).first().click();
    await expect(planned.getByRole("button", { name: "Remove batch" })).toHaveCount(left - 1);
  }
  await leave();
});

test("cooking methods, vegetable swaps, the salt warning and a ferment", async ({ page }) => {
  await openPrep(page);
  await open(page, "Grains", "White rice");
  await template(page, "Grains", "White rice").getByRole("button", { name: "Copy" }).click();
  await open(page, "Grains", "White rice copy");
  const rice = template(page, "Grains", "White rice copy");
  await rice.getByRole("button", { name: "Edit" }).click();
  await expect(rice.getByLabel("Cooking method")).toHaveValue("stovetop");
  await rice.getByLabel("Cooking method").selectOption("pressure_cooker");
  await expect(rice.getByLabel("Weight of water in grams")).toHaveValue("259");
  await expect(rice.getByLabel("Time (minutes)")).toHaveValue("20");
  await rice.getByLabel("Cooking method").selectOption("rice_cooker");
  await expect(rice.getByLabel("Weight of water in grams")).toHaveValue("315");
  await expect(rice.getByLabel("Time (minutes)")).toHaveValue("30");
  await checkPhoneLayout(page, "prep-11-method");
  await rice.getByRole("button", { name: "Save template" }).click();
  await expect(rice.getByRole("button", { name: "Plan this batch" })).toBeVisible();
  await expect(rice.getByRole("button", { name: /^White rice copy/ })).toContainText("Rice cooker");
  await deleteTemplate(page, "Grains", "White rice copy");

  await open(page, "Roasted vegetables", "Sheet-pan vegetables");
  const mix = template(page, "Roasted vegetables", "Sheet-pan vegetables");
  await mix.getByRole("button", { name: "Edit" }).click();
  await mix.getByLabel("Swap broccoli for").selectOption("beets");
  await expect(mix.getByLabel("Name of input 1")).toHaveValue("beets");
  await expect(mix.getByLabel("Time (minutes)")).toHaveValue("50");
  await checkPhoneLayout(page, "prep-12-swap-vegetable");
  await mix.getByRole("button", { name: "Cancel" }).click();

  await open(page, "Cooked proteins", "Chicken thighs");
  await expect(template(page, "Cooked proteins", "Chicken thighs")).toContainText("165°F");

  await open(page, "Ferments", "Sauerkraut");
  const kraut = template(page, "Ferments", "Sauerkraut");
  await kraut.getByRole("button", { name: "Edit" }).click();
  await expect(kraut.getByLabel("Days to ferment")).toHaveValue("21");
  await expect(kraut.getByLabel("Days in freezer")).toHaveCount(0);
  await expect(kraut.getByText(/at least 2%/)).toHaveCount(0);
  await kraut.getByLabel("Amount of salt").fill("10");
  await expect(kraut.getByText(/at least 2% to be safe/)).toBeVisible();
  await checkPhoneLayout(page, "prep-13-salt-warning");
  await kraut.getByRole("button", { name: "Cancel" }).click();
  await kraut.getByRole("button", { name: "Plan this batch" }).click();

  const planned = group(page, "Planned batches");
  await planned.getByRole("button", { name: "Started it" }).click();
  await expect(planned).toContainText("Ready on");
  await checkPhoneLayout(page, "prep-14-started-it");
  await planned.getByRole("button", { name: "Add to pantry" }).click();
  await expect(group(page, "Made batches")).toContainText("Ready on");
  await page.getByRole("link", { name: "Pantry", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pantry", exact: true })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "sauerkraut" })).toContainText("Ready on");

  await page.getByRole("link", { name: "Prep", exact: true }).click();
  await button(page, "Undo making Sauerkraut").click();
  await group(page, "Planned batches").getByRole("button", { name: "Remove batch" }).click();
  await expect(group(page, "Planned batches")).toHaveCount(0);
});

test("the week's prep choices are closed without a session", async ({ request }) => {
  for (const method of ["GET", "PATCH", "POST", "DELETE"]) {
    const response = await request.fetch("/api/plan/preps?week=2026-12-14", { method, maxRedirects: 0 });
    expect(response.status(), method).toBe(401);
  }
});
