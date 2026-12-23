// Phase 9 in the browser: switching a template's main ingredient, typing in a new one,
// planning and making a batch, and the rule warnings. Cleans up after itself.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "./env";
import { goTo } from "./nav";

test.describe.configure({ mode: "serial" });

async function openPrep(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  await goTo(page, "Prep");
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
    .filter({ has: page.getByRole("button", { name: new RegExp(`^${name}\\s*${list}`) }) });
const open = (page: Page, list: string, name: string) =>
  template(page, list, name).getByRole("button", { name: new RegExp(`^${name}\\s*${list}`) }).click();

async function deleteTemplate(page: Page, list: string, name: string) {
  const row = template(page, list, name);
  if (!(await button(page, "Delete").isVisible())) await open(page, list, name);
  await button(page, "Delete").click();
  await button(page, "Tap again to delete").click();
  await expect(page.getByRole("heading", { name: "Templates" })).toBeVisible();
  await expect(row).toHaveCount(0);
}

async function removeBatch(page: Page) {
  await button(page, "Remove batch").click();
  await expect(page.getByText("Its ingredients will come off the shopping list.")).toBeVisible();
  await button(page, "Remove batch").click();
  await expect(page.getByRole("heading", { name: "Batch removed" })).toBeVisible();
  await button(page, "Prep").click();
  await expect(page.getByRole("heading", { name: "Templates" })).toBeVisible();
}

async function undo(page: Page, name: string) {
  await group(page, "Made batches").getByRole("button", { name: new RegExp("^" + name) }).click();
  await button(page, "Undo making " + name).click();
  await group(page, "Planned batches").getByRole("button", { name: new RegExp("^" + name) }).click();
}

test("batch size and template numbers focus the first invalid field without dropping the draft", async ({ page }) => {
  await openPrep(page);
  await open(page, "Grains", "White rice");
  const size = page.getByLabel("Batches", { exact: true });
  await size.fill("1,2.5");
  await button(page, "Plan this batch").click();
  await expect(size).toBeFocused();
  await expect(size).toHaveAttribute("aria-invalid", "true");
  await expect(size).toHaveAccessibleDescription(/one decimal point or one comma/);
  await expect(size).toHaveValue("1,2.5");
  await size.fill("1,5");
  await expect(size).not.toHaveAttribute("aria-invalid", "true");
  await button(page, "Edit").click();
  const rice = page.getByLabel("Amount of white rice", { exact: true });
  const yieldField = page.getByLabel("Makes (grams)");
  await rice.fill("-5");
  await yieldField.fill("many");
  await button(page, "Save template").click();
  await expect(rice).toBeFocused();
  await expect(rice).toHaveAccessibleDescription(/can't be negative/);
  await expect(yieldField).toHaveValue("many");
  await rice.fill("180,5");
  await button(page, "Save template").click();
  await expect(yieldField).toBeFocused();
  await expect(yieldField).toHaveAccessibleDescription(/as a number/);
  await expect(rice).toHaveValue("180,5");
  await button(page, "Cancel").click();
  await expect(button(page, "Plan this batch")).toBeVisible();
});

test("switching the main ingredient updates the amounts, yield and keeping time", async ({ page }) => {
  await openPrep(page);
  await checkPhoneLayout(page, "prep-1-templates");

  await open(page, "Grains", "White rice");
  await page.getByRole("button", { name: "Copy" }).click();
  await open(page, "Grains", "White rice copy");
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByLabel("Days in fridge")).toHaveValue("3");
  await page.getByLabel("Main ingredient").selectOption("farro");
  await expect(page.getByLabel("Name of input 1")).toHaveValue("farro");
  await expect(page.getByLabel("Weight of water in grams")).toHaveValue("720");
  await expect(page.getByLabel("Makes (grams)")).toHaveValue("432");
  await expect(page.getByLabel("Time (minutes)")).toHaveValue("35");
  await expect(page.getByLabel("Days in fridge")).toHaveValue("4");
  await checkPhoneLayout(page, "prep-2-editor");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByRole("button", { name: "Plan this batch" })).toBeVisible();
  await deleteTemplate(page, "Grains", "White rice copy");

  await open(page, "Beans and lentils", "Chickpeas");
  await page.getByRole("button", { name: "Copy" }).click();
  await open(page, "Beans and lentils", "Chickpeas copy");
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Main ingredient").selectOption("black beans");
  await expect(page.getByLabel("Makes (grams)")).toHaveValue("448");
  await expect(page.getByLabel("Time (minutes)")).toHaveValue("90");
  await page.getByLabel("Main ingredient").selectOption("kidney beans");
  await expect(page.getByText(/Dry kidney beans must be fully boiled/)).toBeVisible();
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByRole("button", { name: "Plan this batch" })).toBeVisible();
  await expect(page.getByText(/Dry kidney beans must be fully boiled/)).toBeVisible();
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
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Freekeh");
  await expect(page.getByText(/are guesses/)).toBeVisible();
  await checkPhoneLayout(page, "prep-4-new-template");
  await button(page, "Save template").click();
  await expect(template(page, "Grains", "Freekeh")).toContainText("guesses");

  await open(page, "Grains", "Freekeh");
  await page.getByLabel("Batches").fill("2");
  await button(page, "Plan this batch").click();
  const planned = page.getByRole("dialog");
  await group(page, "Planned batches").getByRole("button", { name: /^Freekeh/ }).click();
  await expect(page.getByText("Still to buy: freekeh.")).toBeVisible();
  await checkPhoneLayout(page, "prep-5-planned");

  await goTo(page, "Shopping List");
  await expect(page.getByRole("checkbox", { name: /freekeh/ })).toBeVisible();
  await checkPhoneLayout(page, "prep-5b-shopping");
  await goTo(page, "Prep");

  await group(page, "Planned batches").getByRole("button").first().click();
  await button(page, "Made it").click();
  await expect(planned.getByRole("button", { name: "Add to pantry" })).toBeVisible();
  await checkPhoneLayout(page, "prep-6-made-it");
  await planned.getByRole("button", { name: "Add to pantry" }).click();
  await expect(group(page, "Made batches")).toContainText("Freekeh");

  await goTo(page, "Pantry");
  const entry = page.getByRole("listitem").filter({ hasText: "cooked freekeh" });
  await expect(entry).toContainText("Made from freekeh, water");
  await expect(entry).toContainText("Use by");
  await checkPhoneLayout(page, "prep-7-pantry");

  await goTo(page, "Prep");
  await undo(page, "Freekeh");
  await removeBatch(page);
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
  await page.getByRole("button", { name: "Plan this batch" }).click();
  const planned = page.getByRole("dialog");
  await group(page, "Planned batches").getByRole("button").first().click();
  await button(page, "Made it").click();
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

  await undo(page, "White rice");
  await removeBatch(page);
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
  await page.getByRole("button", { name: "Plan this batch" }).click();
  const planned = page.getByRole("dialog");
  await group(page, "Planned batches").getByRole("button").first().click();
  await button(page, "Made it").click();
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
  await removeBatch(page);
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
  const planned = page.getByRole("dialog");

  await open(page, "Beans and lentils", "Black beans");
  await page.getByRole("button", { name: "Plan this batch" }).click();
  await group(page, "Planned batches").getByRole("button").first().click();
  await button(page, "Made it").click();
  const can = planned.getByLabel("Amount of canned black beans to take");
  await can.fill("1");
  await expect(planned.getByRole("status").filter({ hasText: "already cooked" })).toContainText("canned black beans is already cooked");
  await planned.getByRole("button", { name: "Cancel" }).click();
  await removeBatch(page);
  await expect(group(page, "Planned batches")).toHaveCount(0);

  await open(page, "Dressings", "Yogurt herb dressing");
  await page.getByRole("button", { name: "Plan this batch" }).click();
  await group(page, "Planned batches").getByRole("button").first().click();
  await button(page, "Made it").click();
  const note = planned.getByRole("status").filter({ hasText: "of plain yogurt" });
  await expect(note).toContainText("100 g of plain yogurt (the recipe takes 245 g)");
  await expect(planned.getByLabel("How much did it make? (grams)")).toHaveValue(/^1\d\d$/);
  await checkPhoneLayout(page, "prep-17-short-dressing");
  await planned.getByRole("button", { name: "Cancel" }).click();
  await removeBatch(page);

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
  const planned = page.getByRole("dialog");
  const weight = async () => Number(await planned.getByLabel("How much did it make? (grams)").inputValue());
  const cooked = (name: string) => planned.getByRole("group", { name: `Is ${name} already cooked?` });

  // Dry by the guess: flipped to cooked, the weight the field starts from falls and the note appears.
  await open(page, "Beans and lentils", "Black beans");
  await page.getByRole("button", { name: "Plan this batch" }).click();
  await group(page, "Planned batches").getByRole("button").first().click();
  await button(page, "Made it").click();
  await button(page, "Used something else?").click();
  await planned.getByRole("button", { name: /^Mom's black beans/ }).click();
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
  await undo(page, "Black beans");
  await removeBatch(page);

  // Cooked by the guess: flipped to dry, the weight the field starts from rises.
  await open(page, "Beans and lentils", "Lentils");
  await page.getByRole("button", { name: "Plan this batch" }).click();
  await group(page, "Planned batches").getByRole("button").first().click();
  await button(page, "Made it").click();
  await button(page, "Used something else?").click();
  await planned.getByRole("button", { name: /^microwave-safe lentils/ }).click();
  await planned.getByLabel("Amount of microwave-safe lentils to take").fill("500");
  const lentils = cooked("microwave-safe lentils");
  await expect(lentils.getByRole("button", { name: "Already cooked" })).toHaveAttribute("aria-pressed", "true");
  const guessed = await weight();
  await lentils.getByRole("button", { name: "Dry / raw" }).click();
  await expect(planned.getByRole("status").filter({ hasText: "already cooked" })).toHaveCount(0);
  expect(await weight()).toBeGreaterThan(guessed * 2);
  await checkPhoneLayout(page, "prep-20-switch-flipped-dry");
  await planned.getByRole("button", { name: "Cancel" }).click();
  await removeBatch(page);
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
  await page.getByRole("link", { name: "Déjeuner", exact: true }).click();
  const heading = page.getByRole("heading", { name: /^Week of / });
  // Far enough ahead that no other test plans or looks at this week.
  for (let step = 0; step < 9; step++) {
    const before = await heading.textContent();
    await button(page, "Next week").click();
    await expect(heading).not.toHaveText(before!);
  }
  await page.getByRole("link", { name: "Plan my week" }).click();
  await expect(page.getByRole("heading", { name: "Anything new?" })).toBeVisible();
  await page.getByRole("button", { name: /^This week's preps/ }).click();
  const picker = page.getByRole("region", { name: "This week's preps" });
  for (const name of ["White rice", "Chickpeas", "Sauerkraut"]) {
    await button(page, "Add a batch prep").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: new RegExp("^" + name) }).click();
    await button(page, "Add prep").click();
    await expect(dialog).toHaveCount(0);
  }
  const chosen = picker.getByRole("group", { name: "Preps to plan around" });
  await expect(chosen.getByRole("button", { name: /cooked white rice/i })).toHaveAttribute("aria-pressed", "true");
  await expect(chosen).toContainText("ready 21 days after you start it");
  await checkPhoneLayout(page, "prep-9-picker");
  await button(page, "Plan my meals").click();
  await page.getByRole("link", { name: "Back", exact: true }).click();
  await button(page, "This week's preps").click();
  const rows = group(page, "This week's preps").getByRole("listitem");
  await expect(rows.filter({ hasText: "cooked white rice" })).toContainText(/Used in \w+day (lunch|dinner)/);
  await expect(rows.filter({ hasText: "cooked chickpeas" })).toContainText(/Used in/);
  await expect(rows.filter({ hasText: "sauerkraut" })).toContainText("Not ready until");
  await checkPhoneLayout(page, "prep-10-week");
  await button(page, "This Week").click();
  await page.getByRole("button", { name: /^Monday,/ }).click();
  await button(page, "View meals & notes").click();
  await expect(page.getByText(/^Uses prep: .*cooked white rice/).first()).toBeVisible();
  await button(page, "Re-plan unlocked").click();
  await button(page, "Re-plan unlocked").click();
  await button(page, "This week's preps").click();
  await expect(rows.filter({ hasText: "cooked white rice" })).toContainText(/Used in/);

  await goTo(page, "Prep");
  const planned = group(page, "Planned batches").getByRole("button");
  await expect(planned).toHaveCount(3);
  for (let left = 3; left > 0; left--) {
    await planned.first().click();
    await removeBatch(page);
    await expect(planned).toHaveCount(left - 1);
  }
  await leave();
});

test("cooking methods, vegetable swaps, the salt warning and a ferment", async ({ page }) => {
  await openPrep(page);
  await open(page, "Grains", "White rice");
  await page.getByRole("button", { name: "Copy" }).click();
  await open(page, "Grains", "White rice copy");
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByLabel("Cooking method")).toHaveValue("stovetop");
  await page.getByLabel("Cooking method").selectOption("pressure_cooker");
  await expect(page.getByLabel("Weight of water in grams")).toHaveValue("259");
  await expect(page.getByLabel("Time (minutes)")).toHaveValue("20");
  await page.getByLabel("Cooking method").selectOption("rice_cooker");
  await expect(page.getByLabel("Weight of water in grams")).toHaveValue("315");
  await expect(page.getByLabel("Time (minutes)")).toHaveValue("30");
  await checkPhoneLayout(page, "prep-11-method");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByRole("button", { name: "Plan this batch" })).toBeVisible();
  await expect(page.getByText(/Rice cooker ·/)).toBeVisible();
  await deleteTemplate(page, "Grains", "White rice copy");

  await open(page, "Roasted vegetables", "Sheet-pan vegetables");
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Swap broccoli for").selectOption("beets");
  await expect(page.getByLabel("Name of input 1")).toHaveValue("beets");
  await expect(page.getByLabel("Time (minutes)")).toHaveValue("50");
  await checkPhoneLayout(page, "prep-12-swap-vegetable");
  await page.getByRole("button", { name: "Cancel" }).click();

  await button(page, "Back").click();
  await open(page, "Cooked proteins", "Chicken thighs");
  await expect(page.getByText(/165°F/)).toBeVisible();
  await button(page, "Back").click();

  await open(page, "Ferments", "Sauerkraut");
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByLabel("Days to ferment")).toHaveValue("21");
  await expect(page.getByLabel("Days in freezer")).toHaveCount(0);
  await expect(page.getByText(/at least 2%/)).toHaveCount(0);
  await page.getByLabel("Amount of salt").fill("10");
  await expect(page.getByText(/at least 2% to be safe/)).toBeVisible();
  await checkPhoneLayout(page, "prep-13-salt-warning");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Plan this batch" }).click();

  const planned = page.getByRole("dialog");
  await group(page, "Planned batches").getByRole("button").first().click();
  await button(page, "Started it").click();
  await expect(planned).toContainText("Ready on");
  await checkPhoneLayout(page, "prep-14-started-it");
  await planned.getByRole("button", { name: "Add to pantry" }).click();
  await expect(group(page, "Made batches")).toContainText("Ready on");
  await goTo(page, "Pantry");
  await expect(page.getByRole("heading", { name: "Pantry", exact: true })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "sauerkraut" })).toContainText("Ready on");

  await goTo(page, "Prep");
  await undo(page, "Sauerkraut");
  await removeBatch(page);
  await expect(group(page, "Planned batches")).toHaveCount(0);
});

