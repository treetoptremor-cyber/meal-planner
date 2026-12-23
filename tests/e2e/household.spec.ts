import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "./env";
import { goTo } from "./nav";

// One household, set up through the wizard and then edited. The tests run in order.
test.describe.configure({ mode: "serial" });

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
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

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

test("the new household API routes need a session", async ({ request }) => {
  const calls = [
    ["GET", "/api/household"],
    ["POST", "/api/people"],
    ["PATCH", "/api/people/1"],
    ["DELETE", "/api/people/1"],
    ["POST", "/api/people/1/rules"],
    ["PATCH", "/api/people/1/rules"],
    ["DELETE", "/api/people/1/rules"],
    ["POST", "/api/rules/expand"],
    ["PUT", "/api/settings"],
    ["POST", "/api/onboarding/complete"],
  ];
  for (const [method, url] of calls) {
    const response = await request.fetch(url, { method, data: { name: "Mallory" }, maxRedirects: 0 });
    expect(response.status(), `${method} ${url}`).toBe(401);
  }
  for (const url of ["/onboarding", "/profile"]) {
    expect((await request.get(url, { maxRedirects: 0 })).status(), url).toBe(307);
  }
});

test("completes the setup wizard on a phone", async ({ page }) => {
  await logIn(page);
  await page.getByRole("link", { name: "Set up your household" }).click();

  await expect(heading(page, "Who eats?")).toBeVisible();
  await button(page, "Next").click();
  await expect(page.getByRole("alert").filter({ hasText: "at least one person" })).toBeVisible();
  await button(page, "Dismiss").click();
  await page.getByLabel("Add a person").fill("Sam");
  await button(page, "Add").click();
  await expect(page.getByLabel("Name of Sam")).toBeVisible();
  // Typed but not added: "Next" must not lose it.
  await page.getByLabel("Add a person").fill("Alex");
  await checkPhoneLayout(page, "wizard-1-people");
  await button(page, "Next").click();

  await expect(heading(page, "Hard rules")).toBeVisible();
  await button(page, "Sesame").click();
  await expect(page.getByText(/Allergy · \d+ foods blocked/)).toBeVisible();
  await button(page, "Alex").click();
  await button(page, "Vegetarian").click();
  await page.getByLabel("Something else").fill("cilantro");
  await checkPhoneLayout(page, "wizard-2-rules");
  await button(page, "Next").click();

  await expect(heading(page, "Check the lists")).toBeVisible();
  await button(page, "Review Sesame list").click();
  const sesame = page.getByRole("list", { name: "Foods blocked by Sesame" });
  await expect(sesame.getByRole("button", { name: "Remove tahini" })).toBeVisible();
  await expect(sesame.getByRole("button", { name: "Remove sesame ginger dressing" })).toContainText("AI");
  await expect(button(page, "Review Cilantro list")).toBeVisible();
  await expect(page.getByRole("button", { name: "Get AI suggestions" })).toHaveCount(0);
  await page.getByLabel("Add a food to Sesame").fill("Benne wafers");
  await button(page, "Add food").click();
  await expect(sesame.getByRole("button", { name: "Remove benne wafer" })).toBeVisible();
  await checkPhoneLayout(page, "wizard-3-review");

  // A reload stays on the same step, with everything saved.
  await page.reload();
  await expect(heading(page, "Check the lists")).toBeVisible();
  await button(page, "Review Sesame list").click();
  await expect(page.getByRole("button", { name: "Remove benne wafer" })).toBeVisible();
  await button(page, "Next").click();

  await expect(heading(page, "Tastes and targets")).toBeVisible();
  await page.getByLabel("Eating style").fill("high protein");
  await page.getByLabel("Dislikes").fill("olives, beets");
  await button(page, "Thai").click();
  await page.getByLabel("Other cuisines").fill("Ethiopian");
  await page.getByLabel("Calories (kcal)").fill("2200");
  await page.getByLabel("Protein (g)").fill("lots");
  await button(page, "Next").click();
  await expect(page.getByRole("alert").filter({ hasText: "Protein (g) as a number" })).toBeVisible();
  await expect(page.getByLabel("Protein (g)")).toBeFocused();
  await page.getByLabel("Protein (g)").fill("120");
  await checkPhoneLayout(page, "wizard-4-tastes");
  await button(page, "Next").click();

  await expect(heading(page, "Your kitchen")).toBeVisible();
  await button(page, "Metric (g, ml)").click();
  await page.getByLabel("Weekday cooking limit").fill("25");
  await page.getByLabel("Weekend cooking limit").fill("90");
  await button(page, "Air fryer").click();
  await page.getByLabel("Other equipment").fill("Wok");
  await button(page, "A separate idea each day").click();
  await checkPhoneLayout(page, "wizard-5-kitchen");
  await button(page, "Finish setup").click();

  await expect(page.getByText("Cooking for Sam, Alex.")).toBeVisible();
  await checkPhoneLayout(page, "home-after-setup");
});

