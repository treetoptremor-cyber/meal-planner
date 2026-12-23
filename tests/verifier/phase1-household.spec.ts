// Verifier (phase 1): the wizard and Profile at phone size, persistence of every value,
// deleting a person, adversarial API input, and the session gate on the new routes.
// Works whether or not earlier spec files already created a household.
// VERIFIER_SCREENSHOTS=verification/phase-1 saves the screens.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

test.describe.configure({ mode: "serial" });

async function phoneLayout(page: Page, name: string) {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, [role=button]")
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.getClientRects().length > 0)
        .map((element) => ({ box: element.getBoundingClientRect(), html: element.outerHTML.slice(0, 100) }))
        .filter(({ box }) => box.width < 44 - 0.1 || box.height < 44 - 0.1)
        .map(({ box, html }) => `${Math.round(box.width)}x${Math.round(box.height)} ${html}`),
    );
  expect(small, `${name}: tap targets under 44px`).toEqual([]);
  if (process.env.VERIFIER_SCREENSHOTS) {
    await page.screenshot({
      path: path.join(process.env.VERIFIER_SCREENSHOTS, `verifier-${name}.png`),
      scale: "css",
      fullPage: true,
    });
  }
}

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });

type Person = {
  id: number;
  name: string;
  isPrimary: boolean;
  hardRules: { key: string; kind: string; terms: string[] }[];
  preferences: { diet: string; dislikes: string[]; cuisines: string[] };
  macroTargets: Record<string, number> | null;
};
async function household(page: Page) {
  const response = await page.request.get("/api/household");
  expect(response.status()).toBe(200);
  return (await response.json()) as { people: Person[]; settings: Record<string, unknown>; onboarded: boolean };
}

test("no session: every new page and API route, every method, is blocked", async ({ request }) => {
  const routes = [
    "/api/household",
    "/api/people",
    "/api/people/1",
    "/api/people/1/rules",
    "/api/rules/expand",
    "/api/settings",
    "/api/onboarding/complete",
  ];
  for (const url of routes) {
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"] as const) {
      const response = await request.fetch(url, {
        method,
        data: { name: "Mallory", text: "sesame", key: "sesame" },
        maxRedirects: 0,
      });
      expect(response.status(), `${method} ${url}`).toBe(401);
      expect(await response.text(), `${method} ${url}`).not.toMatch(/hardRules|Mallory/);
    }
  }
  for (const url of ["/onboarding", "/onboarding?step=3", "/profile"]) {
    for (const headers of [{}, { RSC: "1", "Next-Router-Prefetch": "1" }] as Record<string, string>[]) {
      const response = await request.get(url, { headers, maxRedirects: 0 });
      expect(response.status(), url).toBe(307);
      expect(await response.text()).not.toContain("hardRules");
    }
  }
});

