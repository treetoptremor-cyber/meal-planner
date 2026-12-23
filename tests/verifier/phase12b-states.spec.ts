// Verifier (phase 12b): the behaviour the plan's 12b "Done when" asks for, checked where the
// builder's own spec (tests/e2e/phase12b.spec.ts) doesn't reach:
// - the guide's "Validation" on more forms than the pantry edit (daily targets, Add food by hand),
//   with focus on the first invalid field, and a failed *server* save keeping what was typed;
// - the saving strip: Try again repeats the same request, Dismiss keeps the last saved values;
// - "Too many tries" reached through the login form itself, with focus in Password;
// - the guide's "a visible label above every field" in the card editor and on Profile.
import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "../e2e/env";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Password").fill(E2E_PASSWORD);
  await button(page, "Log in").click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

async function ensurePerson(page: Page, name: string) {
  let { people } = (await (await page.request.get("/api/household")).json()) as { people: { id: number; name: string }[] };
  if (!people.some((person) => person.name === name)) {
    expect((await page.request.post("/api/people", { data: { name } })).ok()).toBe(true);
    ({ people } = await (await page.request.get("/api/household")).json());
  }
  await page.request.post("/api/onboarding/complete");
  return people.find((person) => person.name === name)!.id;
}

async function removePantry(page: Page, pattern: RegExp) {
  const { items } = (await (await page.request.get("/api/pantry")).json()) as { items: { id: number; name: string }[] };
  for (const item of items.filter((candidate) => pattern.test(candidate.name))) await page.request.delete(`/api/pantry/${item.id}`);
}

test("daily targets: a decimal comma is accepted; mixed separators, negatives and words are refused under the field, focus goes to the first invalid one", async ({ page }) => {
  await logIn(page);
  await ensurePerson(page, "Verifier Twelveb");
  await page.goto("/profile");
  await page.getByRole("button", { name: /^Verifier Twelveb/ }).first().click();
  await page.getByRole("button", { name: /^Tastes and targets/ }).click();
  const targets = page.locator("fieldset").filter({ has: page.locator("legend", { hasText: "Daily targets" }) }).first();
  await expect(targets).toBeVisible();
  const calories = targets.getByLabel(/Calories/);
  const protein = targets.getByLabel(/Protein/);
  const save = page.getByRole("button", { name: /^Save tastes for/ }).first();

  for (const [typed, message] of [
    ["1,2.5", /one decimal point or one comma/],
    ["-5", /can't be negative/],
    ["lots", /as a number/],
  ] as const) {
    await calories.fill(typed);
    await protein.fill("-1");
    await save.click();
    await expect(calories, `"${typed}" is marked invalid`).toHaveAttribute("aria-invalid", "true");
    const describedBy = await calories.getAttribute("aria-describedby");
    expect(describedBy, "the message is tied to the field").toBeTruthy();
    const messageEl = page.locator(`[id="${describedBy!.split(" ").pop()}"]`);
    await expect(messageEl).toHaveText(message);
    await expect(messageEl).toHaveAttribute("role", "alert");
    // Under the field: its top is below the input's bottom.
    const [input, under] = [await calories.boundingBox(), await messageEl.boundingBox()];
    expect(under!.y).toBeGreaterThanOrEqual(input!.y + input!.height - 1);
    await expect(calories, "focus is on the first invalid field").toBeFocused();
    await expect(calories).toHaveValue(typed);
  }

  await calories.fill("1800,5");
  await protein.fill("90");
  await save.click();
  await expect(calories).not.toHaveAttribute("aria-invalid", "true");
  await page.reload();
  await page.getByRole("button", { name: /^Verifier Twelveb/ }).first().click();
  await page.getByRole("button", { name: /^Tastes and targets/ }).click();
  await expect(page.locator("fieldset").filter({ has: page.locator("legend", { hasText: "Daily targets" }) }).first().getByLabel(/Calories/)).toHaveValue(/1800[.,]5/);
});

test("Add food by hand: a failed save keeps what was typed, and Try again sends the same request once", async ({ page }) => {
  await logIn(page);
  await removePantry(page, /^Verifier comma beans$/);
  await page.goto("/pantry");
  await button(page, "Add food").click();
  await button(page, "By hand").click();
  await page.getByLabel("Name", { exact: true }).fill("Verifier comma beans");
  await page.getByLabel("Amount", { exact: true }).fill("1,5");

  const bodies: string[] = [];
  let fail = true;
  await page.route("**/api/pantry", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    bodies.push(route.request().postData() ?? "");
    if (fail) return route.fulfill({ status: 500, json: { error: "Verifier says no." } });
    return route.continue();
  });
  await button(page, "Add item").click();
  await expect(page.getByRole("alert").filter({ hasText: /./ }).last()).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true }), "the name typed stays").toHaveValue("Verifier comma beans");
  await expect(page.getByLabel("Amount", { exact: true }), "the amount typed stays").toHaveValue("1,5");

  fail = false;
  await button(page, "Try again").click();
  await expect.poll(async () => {
    const { items } = (await (await page.request.get("/api/pantry")).json()) as { items: { name: string; qty: number | null }[] };
    return items.filter((item) => item.name === "Verifier comma beans").map((item) => item.qty);
  }).toEqual([1.5]);
  expect(bodies.length, "one failed request and one retry").toBe(2);
  expect(bodies[1], "Try again repeats the same request").toBe(bodies[0]);
  await page.unrouteAll();
  await removePantry(page, /^Verifier comma beans$/);
});

