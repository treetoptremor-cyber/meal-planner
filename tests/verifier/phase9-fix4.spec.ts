// Verifier (phase 9, fix round 4): the "Already cooked" switch on Made it at 375x812. Names that
// fool the guess both ways; the switch is labelled, keyboard operable and changes the weight the
// field starts from and what is stored; undo is exact; the API refuses bad flags.
// VERIFIER_SCREENSHOTS=verification/phase-9 saves screenshots.
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OWNER } from "../e2e/env";

async function phoneLayout(page: Page, name: string) {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${name}: horizontal overflow`).toBeLessThanOrEqual(0);
  const small = await page
    .locator("a, button, input, select, textarea, summary, [role=button], [role=checkbox], [role=switch], [role=link]")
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
  page.getByRole("listitem").filter({ has: page.getByRole("button", { name: new RegExp(`^${name}`) }) });
type PantryRow = { id: number; name: string; qty: number; unit: string; grams: number | null; status: string; madeFrom?: { ratio: number | null; inputs: { name: string; grams: number | null }[] } | null };
const pantry = async (page: Page) => ((await (await page.request.get("/api/pantry")).json()).items as PantryRow[]);
const snap = async (page: Page) => (await pantry(page)).map((row) => [row.name, row.qty, row.unit, row.grams, row.status]).sort();

test.setTimeout(90_000);

test("Already cooked switch at phone size: labelled, keyboard operable, changes figures, undo exact, API refuses bad flags", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(E2E_OWNER);
  await page.getByRole("button", { name: "Sign in for testing" }).click();
  await expect(page.getByRole("heading", { name: "Your week" })).toBeVisible();
  const entry = (name: string, qty: number) => ({ name, category: "other", kind: "tracked", qty, unit: "g", grams: qty, status: "in", useBy: null });
  const names = ["white rice (made Sunday)", "black beans, tin", "salt", "cooked white rice", "cooked black beans"];
  const start = await snap(page);
  expect((await page.request.post("/api/pantry", { data: { source: "manual", items: [entry("white rice (made Sunday)", 1000), entry("black beans, tin", 460), entry("salt", 100)] } })).ok()).toBe(true);
  const before = await snap(page);
  const planned = page.getByRole("dialog");
  const weight = async () => Number(await planned.getByLabel("How much did it make? (grams)").inputValue());
  try {
    await page.goto("/prep");

    // 1. Rice whose name says nothing: guessed dry, really cooked.
    await template(page, "White rice").getByRole("button", { name: /^White rice/ }).click();
    await page.getByRole("button", { name: "Plan this batch" }).click();
    await group(page, "Planned batches").getByRole("button", { name: /^White rice/ }).click();
    await page.getByRole("button", { name: "Made it" }).click();
    const rice = planned.getByRole("group", { name: "Is white rice (made Sunday) already cooked?" });
    await expect(rice).toBeVisible();
    const riceCooked = rice.getByRole("button", { name: "Already cooked" });
    const riceDry = rice.getByRole("button", { name: "Dry / raw" });
    await expect(riceDry).toHaveAttribute("aria-pressed", "true");
    await expect(riceCooked).toHaveAttribute("aria-pressed", "false");
    // Only main-ingredient entries get a switch.
    await expect(planned.getByRole("group", { name: /Is salt already cooked/ })).toHaveCount(0);
    const take = await planned.getByLabel("Amount of white rice (made Sunday) to take").inputValue();
    const dryStart = await weight();
    console.log(`VERIFIER rice guessed dry: take ${take}, field ${dryStart}`);
    await phoneLayout(page, "p9-fix4-switch-rice-guessed-dry");
    // Keyboard: focus and press Space.
    await riceCooked.focus();
    await page.keyboard.press("Space");
    await expect(riceCooked).toHaveAttribute("aria-pressed", "true");
    await expect(riceDry).toHaveAttribute("aria-pressed", "false");
    const cookedStart = await weight();
    const note = await planned.getByRole("status").filter({ hasText: "already cooked" }).innerText();
    console.log(`VERIFIER rice flipped cooked: field ${cookedStart}; note: ${note}`);
    expect(cookedStart).toBeCloseTo(dryStart / 3, 0);
    // Editing the amount keeps the choice; the field follows the amount at the cooked ratio.
    await planned.getByLabel("Amount of white rice (made Sunday) to take").fill("555");
    await expect(riceCooked).toHaveAttribute("aria-pressed", "true");
    expect(await weight()).toBe(555);
    await phoneLayout(page, "p9-fix4-switch-rice-flipped-cooked");
    // Enter toggles back and forth too.
    await riceDry.focus();
    await page.keyboard.press("Enter");
    await expect(riceDry).toHaveAttribute("aria-pressed", "true");
    expect(await weight()).toBe(1665);
    await riceCooked.click();
    await planned.getByRole("button", { name: "Add to pantry" }).click();
    await expect(group(page, "Made batches")).toContainText("White rice");
    const made = (await pantry(page)).find((row) => row.name === "cooked white rice")!;
    console.log(`VERIFIER rice made: ${JSON.stringify([made.grams, made.madeFrom!.ratio, made.madeFrom!.inputs.find((i) => i.name === "white rice")])}`);
    expect(made.grams).toBe(555);
    expect(made.madeFrom!.ratio).toBeCloseTo(3, 5);
    expect(made.madeFrom!.inputs.find((input) => input.name === "white rice")!.grams).toBeCloseTo(185, 3);
    await group(page, "Made batches").getByRole("button", { name: /^White rice/ }).click();
    await page.getByRole("button", { name: "Undo making White rice" }).click();
    await group(page, "Planned batches").getByRole("button", { name: /^White rice/ }).click();
    await expect(page.getByRole("button", { name: "Made it" })).toHaveCount(1);
    expect(await snap(page)).toEqual(before);
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Remove batch" })).toBeVisible();
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Batch removed" })).toBeVisible();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await expect(group(page, "Planned batches").getByRole("button")).toHaveCount(0);

    // 2. Dry beans kept in a tin: guessed cooked, really dry.
    await template(page, "Black beans").getByRole("button", { name: /^Black beans/ }).click();
    await page.getByRole("button", { name: "Plan this batch" }).click();
    await group(page, "Planned batches").getByRole("button", { name: /^Black beans/ }).click();
    await page.getByRole("button", { name: "Made it" }).click();
    const beans = planned.getByRole("group", { name: "Is black beans, tin already cooked?" });
    await expect(beans.getByRole("button", { name: "Already cooked" })).toHaveAttribute("aria-pressed", "true");
    const guessed = await weight();
    await phoneLayout(page, "p9-fix4-switch-beans-guessed-cooked");
    await beans.getByRole("button", { name: "Dry / raw" }).click();
    await expect(beans.getByRole("button", { name: "Dry / raw" })).toHaveAttribute("aria-pressed", "true");
    const flipped = await weight();
    console.log(`VERIFIER beans: guessed cooked field ${guessed}, flipped dry field ${flipped}`);
    expect(flipped).toBeGreaterThan(guessed * 2);
    await expect(planned.getByRole("status").filter({ hasText: "already cooked" })).toHaveCount(0);
    await phoneLayout(page, "p9-fix4-switch-beans-flipped-dry");
    await planned.getByRole("button", { name: "Cancel" }).first().click();

    // 3. The API: bad types are 400; a flag on a non-main item is 400 with a message; nothing saved.
    const now = new Date();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    const W = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const stateResponse = await page.request.get(`/api/prep?week=${W}`);
    expect(stateResponse.status()).toBe(200);
    const state = await stateResponse.json();
    const batch = (state.batches as { id: number; status: string; name?: string }[]).find((one) => one.status === "planned")!;
    const preview = await (await page.request.get(`/api/prep/batches/${batch.id}/make`)).json();
    const beansId = preview.main.items.find((one: { name: string }) => one.name === "black beans, tin").itemId as number;
    const saltId = [...preview.lines, ...preview.others].find((one: { name: string }) => one.name === "salt").itemId as number;
    const post = (takes: unknown) =>
      page.request.post(`/api/prep/batches/${batch.id}/make?week=${W}`, { data: { storage: "fridge", today, takes } });
    for (const bad of ["yes", 1, null, {}]) {
      const response = await post([{ itemId: beansId, qty: 460, cooked: bad }]);
      console.log(`VERIFIER API cooked=${JSON.stringify(bad)}: ${response.status()} ${await response.text()}`);
      expect(response.status()).toBe(400);
    }
    const onSalt = await post([{ itemId: beansId, qty: 460 }, { itemId: saltId, qty: 1, cooked: false }]);
    console.log(`VERIFIER API cooked on salt: ${onSalt.status()} ${await onSalt.text()}`);
    expect(onSalt.status()).toBe(400);
    expect(await snap(page)).toEqual(before);
    const ok = await post([{ itemId: beansId, qty: 460, cooked: false }]);
    expect(ok.status()).toBe(200);
    const madeBeans = (await pantry(page)).find((row) => row.name === "cooked black beans")!;
    console.log(`VERIFIER API made beans flagged dry: ${JSON.stringify([madeBeans.grams, madeBeans.madeFrom!.ratio])}`);
    expect(madeBeans.madeFrom!.inputs.find((input) => input.name === "black beans")!.grams).toBeCloseTo(460, 3);
    expect((await page.request.delete(`/api/prep/batches/${batch.id}/make?week=${W}`)).status()).toBe(200);
    expect(await snap(page)).toEqual(before);
    await page.reload();
    await group(page, "Planned batches").getByRole("button", { name: /^Black beans/ }).click();
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Remove batch" })).toBeVisible();
    await page.getByRole("button", { name: "Remove batch" }).click();
    await expect(page.getByRole("heading", { name: "Batch removed" })).toBeVisible();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await expect(group(page, "Planned batches").getByRole("button")).toHaveCount(0);
  } finally {
    for (const row of (await pantry(page)).filter((one) => names.includes(one.name))) await page.request.delete(`/api/pantry/${row.id}`);
  }
  expect(await snap(page)).toEqual(start);
});
