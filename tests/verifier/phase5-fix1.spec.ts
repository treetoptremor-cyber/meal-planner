// Verifier (phase 5, fix round 1): phase 1's rule screens with the long built-in lists, at
// 375x812. VERIFIER_SCREENSHOTS=verification/phase-5 saves the screens.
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
    await page.screenshot({ path: path.join(process.env.VERIFIER_SCREENSHOTS, `verifier-${name}.png`), scale: "css" });
  }
}

async function logIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
type Person = { id: number; name: string; hardRules: { key: string; terms: string[]; listVersion?: number }[] };
const peopleOf = async (page: Page) => ((await (await page.request.get("/api/household")).json()) as { people: Person[] }).people;

test("profile: the vegan list (hundreds of foods) is usable at phone size; removing a food survives a reload", async ({ page }) => {
  await logIn(page);
  const name = `Fixer${Date.now() % 100000}`;
  expect((await page.request.post("/api/people", { data: { name } })).status()).toBe(200);
  const person = (await peopleOf(page)).find((candidate) => candidate.name === name)!;
  const added = await page.request.post(`/api/people/${person.id}/rules`, { data: { text: "vegan", kind: "diet" } });
  expect(added.status()).toBe(200);
  const vegan = (await peopleOf(page)).find((candidate) => candidate.id === person.id)!.hardRules.find((rule) => rule.key === "vegan")!;
  expect(vegan.terms.length).toBeGreaterThan(800);
  expect(vegan.terms).toContain("goat");

  await page.goto("/profile");
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: /^Hard rules/ }).click();
  await expect(page.getByText(new RegExp(`${vegan.terms.length} foods blocked`))).toBeVisible();
  await phoneLayout(page, "fix1-profile-vegan-rule");
  const started = Date.now();
  await button(page, "Review Vegan list").click();
  const list = page.getByRole("list", { name: "Foods blocked by Vegan" });
  await expect(list.getByRole("button", { name: "Remove goat", exact: true })).toBeVisible();
  expect(Date.now() - started, "opening the long list").toBeLessThan(5000);
  await phoneLayout(page, "fix1-profile-vegan-list");

  await list.getByRole("button", { name: "Remove goat", exact: true }).click();
  await expect(list.getByRole("button", { name: "Remove goat", exact: true })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Saving" })).toHaveCount(0);
  await page.reload();
  const after = (await peopleOf(page)).find((candidate) => candidate.id === person.id)!.hardRules.find((rule) => rule.key === "vegan")!;
  expect(after.terms).not.toContain("goat");
  expect(after.terms.length).toBe(vegan.terms.length - 1);
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: /^Hard rules/ }).click();
  await button(page, "Review Vegan list").click();
  await expect(list.getByRole("button", { name: "Remove merguez", exact: true })).toBeVisible();
  await expect(list.getByRole("button", { name: "Remove goat", exact: true })).toHaveCount(0);

  // Leave the shared e2e household as it was.
  // (A household needs one person, so the only person stays.)
  if ((await peopleOf(page)).length > 1) expect((await page.request.delete(`/api/people/${person.id}`)).status()).toBe(200);
});