test("every value survives a reload and can be edited", async ({ page }) => {
  await logIn(page);
  await goTo(page, "Profile");
  await expect(heading(page, "Profile")).toBeVisible();
  await page.reload();
  await expect(button(page, "Add a person")).toBeEnabled();
  await checkPhoneLayout(page, "profile");

  await page.getByRole("button", { name: /^Sam Primary · Sesame/ }).click();
  await expect(page.getByLabel("Name of Sam")).toHaveValue("Sam");
  await button(page, "Tastes and targets").click();
  await expect(page.getByLabel("Eating style")).toHaveValue("high protein");
  await expect(page.getByLabel("Dislikes")).toHaveValue("olives, beets");
  await expect(button(page, "Thai")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Other cuisines")).toHaveValue("Ethiopian");
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("2200");
  await expect(page.getByLabel("Protein (g)")).toHaveValue("120");
  await expect(page.getByLabel("Fat (g)")).toHaveValue("");
  await button(page, "Profile").click();
  await button(page, /^Kitchen and units/).click();
  await expect(button(page, "Metric (g, ml)")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Weekday cooking limit")).toHaveValue("25");
  await expect(page.getByLabel("Weekend cooking limit")).toHaveValue("90");
  await expect(button(page, "Air fryer")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Other equipment")).toHaveValue("Wok");
  await expect(button(page, "A separate idea each day")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Profile").click();
  await button(page, /^Sam Primary/).click();
  await button(page, /^Hard rules/).click();
  await button(page, "Review Sesame list").click();
  await checkPhoneLayout(page, "profile-person");

  await button(page, "Remove benne wafer").click();
  await expect(button(page, "Remove benne wafer")).toHaveCount(0);
  await button(page, "Profile").click();
  await button(page, /^Sam Primary/).click();
  await button(page, "Tastes and targets").click();
  await page.getByLabel("Eating style").fill("mediterranean");
  await page.getByLabel("Calories (kcal)").fill("");
  await page.getByLabel("Protein (g)").fill("");
  await button(page, "Save tastes for Sam").click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await button(page, "Profile").click();
  await button(page, /^Sam Primary/).click();
  await button(page, /^Hard rules/).click();
  await button(page, "Egg").click();
  await expect(button(page, "Review Egg list")).toBeVisible();
  await expect(page.getByRole("button", { name: "Get AI suggestions" })).toHaveCount(0);
  await button(page, "Profile").click();
  await button(page, /^Sam Primary/).click();
  await page.getByLabel("Name of Sam").fill("Samira");
  await button(page, "Save").click();
  await expect(page.getByLabel("Name of Samira")).toBeVisible();
  await button(page, "Close").click();
  await button(page, /^Kitchen and units/).click();
  await page.getByLabel("Weekday cooking limit").fill("2");
  await button(page, "Save kitchen settings").click();
  await expect(page.getByRole("alert").filter({ hasText: "at least 5" })).toBeVisible();
  await expect(page.getByLabel("Weekday cooking limit")).toBeFocused();
  await page.getByLabel("Weekday cooking limit").fill("35");
  await button(page, "US (cups, lb)").click();
  await button(page, "Save kitchen settings").click();
  await expect(page.getByText("Saved.").last()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Saving" })).toHaveCount(0);

  await page.reload();
  await page.getByRole("button", { name: /^Samira Primary · Sesame, Egg/ }).click();
  await button(page, "Tastes and targets").click();
  await expect(page.getByLabel("Eating style")).toHaveValue("mediterranean");
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("");
  await button(page, "Profile").click();
  await button(page, /^Kitchen and units/).click();
  await expect(page.getByLabel("Weekday cooking limit")).toHaveValue("35");
  await expect(button(page, "US (cups, lb)")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Profile").click();
  await button(page, /^Samira Primary/).click();
  await button(page, /^Hard rules/).click();
  await button(page, "Review Sesame list").click();
  await expect(button(page, "Remove tahini")).toBeVisible();
  await expect(button(page, "Remove benne wafer")).toHaveCount(0);
});

test("adds, makes primary and removes people", async ({ page }) => {
  await logIn(page);
  await page.goto("/profile");
  const longName = "Bartholomew-Maximilian Featherstonehaugh";
  await button(page, "Add a person").click();
  await page.getByLabel("Add a person").fill(longName);
  await button(page, "Add").click();
  await page.getByRole("button", { name: new RegExp(`^${longName}`) }).click();
  await button(page, `Make ${longName} primary`).click();
  await expect(button(page, "Primary person")).toHaveAttribute("aria-pressed", "true");
  await checkPhoneLayout(page, "profile-new-person");

  // Removing takes two taps, and hands "primary" to someone else.
  await button(page, `Remove ${longName}`).click();
  await expect(page.getByLabel(`Name of ${longName}`)).toBeVisible();
  await button(page, `Tap again to remove ${longName}`).click();
  await expect(page.getByLabel(`Name of ${longName}`)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Samira Primary/ })).toBeVisible();

  const household = await (await page.request.get("/api/household")).json();
  expect(household.people.map((person: { name: string }) => person.name)).toEqual(["Samira", "Alex"]);
});

test("shows current values after going Back", async ({ page }) => {
  await logIn(page);
  await goTo(page, "Profile");
  await button(page, "Add a person").click();
  await page.getByLabel("Add a person").fill("Robin");
  await button(page, "Add").click();
  await expect(page.getByRole("button", { name: /^Robin/ })).toBeVisible();
  await button(page, "Profile").click();
  await button(page, /^Kitchen and units/).click();
  await page.getByLabel("Weekend cooking limit").fill("75");
  await button(page, "Save kitchen settings").click();
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.getByRole("link", { name: "Déjeuner", exact: true }).click();
  await expect(heading(page, "Your week")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: /^Robin/ })).toBeVisible();
  await button(page, /^Kitchen and units/).click();
  await expect(page.getByLabel("Weekend cooking limit")).toHaveValue("75");

  // And the other way round: Back to a home page that was shown before a change.
  await page.getByRole("link", { name: "Déjeuner", exact: true }).click();
  await expect(page.getByText(/Cooking for .*Robin\./)).toBeVisible();
  await goTo(page, "Profile");
  await page.getByRole("button", { name: /^Robin/ }).click();
  await page.getByLabel("Name of Robin").fill("Robyn");
  await button(page, "Save").click();
  await expect(page.getByLabel("Name of Robyn")).toBeVisible();
  await page.goBack();
  await expect(page.getByText(/Cooking for .*Robyn\./)).toBeVisible();
  await page.goForward();
  await page.getByRole("button", { name: /^Robyn/ }).click();
  await button(page, "Make Robyn primary").waitFor();
  await page.getByLabel("Name of Robyn").fill("Robin");
  await button(page, "Save").click();
  await expect(page.getByLabel("Name of Robin")).toBeVisible();
});

test("a failed AI suggestion shows an error and can be retried", async ({ page }) => {
  let fail = true;
  await page.route("**/api/rules/expand", (route) =>
    fail ? route.fulfill({ status: 502, json: { error: "The AI service could not be reached." } }) : route.continue(),
  );
  await logIn(page);
  await page.goto("/onboarding?step=2");
  await button(page, "Robin").click();
  await button(page, "Soy").click();
  await button(page, "Next").click();

  await expect(heading(page, "Check the lists")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "built-in lists still apply" })).toBeVisible();
  await expect(button(page, "Get AI suggestions")).toBeVisible();
  await button(page, "Review Soy list").click();
  await expect(button(page, "Remove tofu")).toBeVisible();
  await checkPhoneLayout(page, "wizard-3-ai-unavailable");

  fail = false;
  await button(page, "Try again").click();
  await expect(button(page, "Get AI suggestions")).toHaveCount(0);
  await expect(page.getByRole("alert").filter({ hasText: "built-in lists" })).toHaveCount(0);
});