test("a failed save, then Dismiss, keeps the last saved values", async ({ page }) => {
  await logIn(page);
  await removePantry(page, /^Verifier dismiss salt$/);
  const added = await page.request.post("/api/pantry", {
    data: { source: "manual", items: [{ name: "Verifier dismiss salt", category: "spices", kind: "staple", qty: null, unit: null, grams: null, status: "in", useBy: null }] },
  });
  expect(added.ok()).toBe(true);
  await page.goto("/pantry");
  await page.route("**/api/pantry/*", (route) =>
    route.request().method() === "PATCH" ? route.fulfill({ status: 500, json: { error: "Verifier says no." } }) : route.continue(),
  );
  await button(page, "Staples").click();
  const stock = page.getByRole("group", { name: "Stock of Verifier dismiss salt" });
  await stock.getByRole("button", { name: "Low" }).click();
  await expect(button(page, "Dismiss")).toBeVisible();
  await button(page, "Dismiss").click();
  await expect(button(page, "Dismiss")).toHaveCount(0);
  await expect(stock.getByRole("button", { name: "In" }), "the last saved value shows again").toHaveAttribute("aria-pressed", "true");
  await page.unrouteAll();
  const { items } = (await (await page.request.get("/api/pantry")).json()) as { items: { name: string; status: string }[] };
  expect(items.find((item) => item.name === "Verifier dismiss salt")!.status).toBe("in");
  await removePantry(page, /^Verifier dismiss salt$/);
});

test("repeated wrong passwords in the form show Too many tries, with focus in Password", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": "198.51.100.12" } });
  const page = await context.newPage();
  await page.goto("/login");
  for (let attempt = 1; attempt <= 12; attempt++) {
    await page.getByLabel("Password").fill(`verifier wrong ${attempt}`);
    const loaded = page.waitForEvent("load");
    await button(page, "Log in").click();
    await loaded;
    await expect(page.locator(".notice[role=alert]")).toBeVisible();
    if (await page.getByText(/Too many tries/).count()) break;
  }
  await expect(page.getByText(/Too many tries/)).toBeVisible();
  await expect(page.getByLabel("Password")).toBeFocused();
  await context.close();
});

/** Every visible text field and select inside `root` with no visible label of its own. */
async function unlabelled(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((root) => {
    const visible = (el: Element | null) => {
      if (!el) return false;
      const box = (el as HTMLElement).getBoundingClientRect();
      const style = getComputedStyle(el);
      return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && !el.classList.contains("sr-only") && (el.textContent ?? "").trim().length > 0;
    };
    const missing: string[] = [];
    for (const field of root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea")) {
      if (field.type === "hidden" || field.type === "checkbox" || field.type === "radio" || field.type === "file") continue;
      const box = field.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const labels = [...(field.labels ?? [])];
      const labelledBy = (field.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean).map((id) => document.getElementById(id));
      if (labels.some(visible) || labelledBy.some(visible)) continue;
      missing.push(field.getAttribute("aria-label") ?? field.getAttribute("placeholder") ?? field.outerHTML.slice(0, 80));
    }
    return missing;
  });
}