test("the week's prep choices are closed without a session", async ({ request }) => {
  for (const method of ["GET", "PATCH", "POST", "DELETE"]) {
    const response = await request.fetch("/api/plan/preps?week=2026-12-14", { method, maxRedirects: 0 });
    expect(response.status(), method).toBe(401);
  }
});

async function evidence(page: Page, state: string) {
  await checkPhoneLayout(page, "prep-12e-" + state);
  if (process.env.PREP_SHOTS) {
    await page.screenshot({ path: path.join(process.env.PREP_SHOTS, state + ".png"), scale: "css", animations: "disabled" });
  }
}

test("Made it checks first and recovers a lost response without repeating deductions", async ({ page }) => {
  await openPrep(page);
  const api = page.request;
  const pantry = async () => (await (await api.get("/api/pantry")).json()).items as { id: number; name: string; grams: number }[];
  const rice = { name: "farro", category: "grains_pasta", kind: "tracked", qty: 400, unit: "g", grams: 400, status: "in", useBy: null };
  expect((await api.post("/api/pantry", { data: { source: "manual", items: [rice] } })).ok()).toBe(true);
  await open(page, "Grains", "Farro");
  await button(page, "Plan this batch").click();
  await group(page, "Planned batches").getByRole("button", { name: /^Farro/ }).click();
  const panel = page.getByRole("dialog");
  await page.route("**/api/prep/batches/*/make", (route) => route.fulfill({ status: 503, json: { error: "Pantry unavailable" } }), { times: 1 });
  await button(page, "Made it").click();
  await expect(panel.getByText("Pantry unavailable")).toBeVisible();
  await expect(panel.locator("input")).toHaveCount(0);
  await evidence(page, "check-failed");
  await panel.getByRole("button", { name: "Load again" }).click();
  const take = panel.getByLabel("Amount of farro to take");
  const unit = panel.getByLabel("Unit for farro taken");
  await unit.selectOption("cup");
  await take.fill("1");
  await expect(panel.getByLabel("How much did it make? (grams)")).toHaveValue("432");
  await panel.getByLabel("Yield unit").selectOption("oz");
  const yieldField = panel.getByLabel("How much did it make? (ounces)");
  await yieldField.fill("16");
  await take.fill("1.25");
  await expect(yieldField).toHaveValue("16");
  await evidence(page, "cups-and-ounces");
  await page.route("**/api/prep/batches/*/make?*", async (route) => {
    const result = await route.fetch();
    expect(result.ok()).toBe(true);
    await route.abort("failed");
  }, { times: 1 });
  await panel.getByRole("button", { name: "Add to pantry" }).click();
  await expect(panel.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(take).toHaveValue("1.25");
  await evidence(page, "lost-response");
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect(group(page, "Made batches")).toContainText("Farro");
  const saved = await pantry();
  expect(saved.filter((item) => item.name === "cooked farro")).toHaveLength(1);
  expect(saved.find((item) => item.name === "cooked farro")?.grams).toBeCloseTo(453.592, 2);
  expect(saved.find((item) => item.name === "farro")?.grams).toBe(175);
  await undo(page, "Farro");
  await button(page, "Made it").click();
  await unit.selectOption("oz");
  await take.fill("4");
  await panel.getByLabel("Yield unit").selectOption("cup");
  await panel.getByLabel("How much did it make? (cups)").fill("2");
  await expect(panel).toContainText("190 g per cup");
  await evidence(page, "yield-cups");
  await panel.getByRole("button", { name: "Add to pantry" }).click();
  await expect(group(page, "Made batches")).toContainText("Farro");
  expect((await pantry()).find((item) => item.name === "cooked farro")?.grams).toBe(380);
  expect((await pantry()).find((item) => item.name === "farro")?.grams).toBeCloseTo(286.6, 1);
  await undo(page, "Farro");
  await removeBatch(page);
  for (const row of (await pantry()).filter((item) => item.name === "farro")) await api.delete(`/api/pantry/${row.id}`);
});

test("a ferment uses the local date and cannot borrow the raw cabbage cup weight", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 17, 12));
  await openPrep(page);
  await open(page, "Ferments", "Sauerkraut");
  await button(page, "Plan this batch").click();
  await group(page, "Planned batches").getByRole("button", { name: /^Sauerkraut/ }).click();
  await button(page, "Started it").click();
  const panel = page.getByRole("dialog");
  await expect(panel).toContainText("Ready on Jan 7, 2027. Use by Mar 8, 2027.");
  await expect(panel.getByRole("button", { name: "Freezer" })).toBeDisabled();
  await panel.getByLabel("How much will it make? (grams)").fill("820");
  await panel.getByLabel("Yield unit").selectOption("cup");
  await panel.getByRole("button", { name: "Add to pantry" }).click();
  await expect(panel).toContainText("Use grams or ounces");
  await evidence(page, "missing-weight");
  await panel.getByLabel("Yield unit").selectOption("g");
  await expect(panel.getByLabel("How much will it make? (grams)")).toHaveValue("820");
  await evidence(page, "ferment-dates");
  await panel.getByRole("button", { name: "Add to pantry" }).click();
  await expect(group(page, "Made batches")).toContainText("Started");
  await undo(page, "Sauerkraut");
  await removeBatch(page);
});

