// Verifier (phase 9, fix round 1): the "Made it" panel at 375x812 when the pantry has less of
// the main ingredient than the batch takes. VERIFIER_SCREENSHOTS=verification/phase-9 saves screenshots.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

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

const group = (page: Page, name: string) => page.getByRole("list", { name, exact: true });
const template = (page: Page, name: string) =>
  group(page, "Grains")
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: new RegExp(`^${name}`) }) });

test("Made it with a short pantry, at phone size: what weight it starts from", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  const rice = { name: "white rice", category: "grains_pasta", kind: "tracked", qty: 100, unit: "g", grams: 100 };
  const added = await page.request.post("/api/pantry", { data: { source: "manual", items: [{ ...rice, status: "in", useBy: null }] } });
  expect(added.ok()).toBe(true);
  try {
    await page.goto("/prep");
    await template(page, "White rice").getByRole("button", { name: /^White rice/ }).click();
    await page.getByRole("button", { name: "Plan this batch" }).click();
    const planned = page.getByRole("dialog");
    await group(page, "Planned batches").getByRole("button", { name: /^White rice/ }).click();
    await page.getByRole("button", { name: "Made it" }).click();
    const take = planned.getByLabel("Amount of white rice to take");
    const made = planned.getByLabel("How much did it make? (grams)");
    await expect(take).toHaveValue("100");
    // Recorded for the report: the weight the field starts at with 100 g of 185 g taken.
    console.log(`VERIFIER short-pantry default weight: ${await made.inputValue()}`);
    await phoneLayout(page, "p9-fix1-short-pantry-made-it");
    await planned.getByRole("button", { name: "Cancel" }).first().click().catch(() => {});
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Remove batch" })).toBeVisible();
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Batch removed" })).toBeVisible();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
  } finally {
    const items = (await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[];
    for (const item of items.filter((entry) => entry.name === "white rice")) await page.request.delete(`/api/pantry/${item.id}`);
  }
});
