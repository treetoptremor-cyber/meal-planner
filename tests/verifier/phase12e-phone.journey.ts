// Independent production browser check. Only delay reads and writes, never replace plan results.
import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "../e2e/env";

const week = "2026-12-14", day = "2026-12-17";
const at = (path: string) => path + "?week=" + week;
async function phone(page: Page, file: string) {
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const small = await page.locator("a,button,input,select,textarea").evaluateAll(nodes =>
    nodes.filter(node => node.getClientRects().length).filter(node => {
      const r = node.getBoundingClientRect();
      return r.width < 43.9 || r.height < 43.9;
    }).map(node => node.outerHTML.slice(0, 100)));
  expect(small).toEqual([]);
  if (process.env.VERIFY_SHOTS) await page.screenshot({
    path: "verification/phase-12e/verifier-" + file + ".png", scale: "css", animations: "disabled",
  });
}

async function hold(page: Page, pattern: string) {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(pattern, async route => {
    await pending;
    await route.continue();
  }, { times: 1 });
  return release;
}

test("actual shopping calculation, loading, pantry coverage, cancel and a single save status", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 17, 12));
  const api = page.request;
  await api.post("/api/auth/login", { form: { password: E2E_PASSWORD } });
  await expect(await api.post("/api/people", { data: { name: "Jo" } })).toBeOK();
  await expect(await api.put("/api/settings", { data: { units: "metric" } })).toBeOK();
  await expect(await api.post("/api/onboarding/complete")).toBeOK();
  const add = async (qty: number) => {
    await expect(await api.post("/api/pantry", { data: { source: "manual", items: [
      { name: "farro", qty, grams: qty, unit: "g", category: "grains_pasta", kind: "tracked", status: "in", useBy: null },
    ] } })).toBeOK();
  };
  await add(160);
  const recipe = await api.post(at("/api/prep/templates"), { data: {
    name: "Grain salad", kind: "other", mainInput: "", yieldGrams: 600, fridgeDays: 2, freezerDays: null,
    minutes: 3, note: "", inputs: [{ name: "cooked farro", qty: 480, unit: "g", grams: 480 }],
  } });
  await expect(recipe).toBeOK();
  const templates: { id: number; name: string }[] = (await recipe.json()).templates;
  const plan = async (name: string) => {
    const recipeId = templates.find(t => t.name === name)!.id;
    await expect(await api.post(at("/api/prep/batches"), { data: { recipeId, day, scale: 1 } })).toBeOK();
  };
  await plan("Grain salad");
  await page.goto(at("/shopping"));
  const details = page.getByRole("button", { name: "Dry weight for farro" });
  const row = page.getByRole("checkbox", { name: /farro.*40 g/i });
  await expect(row).toBeVisible();
  const refresh = await hold(page, "**/api/plan?week=*");
  await details.click();
  await expect(page.getByText("Working out the dry weight…")).toBeVisible();
  await expect(row).toBeVisible();
  await phone(page, "loading");
  refresh();
  await expect(page.getByText("480 g cooked ÷ 2.4 = 200 g dry.")).toBeVisible();
  await expect(page.getByText(/160 g dry.*40 g more/)).toBeVisible();
  await phone(page, "actual-farro");
  await add(40);
  await details.click();
  await details.click();
  await expect(row).toHaveCount(0);
  await expect(details).toHaveCount(0);

  await plan("Farro");
  await page.goto(at("/prep"));
  await page.getByRole("list", { name: "Planned batches" }).getByRole("button", { name: /^Farro/ }).click();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const before = (await (await api.get("/api/pantry")).json()).items;
  const check = await hold(page, "**/api/prep/batches/*/make");
  await button("Made it").click();
  await expect(page.getByText("Checking your pantry…")).toHaveCount(1);
  await expect(dialog.locator("input")).toHaveCount(0);
  await phone(page, "checking");
  check();
  const yieldField = dialog.getByLabel("How much did it make? (grams)");
  await yieldField.fill("333");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect((await (await api.get("/api/pantry")).json()).items).toEqual(before);
  await button("Made it").click();
  await expect(yieldField).not.toHaveValue("333");
  await yieldField.fill("0");
  await button("Add to pantry").click();
  await expect(yieldField).toHaveAttribute("aria-invalid", "true");
  await dialog.getByLabel("Yield unit").selectOption("cup");
  const cups = dialog.getByLabel("How much did it make? (cups)");
  await cups.fill("527");
  await button("Add to pantry").click();
  await expect(cups).toHaveAttribute("aria-invalid", "true");
  await expect(cups).toHaveValue("527");
  await cups.fill("2.5");
  const write = await hold(page, "**/api/prep/batches/*/make?*");
  await button("Add to pantry").click();
  await expect(page.getByText("Adding it to your pantry…")).toHaveCount(1);
  await expect(button("Add to pantry")).toBeDisabled();
  await phone(page, "adding");
  write();
  await expect(page.getByRole("list", { name: "Made batches" })).toContainText("Farro");
  expect((await (await api.get("/api/pantry")).json()).items).toContainEqual(expect.objectContaining({ name: "cooked farro", grams: 475 }));
});