test("the card editor and the rule editor keep a visible label above every field", async ({ page }) => {
  await logIn(page);
  const personId = await ensurePerson(page, "Verifier Twelveb");
  // A card of our own, from a recipe page that doesn't exist (the save button posts the page's data).
  const saved = await page.request.post("/api/save", {
    data: { d: { title: "Verifier label soup", url: "https://recipes.example.com/verifier-label-soup", ingredients: ["2 carrots", "1 onion"], keywords: "Dinner, Main", total_time: "20 minutes", yield: "2" }, confirmed: true },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.goto("/library");
  await page.getByRole("button", { name: /Verifier label soup/ }).first().click();
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Save card" })).toBeVisible();
  const card = await unlabelled(page, ".record-view form");
  await page.getByRole("button", { name: /^Ingredients for one serving/ }).click();
  card.push(...await unlabelled(page, ".record-view form"));
  expect.soft(card, "fields in the card editor with no visible label").toEqual([]);

  expect((await page.request.post(`/api/people/${personId}/rules`, { data: { text: "peanuts", kind: "allergy" } })).ok()).toBe(true);
  await page.goto("/profile");
  await page.getByRole("button", { name: /^Verifier Twelveb/ }).first().click();
  expect(await unlabelled(page, "main")).toEqual([]);
  await page.getByRole("button", { name: /^Hard rules/ }).click();
  const rules = await unlabelled(page, "main");
  expect(rules, "fields on Profile with no visible label").toEqual([]);
});

/** Check the refusal in context, including keyboard and screen reader feedback. */
async function refuses(field: import("@playwright/test").Locator, submit: import("@playwright/test").Locator) {
  for (const [value, reason] of [["-2", /negative/], ["1,2.3", /one decimal point or one comma/], ["two", /as a number/]] as const) {
    await field.fill(value);
    await submit.click();
    await expect(field).toHaveValue(value);
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    const id = await field.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    const error = field.page().locator(`[id="${id}"]`);
    await expect(error).toHaveAttribute("role", "alert");
    await expect(error).toHaveText(reason);
    const box = (await field.boundingBox())!;
    expect((await error.boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
  }
}

test("the batch size and prep ingredient report invalid input on that field", async ({ page }) => {
  await logIn(page);
  await page.goto("/prep");
  await page.getByRole("list", { name: "Grains", exact: true }).getByRole("button", { name: /^Barley/ }).click();
  await refuses(page.getByLabel("Batches", { exact: true }), button(page, "Plan this batch"));
  await button(page, "Edit").click();
  await refuses(page.getByLabel(/^Amount of /).first(), button(page, "Save template"));
});

test("barcode amount is validated and a decimal comma is used in the grams conversion", async ({ page }) => {
  await logIn(page);
  await ensurePerson(page, "Verifier Twelveb");
  await page.goto("/notes");
  await button(page, "Scan a barcode").click();
  await page.getByLabel("Or type the number under it").fill("036000291452");
  await button(page, "Look up").click();
  const amount = page.getByLabel("How many", { exact: true });
  await refuses(amount, button(page, "Add to notes"));
  await amount.fill("1,5");
  await button(page, "Grams").click();
  await expect(page.getByLabel("Grams", { exact: true })).toHaveValue("60");
});

test("failed planning keeps the week and draft through retry, Back and Dismiss", async ({ page }) => {
  await logIn(page);
  await ensurePerson(page, "Verifier Twelveb");
  const week = "2031-01-06";
  const requests: string[] = [];
  await page.route("**/api/plan", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    requests.push(route.request().postData()!);
    await route.fulfill({ status: 503, json: { error: "Verifier planning interruption " + requests.length } });
  });
  await page.goto("/plan?week=" + week);
  const draft = page.getByLabel("What do you have?");
  await draft.fill("A bunch of kale");
  await button(page, "Make the plan").click();
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await expect(page.getByText("Verifier planning interruption 1")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Anything new?" })).toBeHidden();
  await button(page, "Try again").click();
  await expect(page.getByText("Verifier planning interruption 2")).toBeVisible();
  expect(JSON.parse(requests[0]).week).toBe(week);
  expect(requests).toEqual([requests[0], requests[0]]);
  await button(page, "Back").click();
  await expect(draft).toHaveValue("A bunch of kale");
  await button(page, "Make the plan").click();
  await expect(page.getByText("Verifier planning interruption 3")).toBeVisible();
  await button(page, "Dismiss").click();
  await expect(draft).toHaveValue("A bunch of kale");
  await expect(button(page, "Try again")).toHaveCount(0);
  expect(requests).toHaveLength(3);
  const state = await page.request.get("/api/plan?week=" + week);
  expect(state.ok()).toBe(true);
  expect((await state.json()).planned).toBe(false);
});

test("a missing barcode preserves the typed number and opens the quick log without a stale error", async ({ page }) => {
  await logIn(page);
  await ensurePerson(page, "Verifier Twelveb");
  await page.goto("/notes");
  await button(page, "Scan a barcode").click();
  const number = page.getByLabel("Or type the number under it");
  await number.fill("4006381333931");
  await button(page, "Look up").click();
  await expect(page.getByRole("heading", { name: "Barcode · No match" })).toBeVisible();
  await expect(number).toHaveValue("4006381333931");
  await expect(number).toBeEditable();
  await expect(page.getByText(/isn't in the USDA database/)).toBeVisible();
  await button(page, "Quick log").click();
  await expect(page.getByLabel(/^Quick log/)).toBeEditable();
  await expect(page.getByText(/isn't in the USDA database/)).toHaveCount(0);
  await expect(button(page, "Try again")).toHaveCount(0);
});