test("shopping keeps the last dry-weight row through a failure and offers editing for unknown amounts", async ({ page }) => {
  await openPrep(page);
  // Only the plan read is substituted. Arithmetic behind these fixed response examples
  // is exercised directly in phase12e.test.ts.
  const base = { id: 1, name: "pearled farro", qty: 40, unit: "g", section: "grains_pasta", checked: false };
  let measured = false;
  let fail = false;
  await page.route("**/api/plan?week=*", async (route) => {
    if (fail) return route.fulfill({ status: 503, json: { error: "Try later" } });
    const response = await route.fetch();
    const plan = await response.json();
    const dryWeight = measured
      ? { cooked: 500, prepared: 150, ratio: 2.5, dry: 0, measuredYield: 500, onHand: 100, short: 40 }
      : { cooked: 480, prepared: 0, ratio: 2.4, dry: 0, measuredYield: null, onHand: 160, short: 40 };
    const shopping = [{ ...base, dryWeight }, { ...base, id: 2, name: "cooked grain", qty: 1.5, unit: "cup", uncertain: true }];
    await route.fulfill({ response, json: { ...plan, planned: true, units: "metric", shopping } });
  });
  await page.goto("/shopping");
  const detail = button(page, "Dry weight for pearled farro");
  await expect(detail).toBeEnabled();
  await detail.click();
  await expect(page.getByText("480 g cooked ÷ 2.4 = 200 g dry.")).toBeVisible();
  await evidence(page, "usual-ratio");
  await detail.click();
  fail = true;
  await detail.click();
  await expect(page.getByRole("checkbox", { name: /pearled farro.*40 g/i })).toBeVisible();
  await expect(button(page, "Load again")).toBeVisible();
  await evidence(page, "shopping-retry");
  fail = false;
  measured = true;
  await button(page, "Load again").click();
  await expect(page.getByText(/Measured batch · 500 g cooked ÷ 200 g dry = 2.5/)).toBeVisible();
  await expect(page.getByText("350 g cooked ÷ 2.5 = 140 g dry.")).toBeVisible();
  await evidence(page, "measured-ratio");
  await button(page, "Edit").click();
  await expect(page.getByLabel("Weight in grams")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /cooked grain.*1.5 cup/i })).toBeVisible();
});

