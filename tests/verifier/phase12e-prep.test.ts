// Phase 12e, independent checks. No fabricated plan responses or adapter replies.
import { beforeEach, expect, it } from "vitest";
import { takeMeasure, measure } from "@/components/prep/Measures";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { people, pantryItems, planMeals, plans, prepBatches, shoppingItems } from "@/lib/db/schema";
import { addPerson } from "@/lib/household/store";
import { addItems, listPantry } from "@/lib/pantry/store";
import type { ItemDraft } from "@/lib/pantry/types";
import { blankRow } from "@/lib/plan/board";
import { setChecked } from "@/lib/plan/checkoff";
import { shoppingList, allocate, type Stocked, type Need } from "@/lib/plan/shopping";
import { getPlanState } from "@/lib/plan/store";
import type { Dish } from "@/lib/plan/types";
import { measureOf } from "@/lib/prep/measure";
import { getPrepState, makePreview, planBatch, makeBatch, undoBatch } from "@/lib/prep/store";

const week = "2026-12-14", today = "2026-12-17", tomorrow = "2026-12-18";
const need = (name: string, grams: number, date = today): Need => ({ name, qty: grams, grams, unit: "g", date });
const grain = (name: string, grams: number): ItemDraft =>
  ({ name, category: "grains_pasta", kind: "tracked", qty: grams, unit: "g", grams, status: "in", useBy: null });
const batch = (grams: number, readyOn: string, useBy: string, name = "farro"): Stocked => ({
  ...grain("cooked " + name, grams), useBy,
  madeFrom: { kind: "grain", recipeName: name, mainInput: name, ratio: 2.5, stockKind: null, yieldGrams: 500, readyOn },
});
const zeros = () => {
  for (const [name, counter] of Object.entries(callCounters)) expect(counter.count(), name).toBe(0);
};

beforeEach(async () => {
  const db = await getDb();
  for (const table of [shoppingItems, planMeals, plans, pantryItems, prepBatches, people]) await db.delete(table);
  await addPerson("Jo");
  resetCallCounters();
});

async function prepare(name: string) {
  const template = (await getPrepState(week)).templates.find(t => t.name === name)!;
  const planned = await planBatch(week, template.id, 1, today);
  expect(callCounters.ai.count()).toBe(0);
  resetCallCounters();
  return planned.batches.find(b => b.status === "planned")!.id;
}

async function dinner(grams: number) {
  const db = await getDb();
  const idea: Dish = {
    title: "Farro bowl", ingredients: [{ name: "cooked farro", query: "cooked farro", grams, qty: grams, unit: "g" }],
    cookMinutes: 5, extra: [], partial: false, summary: "", sourceType: null, sourceUrl: null, cuisine: null,
  };
  const [plan] = await db.insert(plans).values({ weekStart: week }).onConflictDoNothing().returning();
  const planId = plan?.id ?? (await db.select().from(plans))[0].id;
  await db.insert(planMeals).values({ ...blankRow(40, today, "dinner", "idea"), source: "ai", idea, planId });
}

it("persists the 480 g dinner, explains the remaining 40 g and keeps one checked purchase through refresh and undo", async () => {
  await dinner(480);
  await addItems([grain("farro", 160)], "manual");
  const plan = await getPlanState(week);
  expect(plan.shopping).toMatchObject([{ name: "farro", unit: "g", qty: 40, checked: false,
    dryWeight: { cooked: 480, prepared: 0, ratio: 2.4, onHand: 160, short: 40, measuredYield: null } }]);
  const id = plan.shopping[0].id;
  await setChecked(id, true, today);
  const checked = await setChecked(id, true, today);
  expect(checked.shopping).toMatchObject([{ id, checked: true, qty: 40 }]);
  expect(checked.shopping[0].dryWeight).toBeUndefined();
  expect((await listPantry()).reduce((sum, row) => sum + row.grams!, 0)).toBe(200);
  expect((await setChecked(id, false, today)).shopping).toEqual(plan.shopping);
  zeros();
});

it("replays a saved 500 g batch once, uses its 200 g input for a partial shortfall and undoes cleanly", async () => {
  await dinner(600);
  const [row] = await addItems([grain("farro", 200)], "manual");
  const id = await prepare("Farro");
  const save = { requestId: crypto.randomUUID(), storage: "fridge" as const, today, yieldGrams: 500, takes: [{ itemId: row.id, qty: 200 }] };
  await Promise.all([makeBatch(week, id, save), makeBatch(week, id, save)]);
  await expect(makeBatch(week, id, { ...save, requestId: crypto.randomUUID() })).rejects.toThrow(/already made/);
  expect(await listPantry()).toMatchObject([{ grams: 500, madeFrom: { ratio: 2.5 } }]);
  const rows = (await getPlanState(week)).shopping;
  expect(rows).toMatchObject([{ name: "farro", unit: "g", qty: 40,
    dryWeight: { cooked: 600, prepared: 500, ratio: 2.5, measuredYield: 500, short: 40 } }]);
  await undoBatch(week, id);
  expect(await listPantry()).toMatchObject([{ name: "farro", grams: 200 }]);
  zeros();
});

