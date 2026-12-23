// Verifier (phase 9, fix round 3): the new "Made it" notes at 375x812: a dressing made with less
// yogurt than it takes, and a ready-to-eat pantry food (a can) taken for dry beans. VERIFIER_SCREENSHOTS=verification/phase-9 saves screenshots.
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
const template = (page: Page, _list: string | undefined, name: string) =>
  page
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: new RegExp(`^${name}`) }) });

test.setTimeout(60_000);

test("Made it notes: short dressing, and canned beans for dry beans, at phone size", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  const entry = (name: string, qty: number, unit = "g", grams = qty) => ({ name, category: "other", kind: "tracked", qty, unit, grams, status: "in", useBy: null });
  const names = ["plain yogurt", "parsley", "canned black beans"];
  const added = await page.request.post("/api/pantry", {
    data: { source: "manual", items: [entry("plain yogurt", 100), entry("parsley", 100), entry("canned black beans", 1, "can", 425)] },
  });
  expect(added.ok()).toBe(true);
  try {
    await page.goto("/prep");
    const dressings = undefined;
    await template(page, dressings, "Yogurt herb dressing").getByRole("button", { name: /^Yogurt herb dressing/ }).click();
    await page.getByRole("button", { name: "Plan this batch" }).click();
    const planned = page.getByRole("dialog");
    await group(page, "Planned batches").getByRole("button", { name: /^Yogurt herb dressing/ }).click();
    await page.getByRole("button", { name: "Made it" }).click();
    const note = planned.getByRole("status").filter({ hasText: "plain yogurt" });
    await expect(note.first()).toBeVisible();
    for (const text of await planned.getByRole("status").allInnerTexts()) console.log(`VERIFIER dressing note: ${text}`);
    console.log(`VERIFIER dressing weight field: ${await planned.getByLabel("How much did it make? (grams)").inputValue()}`);
    await phoneLayout(page, "p9-fix3-short-dressing");
    await planned.getByRole("button", { name: "Cancel" }).first().click();
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Remove batch" })).toBeVisible();
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Batch removed" })).toBeVisible();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await expect(group(page, "Planned batches").getByRole("button")).toHaveCount(0);

    const legumes = undefined;
    await template(page, legumes, "Black beans").getByRole("button", { name: /^Black beans/ }).click();
    await page.getByRole("button", { name: "Plan this batch" }).click();
    await group(page, "Planned batches").getByRole("button", { name: /^Black beans/ }).click();
    await page.getByRole("button", { name: "Made it" }).click();
    await expect(planned.getByRole("button", { name: "Add to pantry" })).toBeEnabled();
    if (!(await planned.getByLabel("Amount of canned black beans to take").count())) {
      await planned.getByRole("button", { name: "Used something else?" }).click();
      await planned.getByRole("button", { name: /^canned black beans/ }).click();
    }
    await planned.getByLabel("Amount of canned black beans to take").fill("1");
    await expect(planned.getByRole("status").filter({ hasText: "already cooked" })).toBeVisible();
    for (const text of await planned.getByRole("status").allInnerTexts()) console.log(`VERIFIER canned note: ${text}`);
    console.log(`VERIFIER canned weight field: ${await planned.getByLabel("How much did it make? (grams)").inputValue()}`);
    await phoneLayout(page, "p9-fix3-canned-note");
    await planned.getByRole("button", { name: "Cancel" }).first().click();
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Remove batch" })).toBeVisible();
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Batch removed" })).toBeVisible();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await expect(group(page, "Planned batches").getByRole("button")).toHaveCount(0);
  } finally {
    const items = (await (await page.request.get("/api/pantry")).json()).items as { id: number; name: string }[];
    for (const item of items.filter((row) => names.includes(row.name))) await page.request.delete(`/api/pantry/${item.id}`);
  }
});
