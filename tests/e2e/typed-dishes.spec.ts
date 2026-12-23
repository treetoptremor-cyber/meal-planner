// Typing dishes in for several meals, saving them together, and the question asked first when one
// breaks a hard rule. Uses far-off weeks so no other spec meets its meals. Earlier specs leave people
// with rules behind, so a dish that is meant to be safe has no meat, fish or common allergen in it.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { PlanState } from "../../src/lib/plan/types";
import { E2E_OWNER } from "./env";
import { openWeekMeals } from "./plan-navigation";

const WEEK = "2033-05-02";
/** Planned with leftover lunches on. A week already planned stays as it is, so it is one of its own. */
const LEFTOVERS_WEEK = "2033-06-06";

async function weekPlan(request: APIRequestContext, week = WEEK): Promise<PlanState> {
  return (await request.get(`/api/plan?week=${week}`)).json();
}

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  const household = await (await page.request.get("/api/household")).json();
  if (!household.people.length) await page.request.post("/api/people", { data: { name: "Tess" } });
  await page.request.post("/api/onboarding/complete");
}

async function openPlanned(page: Page, week: string) {
  expect((await page.request.post("/api/plan", { data: { week } })).ok()).toBe(true);
  await page.goto(`/?week=${week}`);
  await openWeekMeals(page);
}

async function start(page: Page) {
  await logIn(page);
  await openPlanned(page, WEEK);
}

const meal = (page: Page, name: string) => page.getByRole("listitem", { name, exact: true });

async function typeDish(page: Page, name: string, text: string) {
  await meal(page, name).locator(".meal-head").click();
  await meal(page, name).getByRole("button", { name: "Swap", exact: true }).click();
  await page.getByRole("dialog", { name: "Swap" }).getByRole("button", { name: /^Type your own dish/ }).click();
  const sheet = page.getByRole("dialog", { name: "Type your own dish" });
  await sheet.getByRole("button", { name: "Use this dish" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("Type the name of a dish.");
  await sheet.getByLabel("Your dish").fill(text);
  await sheet.getByRole("button", { name: "Use this dish" }).click();
  await expect(sheet).toBeHidden();
  await expect(meal(page, name)).toContainText("Not saved yet");
}

test("two typed dishes are saved together and join the library", async ({ page }) => {
  await start(page);
  await typeDish(page, "Wednesday dinner", "Harissa squash traybake");
  await typeDish(page, "Thursday dinner", "Leek and butter bean stew");
  // Nothing is sent until Save, and the drafts outlive the page.
  const before = await weekPlan(page.request);
  expect(before.days[2].meals[2].title).not.toBe("Harissa squash traybake");
  await page.reload();
  await openWeekMeals(page);
  await expect(meal(page, "Wednesday dinner").getByTestId("typed-dish")).toHaveText("Harissa squash traybake");

  let posts = 0;
  page.on("request", (request) => (posts += Number(request.method() === "POST" && request.url().endsWith("/api/plan/typed"))));
  await page.getByRole("button", { name: "Save 2 dishes" }).click();
  await expect(meal(page, "Wednesday dinner").getByTestId("meal-title")).toHaveText("Harissa squash traybake");
  await expect(meal(page, "Thursday dinner").getByTestId("meal-title")).toHaveText("Leek and butter bean stew");
  await expect(page.getByRole("button", { name: /^Save \d+ dish/ })).toHaveCount(0);
  expect(posts).toBe(1);

  await page.goto("/library");
  await expect(page.getByRole("list", { name: "Recipes" }).getByText("Harissa squash traybake")).toBeVisible();
});

test("a draft can be taken back, and Discard asks first", async ({ page }) => {
  await start(page);
  await typeDish(page, "Friday dinner", "Plum tart");
  await typeDish(page, "Saturday dinner", "Beet soup");
  // The open meal shows what can be done with the draft.
  await meal(page, "Friday dinner").getByRole("button", { name: "Keep the planned meal" }).click();
  await expect(meal(page, "Friday dinner").getByTestId("typed-dish")).toHaveCount(0);
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save 1 dish" })).toBeVisible();
  await page.getByRole("button", { name: "Discard 1 dish?" }).click();
  await expect(page.getByText("Not saved yet")).toHaveCount(0);
});

test("a dish that breaks an allergy is planned only after a warning, which stays on the meal", async ({ page }) => {
  await start(page);
  const added = await page.request.post("/api/people", { data: { name: "Pim" } });
  expect(added.ok()).toBe(true);
  const { people } = await (await page.request.get("/api/household")).json();
  const pim = people.find((person: { name: string }) => person.name === "Pim");
  try {
    await page.request.post(`/api/people/${pim.id}/rules`, { data: { text: "peanut", kind: "allergy" } });
    await page.reload();
    await openWeekMeals(page);
    await typeDish(page, "Friday dinner", "Noodles with peanuts");
    await page.getByRole("button", { name: "Save 1 dish" }).click();
    const warning = page.getByRole("dialog", { name: "Not safe for Pim" });
    await expect(warning).toContainText("Noodles with peanuts · Friday dinner");
    await warning.getByRole("button", { name: "Go back" }).click();
    await expect(meal(page, "Friday dinner")).toContainText("Not saved yet");
    expect((await weekPlan(page.request)).days[4].meals[2].title).not.toBe("Noodles with peanuts");

    await page.getByRole("button", { name: "Save 1 dish" }).click();
    await warning.getByRole("button", { name: "Plan it anyway" }).click();
    await expect(meal(page, "Friday dinner").getByTestId("meal-title")).toHaveText("Noodles with peanuts");
    await expect(meal(page, "Friday dinner")).toContainText("Not safe for Pim");
  } finally {
    await page.request.delete(`/api/people/${pim.id}`);
  }
});

test("a dinner that doesn't keep says what happened to the next day's lunch", async ({ page }) => {
  await logIn(page);
  // Earlier specs may have turned leftover lunches off.
  const { settings } = await (await page.request.get("/api/household")).json();
  expect((await page.request.put("/api/settings", { data: { leftoversDefault: true } })).ok()).toBe(true);
  try {
    await openPlanned(page, LEFTOVERS_WEEK);
    expect((await weekPlan(page.request, LEFTOVERS_WEEK)).days[2].meals[1]).toMatchObject({ slot: "lunch", kind: "leftover" });
    await typeDish(page, "Tuesday dinner", "Sushi");
    await page.getByRole("button", { name: "Save 1 dish" }).click();
    const told = page.getByRole("dialog", { name: "Lunch changed too" });
    await expect(told).toContainText("Sushi doesn't keep overnight, so Wednesday's lunch");
    await told.getByRole("button", { name: "Got it" }).click();
    await expect(told).toBeHidden();
    await expect(meal(page, "Tuesday dinner").getByTestId("meal-title")).toHaveText("Sushi");
    await expect(meal(page, "Wednesday lunch")).not.toContainText("Leftovers");
    expect((await weekPlan(page.request, LEFTOVERS_WEEK)).days[2].meals[1]).toMatchObject({ slot: "lunch", kind: "idea" });
  } finally {
    await page.request.put("/api/settings", { data: { leftoversDefault: settings.leftoversDefault } });
  }
});