test("a native dry cup switched to cooked saves the same 190 g shown in the sheet", async ({ page }) => {
  await openPrep(page);
  const api = page.request;
  const rice = { name: "farro", category: "grains_pasta", kind: "tracked", qty: 2, unit: "cup", grams: 360, status: "in", useBy: null };
  expect((await api.post("/api/pantry", { data: { source: "manual", items: [rice] } })).ok()).toBe(true);
  await open(page, "Grains", "Farro");
  await button(page, "Plan this batch").click();
  await group(page, "Planned batches").getByRole("button", { name: /^Farro/ }).click();
  await button(page, "Made it").click();
  const panel = page.getByRole("dialog");
  await panel.getByLabel("Amount of farro to take").fill("1");
  await expect(panel).toContainText("180 g per cup");
  await panel.getByRole("button", { name: "Already cooked" }).click();
  await expect(panel).toContainText("190 g per cup");
  await expect(panel.getByLabel("How much did it make? (grams)")).toHaveValue("190");
  await evidence(page, "native-cup-switched");
  await panel.getByRole("button", { name: "Add to pantry" }).click();
  await expect(group(page, "Made batches")).toContainText("Farro");
  const pantry = async () => (await (await api.get("/api/pantry")).json()).items as { id: number; name: string; grams: number }[];
  const saved = await pantry();
  expect(saved.find((row) => row.name === "cooked farro")?.grams).toBe(190);
  expect(saved.find((row) => row.name === "farro")?.grams).toBe(170);
  await undo(page, "Farro");
  await removeBatch(page);
  for (const row of (await pantry()).filter((item) => item.name === "farro")) await api.delete(`/api/pantry/${row.id}`);
});