/** Drops the next request of this method to this path, as a lost connection would. */
async function dropOnce(page: Page, path: string | RegExp, method: string) {
  let dropped = false;
  await page.route(
    (url) => (typeof path === "string" ? url.pathname === path : path.test(url.pathname)),
    (route) => {
      if (dropped || route.request().method() !== method) return route.fallback();
      dropped = true;
      return route.abort("connectionreset");
    },
  );
}

async function retry(page: Page) {
  const alert = page.getByRole("alert").filter({ hasText: "Couldn't reach the app" });
  await expect(alert).toBeVisible();
  await button(page, "Try again").click();
  await expect(alert).toHaveCount(0);
}

type Saved = { people: { id: number; name: string; hardRules: { label: string; terms: string[] }[] }[] };
const savedPeople = async (page: Page) => ((await (await page.request.get("/api/household")).json()) as Saved).people;
const savedNamed = async (page: Page, name: string) => (await savedPeople(page)).filter((person) => person.name === name);

async function removeNamed(page: Page, ...names: string[]) {
  for (const person of await savedPeople(page)) {
    if (names.includes(person.name)) await page.request.delete(`/api/people/${person.id}`);
  }
}

test("a successful Try again finishes the action on the profile", async ({ page }) => {
  await logIn(page);
  await page.goto("/profile");
  try {
    await dropOnce(page, "/api/people", "POST");
    await button(page, "Add a person").click();
    await page.getByLabel("Add a person").fill("Retry One");
    await button(page, "Add").click();
    await retry(page);
    await expect(page.getByLabel("Add a person")).toHaveValue("");
    expect(await savedNamed(page, "Retry One")).toHaveLength(1);

    await page.getByRole("button", { name: /^Retry One/ }).click();
    await dropOnce(page, /^\/api\/people\/\d+$/, "PATCH");
    await page.getByLabel("Name of Retry One").fill("Retry Two");
    await button(page, "Save").click();
    await retry(page);
    await expect(page.getByLabel("Name of Retry Two")).toHaveValue("Retry Two");
    await expect(button(page, "Save")).toHaveCount(0);

    // A retried rule still asks for AI suggestions.
    await dropOnce(page, /\/rules$/, "POST");
    await button(page, /^Hard rules/).click();
    await page.getByLabel("Something else").fill("kiwi");
    await button(page, "Add rule").click();
    const suggestions = page.waitForResponse("**/api/rules/expand");
    await retry(page);
    await suggestions;
    await expect(page.getByLabel("Something else")).toHaveValue("");

    await button(page, "Review Kiwi list").click();
    await dropOnce(page, /\/rules$/, "PATCH");
    await page.getByLabel("Add a food to Kiwi").fill("kiwi jam");
    await button(page, "Add food").click();
    await retry(page);
    await expect(page.getByLabel("Add a food to Kiwi")).toHaveValue("");

    await dropOnce(page, /^\/api\/people\/\d+$/, "PATCH");
    await button(page, "Profile").click();
    await button(page, /^Retry Two/).click();
    await button(page, "Tastes and targets").click();
    await page.getByLabel("Eating style").fill("plain");
    await button(page, "Save tastes for Retry Two").click();
    await retry(page);
    await expect(page.getByText("Saved.")).toBeVisible();

    // Something typed after the failure is kept, and not reported as saved.
    await dropOnce(page, /^\/api\/people\/\d+$/, "PATCH");
    await page.getByLabel("Eating style").fill("spicy");
    await button(page, "Save tastes for Retry Two").click();
    await expect(button(page, "Try again")).toBeVisible();
    await page.getByLabel("Eating style").fill("spicy and sour");
    await retry(page);
    await expect(page.getByLabel("Eating style")).toHaveValue("spicy and sour");
    await expect(page.getByText("Saved.")).toHaveCount(0);

    await dropOnce(page, "/api/settings", "PUT");
    await button(page, "Profile").click();
    await button(page, /^Kitchen and units/).click();
    await button(page, "Save kitchen settings").click();
    await retry(page);
    await expect(page.getByText("Saved.")).toBeVisible();
  } finally {
    await removeNamed(page, "Retry One", "Retry Two");
  }
});