it("excludes the real sauerkraut lot until Jan 7, expires it after Mar 8 and never spends it as cabbage", async () => {
  const id = await prepare("Sauerkraut");
  await makeBatch(week, id, { storage: "fridge", today, yieldGrams: 820 });
  const [lot] = await listPantry();
  expect(lot).toMatchObject({ useBy: "2027-03-08", madeFrom: { readyOn: "2027-01-07", madeOn: today } });
  const needs = ["2027-01-06", "2027-01-07", "2027-03-08", "2027-03-09"].map(date => need("sauerkraut", 50, date));
  const uses = allocate([...needs, need("cabbage", 50, "2027-01-08")], [], [lot], []);
  expect(uses.uses.map(use => use.need.date)).toEqual(["2027-01-07", "2027-03-08"]);
  expect(uses.left.get(lot)).toBe(720);
  zeros();
});

it("takes from manual and made lots in expiry order, skips the expired lot and counts each gram once", () => {
  const early = { ...grain("cooked farro", 120), useBy: today };
  const late = batch(150, today, tomorrow);
  const old = batch(500, week, "2026-12-16");
  const meals = [need("cooked farro", 320, tomorrow), need("cooked farro", 100)];
  const stock = [old, late, early];
  // Today 100 of 120. Tomorrow the remaining 20 has expired. 170 / 2.5 = 68, rounded to 70.
  for (const lots of [stock, stock.toReversed()]) {
    expect(shoppingList(meals, lots)).toMatchObject([{ qty: 70, dryWeight: { cooked: 420, ratio: 2.5, prepared: 250, short: 68 } }]);
  }
  expect(shoppingList([need("farro", 200)], [early, late])).toMatchObject([{ qty: 90, dryWeight: {
    dryCover: [{ cooked: 120, ratio: 2.4 }, { cooked: 150, ratio: 2.5 }], short: 90,
  } }]);
});

it("does not reprice an earlier meal using a later batch that only covers tomorrow", () => {
  const meals = [need("cooked farro", 480), need("cooked farro", 500, tomorrow)];
  const later = batch(500, tomorrow, tomorrow);
  expect(shoppingList(meals, [later])).toMatchObject([{ qty: 200, dryWeight: { short: 200 } }]);
});

it("keeps the dry input of a real planned chickpea batch even with a full can of cooked chickpeas", async () => {
  await prepare("Chickpeas");
  const before = (await getPlanState(week)).shopping.find(row => row.name === "chickpeas");
  expect(before).toBeDefined();
  await addItems([{ ...grain("canned chickpeas", 400), qty: 1, unit: "can" }], "manual");
  expect((await getPlanState(week)).shopping).toContainEqual(expect.objectContaining({ name: "chickpeas", qty: before!.qty, unit: before!.unit }));
  zeros();
});

it("keeps an unknown cooked grain in its own unit even if the pantry has an expired measured lot", () => {
  const dinner = { ...need("cooked freekeh", 480), unit: "cup" as const, qty: 2 };
  const expired = batch(100, week, "2026-12-16", "freekeh");
  for (const stock of [[], [expired]]) {
    const [row] = shoppingList([dinner], stock);
    expect(row).toMatchObject({ name: "cooked freekeh", unit: "cup", qty: 2, uncertain: true });
    expect(row.dryWeight).toBeUndefined();
  }
});

it("offers Edit instead of an exact shortfall for ready cooked stock with no known weight", () => {
  const unweighed: Stocked = { ...grain("cooked farro", 0), qty: 1, unit: "bag", grams: null };
  const [row] = shoppingList([need("cooked farro", 480)], [unweighed]);
  expect(row).toMatchObject({ name: "cooked farro", unit: "g", qty: 480, uncertain: true });
  expect(row.dryWeight).toBeUndefined();
});

it("keeps measured cups distinct from estimates and preserves an ounce edit across unit changes", async () => {
  const [lot] = await addItems([{ ...grain("cooked farro", 450), unit: "cup", qty: 2 }], "manual");
  expect(measureOf({ ...lot, addedAt: lot.addedAt.toISOString() })).toMatchObject({ cookedCup: 225, rawCup: 180 });
  const edit = { unit: "oz" as const, text: "4.25" };
  for (const unit of ["g", "oz", "cup"] as const) {
    expect(measure("g", 0, edit, unit, 1, 190).weight).toBeCloseTo(120.48547, 5);
  }
  expect(measure("g", 0, { unit: "cup", text: "1" }, "cup", 1, null).warning).toMatch(/grams or ounces/);
  zeros();
});

it("saves the grams displayed when a cup-based take is switched from dry to Already cooked", async () => {
  const [lot] = await addItems([{ ...grain("farro", 360), unit: "cup", qty: 2 }], "manual");
  const id = await prepare("Farro");
  const preview = await makePreview(id);
  const shown = takeMeasure("cup", 0, { text: "1", unit: "cup" }, "cup", preview.measures[lot.id], true);
  expect(shown.weight).toBe(190);
  await makeBatch(week, id, { storage: "fridge", today, takes: [{ itemId: lot.id, qty: shown.qty!, cooked: true }] });
  const made = (await listPantry()).find(row => row.source === "prep")!;
  expect(made.grams).toBe(shown.weight);
  expect(made.madeFrom!.inputs.find(i => i.name === "farro")!.grams).toBeCloseTo(shown.weight! / 2.4);
  zeros();
});