test("wizard: two new people, rules, tastes, kitchen, at phone size", async ({ page }) => {
  await logIn(page);
  await page.goto("/onboarding");
  await expect(heading(page, "Who eats?")).toBeVisible();
  for (const name of ["Vera", "Wes"]) {
    await page.getByLabel("Add a person").fill(name);
    await button(page, "Add").click();
    await expect(page.getByLabel(`Name of ${name}`)).toBeVisible();
  }
  await phoneLayout(page, "wizard-1-people");
  await button(page, "Next").click();

  await expect(heading(page, "Hard rules")).toBeVisible();
  await button(page, "Vera").click();
  await button(page, "Sesame").click();
  await expect(button(page, "Sesame")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Wes").click();
  await button(page, "Vegan").click();
  await page.getByLabel("Something else").fill("durian");
  await page.getByLabel("Kind of rule").selectOption("avoid");
  await phoneLayout(page, "wizard-2-rules");
  await button(page, "Next").click();

  await expect(heading(page, "Check the lists")).toBeVisible();
  const vera = page.locator("section").filter({ has: heading(page, "Vera") });
  await vera.getByRole("button", { name: "Review Sesame list", exact: true }).click();
  const sesame = vera.getByRole("list", { name: "Foods blocked by Sesame" });
  await expect(sesame.getByRole("button", { name: "Remove tahini", exact: true })).toBeVisible();
  await vera.getByLabel("Add a food to Sesame").fill("Sesame snaps");
  await vera.getByRole("button", { name: "Add food", exact: true }).click();
  await expect(sesame.getByRole("button", { name: "Remove sesame snap", exact: true })).toBeVisible();
  await phoneLayout(page, "wizard-3-review");
  await button(page, "Next").click();

  await expect(heading(page, "Tastes and targets")).toBeVisible();
  await button(page, "Vera").click();
  await page.getByLabel("Eating style").fill("pescatarian-ish");
  await page.getByLabel("Dislikes").fill("okra, liver");
  await button(page, "Korean").click();
  await page.getByLabel("Other cuisines").fill("Peruvian");
  await page.getByLabel("Calories (kcal)").fill("1800");
  await page.getByLabel("Fiber (g)").fill("30");
  await phoneLayout(page, "wizard-4-tastes");
  await button(page, "Next").click();

  await expect(heading(page, "Your kitchen")).toBeVisible();
  await button(page, "Metric (g, ml)").click();
  await page.getByLabel("Weekday cooking limit").fill("40");
  await page.getByLabel("Weekend cooking limit").fill("120");
  await button(page, "Slow cooker").click();
  await page.getByLabel("Other equipment").fill("Dutch oven");
  await button(page, "Leftovers from the previous dinner").click();
  await phoneLayout(page, "wizard-5-kitchen");
  await button(page, "Finish setup").click();
  await expect(page.getByText(/Cooking for .*Vera, Wes\./)).toBeVisible();
  await phoneLayout(page, "home-after-setup");

  const saved = await household(page);
  expect(saved.onboarded).toBe(true);
  expect(saved.people.filter((p) => p.isPrimary)).toHaveLength(1);
  const v = saved.people.find((p) => p.name === "Vera")!;
  expect(v.hardRules.find((r) => r.key === "sesame")!.terms).toEqual(
    expect.arrayContaining(["tahini", "sesame snap"]),
  );
  expect(v.preferences).toEqual({ diet: "pescatarian-ish", dislikes: ["okra", "liver"], cuisines: ["Korean", "Peruvian"] });
  expect(v.macroTargets).toEqual({ kcal: 1800, fiber: 30 });
  const w = saved.people.find((p) => p.name === "Wes")!;
  expect(w.hardRules.map((r) => r.key).sort()).toEqual(["durian", "vegan"]);
  expect(w.hardRules.find((r) => r.key === "vegan")!.terms).toEqual(
    expect.arrayContaining(["ghee", "fish sauce", "worcestershire", "pesto"]),
  );
  expect(saved.settings).toMatchObject({
    units: "metric",
    maxCookMinutesWeekday: 40,
    maxCookMinutesWeekend: 120,
    leftoversDefault: true,
  });
  expect(saved.settings.equipment).toEqual(expect.arrayContaining(["Slow cooker", "Dutch oven"]));
});

test("profile: values survive a reload, are editable, and edits survive a reload", async ({ page }) => {
  await logIn(page);
  await page.goto("/profile");
  await page.reload();
  await expect(heading(page, "Profile")).toBeVisible();
  await phoneLayout(page, "profile");

  await page.getByRole("button", { name: /^Vera/ }).click();
  await expect(page.getByLabel("Name of Vera")).toHaveValue("Vera");
  await button(page, "Tastes and targets").click();
  await expect(page.getByLabel("Eating style")).toHaveValue("pescatarian-ish");
  await expect(page.getByLabel("Dislikes")).toHaveValue("okra, liver");
  await expect(button(page, "Korean")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Other cuisines")).toHaveValue("Peruvian");
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("1800");
  await expect(page.getByLabel("Fiber (g)")).toHaveValue("30");
  await button(page, "Profile").click();
  await page.getByRole("button", { name: /^Kitchen and units/ }).click();
  await expect(button(page, "Metric (g, ml)")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Weekday cooking limit")).toHaveValue("40");
  await expect(page.getByLabel("Weekend cooking limit")).toHaveValue("120");
  await expect(button(page, "Slow cooker")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Other equipment")).toHaveValue(/Dutch oven/);
  await expect(button(page, "Leftovers from the previous dinner")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Profile").click();
  await page.getByRole("button", { name: /^Vera/ }).click();
  await page.getByRole("button", { name: /^Hard rules/ }).click();
  await button(page, "Review Sesame list").click();
  await expect(button(page, "Remove sesame snap")).toBeVisible();
  await phoneLayout(page, "profile-person");

  // Edit every kind of value.
  await button(page, "Profile").click();
  await page.getByRole("button", { name: /^Vera/ }).click();
  await page.getByLabel("Name of Vera").fill("Veronica");
  await button(page, "Save").click();
  await expect(page.getByLabel("Name of Veronica")).toBeVisible();
  await page.getByRole("button", { name: /^Hard rules/ }).click();
  await button(page, "Review Sesame list").click();
  await button(page, "Remove sesame snap").click();
  await expect(button(page, "Remove sesame snap")).toHaveCount(0);
  await button(page, "Profile").click();
  await page.getByRole("button", { name: /^Veronica/ }).click();
  await page.getByRole("button", { name: /^Hard rules/ }).click();
  await page.getByLabel("Something else").fill("kiwi");
  await page.getByLabel("Kind of rule").selectOption("allergy");
  await button(page, "Add rule").click();
  await expect(button(page, "Review Kiwi list")).toBeVisible();
  await button(page, "Profile").click();
  await page.getByRole("button", { name: /^Veronica/ }).click();
  await button(page, "Tastes and targets").click();
  await page.getByLabel("Eating style").fill("");
  await page.getByLabel("Dislikes").fill("okra");
  await button(page, "Korean").click();
  await page.getByLabel("Calories (kcal)").fill("2000");
  await page.getByLabel("Fiber (g)").fill("");
  await button(page, "Save tastes for Veronica").click();
  await expect(page.getByText("Saved.").first()).toBeVisible();
  await button(page, "Profile").click();
  await page.getByRole("button", { name: /^Kitchen and units/ }).click();
  await button(page, "US (cups, lb)").click();
  await page.getByLabel("Weekday cooking limit").fill("30");
  await button(page, "Slow cooker").click();
  await button(page, "A separate idea each day").click();
  await button(page, "Save kitchen settings").click();
  await expect(page.getByText("Saved.").last()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Saving" })).toHaveCount(0);

  await page.reload();
  await page.getByRole("button", { name: /^Veronica/ }).click();
  await button(page, "Tastes and targets").click();
  await expect(page.getByLabel("Eating style")).toHaveValue("");
  await expect(page.getByLabel("Dislikes")).toHaveValue("okra");
  await expect(button(page, "Korean")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByLabel("Calories (kcal)")).toHaveValue("2000");
  await expect(page.getByLabel("Fiber (g)")).toHaveValue("");
  await button(page, "Profile").click();
  await page.getByRole("button", { name: /^Kitchen and units/ }).click();
  await expect(button(page, "US (cups, lb)")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Weekday cooking limit")).toHaveValue("30");
  await expect(button(page, "Slow cooker")).toHaveAttribute("aria-pressed", "false");
  await expect(button(page, "A separate idea each day")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Profile").click();
  await page.getByRole("button", { name: /^Veronica/ }).click();
  await page.getByRole("button", { name: /^Hard rules/ }).click();
  await button(page, "Review Sesame list").click();
  await expect(button(page, "Remove tahini")).toBeVisible();
  await expect(button(page, "Remove sesame snap")).toHaveCount(0);
  const v = (await household(page)).people.find((p) => p.name === "Veronica")!;
  expect(v.hardRules.find((r) => r.key === "kiwi")).toMatchObject({ kind: "allergy" });
  expect(v.macroTargets).toEqual({ kcal: 2000 });
});

test("deleting a person through the UI removes them and their rules", async ({ page }) => {
  await logIn(page);
  await page.goto("/profile");
  await page.getByRole("button", { name: /^Wes/ }).click();
  await button(page, "Remove Wes").click();
  await button(page, "Tap again to remove Wes").click();
  await expect(page.getByLabel("Name of Wes")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Wes/ })).toHaveCount(0);
  const after = await household(page);
  expect(after.people.map((p) => p.name)).not.toContain("Wes");
  expect(JSON.stringify(after)).not.toContain("durian");
  expect(after.people.filter((p) => p.isPrimary)).toHaveLength(1);
});

test("signed-in API rejects bad input with 4xx JSON, never 500", async ({ page }) => {
  await logIn(page);
  const api = page.request;
  const id = (await household(page)).people[0].id;
  const cases: [string, string, unknown, number][] = [
    ["POST", "/api/people", { name: "" }, 400],
    ["POST", "/api/people", { name: "   " }, 400],
    ["POST", "/api/people", { name: "x".repeat(41) }, 400],
    ["POST", "/api/people", { name: "Eve", isPrimary: true }, 400],
    ["POST", "/api/people", "not json", 400],
    ["PATCH", "/api/people/abc", { name: "Eve" }, 400],
    ["PATCH", "/api/people/-1", { name: "Eve" }, 400],
    ["PATCH", "/api/people/99999999999", { name: "Eve" }, 400],
    ["PATCH", "/api/people/999999", { name: "Eve" }, 404],
    ["PATCH", `/api/people/${id}`, { isPrimary: false }, 400],
    ["PATCH", `/api/people/${id}`, { macroTargets: { kcal: -5 } }, 400],
    ["PATCH", `/api/people/${id}`, { macroTargets: { kcal: "2000" } }, 400],
    ["PATCH", `/api/people/${id}`, { preferences: { diet: "x", dislikes: "nope", cuisines: [] } }, 400],
    ["POST", `/api/people/${id}/rules`, { text: "" }, 400],
    ["POST", `/api/people/${id}/rules`, { text: "!!!" }, 400],
    ["POST", `/api/people/${id}/rules`, { text: "sesame", kind: "religious" }, 400],
    ["PATCH", `/api/people/${id}/rules`, { key: "no-such-rule", add: ["x"] }, 404],
    ["DELETE", "/api/people/999999", undefined, 404],
    ["PUT", "/api/settings", { maxCookMinutesWeekday: 4 }, 400],
    ["PUT", "/api/settings", { maxCookMinutesWeekend: 10000 }, 400],
    ["PUT", "/api/settings", { units: "imperial" }, 400],
    ["PUT", "/api/settings", { __proto__: { polluted: true }, nope: 1 }, 400],
  ];
  for (const [method, url, data, status] of cases) {
    const response = await api.fetch(url, {
      method,
      ...(typeof data === "string"
        ? { data, headers: { "content-type": "application/json" } }
        : data === undefined
          ? {}
          : { data }),
    });
    expect(response.status(), `${method} ${url} ${JSON.stringify(data)}`).toBe(status);
    expect(typeof (await response.json()).error).toBe("string");
  }
  // A markup name is stored as text and rendered inert.
  let dialogs = 0;
  page.on("dialog", (dialog) => {
    dialogs++;
    void dialog.dismiss();
  });
  const evil = `<img src=x onerror=alert(1)>`;
  expect((await api.post("/api/people", { data: { name: evil } })).status()).toBe(200);
  await page.goto("/profile");
  await expect(page.getByRole("button", { name: new RegExp(`^${evil.replace(/[()]/g, "\\$&")}`) })).toBeVisible();
  expect(dialogs).toBe(0);
  const added = (await household(page)).people.find((p) => p.name === evil)!;
  expect((await api.delete(`/api/people/${added.id}`)).status()).toBe(200);
  expect((await household(page)).people.filter((p) => p.isPrimary)).toHaveLength(1);
});