test("in setup, Try again finishes the whole step without adding anyone twice", async ({ page }) => {
  await logIn(page);
  await page.goto("/onboarding?step=1");
  try {
    // The new person saves, then the rename after it fails.
    const [first] = await savedPeople(page);
    await dropOnce(page, `/api/people/${first.id}`, "PATCH");
    await page.getByLabel(`Name of ${first.name}`).fill(`${first.name} B`);
    await page.getByLabel("Add a person").fill("Retry Three");
    await button(page, "Next").click();
    await retry(page);
    await expect(heading(page, "Hard rules")).toBeVisible();
    expect(await savedNamed(page, "Retry Three")).toHaveLength(1);
    expect(await savedNamed(page, `${first.name} B`)).toHaveLength(1);
    await page.request.patch(`/api/people/${first.id}`, { data: { name: first.name } });

    // A rule still in the box when Next is tapped.
    await page.reload();
    await button(page, "Retry Three").click();
    await dropOnce(page, /\/rules$/, "POST");
    await page.getByLabel("Something else").fill("papaya");
    await button(page, "Next").click();
    await retry(page);
    await expect(heading(page, "Check the lists")).toBeVisible();
    expect((await savedNamed(page, "Retry Three"))[0].hardRules.map((rule) => rule.label)).toEqual(["Papaya"]);

    // Leaving a step drops its "Try again".
    await button(page, "Back").click();
    await button(page, "Retry Three").click();
    await dropOnce(page, /\/rules$/, "POST");
    await page.getByLabel("Something else").fill("guava");
    await button(page, "Next").click();
    await expect(button(page, "Try again")).toBeVisible();
    await button(page, "Back").click();
    await expect(heading(page, "Who eats?")).toBeVisible();
    await expect(button(page, "Try again")).toHaveCount(0);
  } finally {
    await removeNamed(page, "Retry Three");
  }
});
