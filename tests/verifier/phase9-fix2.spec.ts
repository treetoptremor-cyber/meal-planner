// Verifier (phase 9, fix round 2): the "Made it" notes at 375x812, for a short pantry and for a
// stand-in taken through "Used something else?". VERIFIER_SCREENSHOTS=verification/phase-9 saves screenshots.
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

test("Made it notes: short pantry, then basmati used as well, at phone size", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  const entry = (name: string, qty: number) => ({ name, category: "grains_pasta", kind: "tracked", qty, unit: "g", grams: qty, status: "in", useBy: null });
  const added = await page.request.post("/api/pantry", { data: { source: "manual", items: [entry("white rice", 100), entry("basmati rice", 400)] } });
  expect(added.ok()).toBe(true);
  try {
    await page.goto("/prep");
    await template(page, "White rice").getByRole("button", { name: /^White rice/ }).click();
    await page.getByRole("button", { name: "Plan this batch" }).click();
    const planned = page.getByRole("dialog");
    await group(page, "Planned batches").getByRole("button", { name: /^White rice/ }).click();
    await page.getByRole("button", { name: "Made it" }).click();
    const note = planned.getByRole("status").filter({ hasText: "counted as used" });
    await expect(note).toContainText("Your pantry has less white rice than this batch takes (185 g)");
    await expect(note).toContainText("100 g of white rice");
    console.log(`VERIFIER short note: ${await note.innerText()}`);
    await phoneLayout(page, "p9-fix2-short-note");

    await planned.getByRole("button", { name: "Used something else?" }).click();
    await planned.getByRole("button", { name: /^basmati rice/ }).click();
    await planned.getByLabel("Amount of basmati rice to take").fill("85");
    await expect(note).toContainText(/185 g of (white rice and basmati rice|basmati rice and white rice)/);
    console.log(`VERIFIER stand-in note: ${await note.innerText()}`);
    console.log(`VERIFIER weight field: ${await planned.getByLabel("How much did it make? (grams)").inputValue()}`);
    await phoneLayout(page, "p9-fix2-stand-in-note");
    await planned.getByRole("button", { name: "Cancel" }).first().click().catch(() => {});
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Remove batch" })).toBeVisible();
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Batch removed" })).toBeVisible();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
  } finally {
    const items = (await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[];
    for (const item of items.filter((row) => ["white rice", "basmati rice"].includes(row.name))) await page.request.delete(`/api/pantry/${item.id}`);
  }
});
