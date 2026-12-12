// Verifier, phase 9 fix round 3 (89044d2): probes of the new `readyToEat` classification in both
// directions, of the dressing-and-sauce path (exact deductions, undo, nutrition) and of hard rules
// following what was actually taken. Written independently of the builder's tests.
// Tests named "observe:" record figures for the report and always pass; the others are
// assertions.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import {
  aiCalls,
  apiCache,
  cookEvents,
  ingredientFoods,
  intakeLogs,
  libraryCards,
  pantryItems,
  people,
  planMeals,
  plans,
  prepBatches,
  prepRecipes,
  prepSeed,
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { addPerson, addRules, listPeople } from "@/lib/household/store";
import { addItems, listPantry } from "@/lib/pantry/store";
import type { ItemDraft, Unit } from "@/lib/pantry/types";
import { generatePlan, getPlanState } from "@/lib/plan/store";
import type { MealView, PlanState } from "@/lib/plan/types";
import { canReplace, readyToEat } from "@/lib/prep/recipe";
import { getPrepState, makeBatch, makePreview, planBatch, undoBatch } from "@/lib/prep/store";

const WEEK = "2026-12-14";
const TODAY = WEEK;
const log = (label: string, value: unknown) => console.log(`[verifier] ${label}: ${JSON.stringify(value)}`);

beforeEach(async () => {
  mockAi.reset();
  const db = await getDb();
  for (const table of [
    cookEvents,
    intakeLogs,
    shoppingItems,
    planMeals,
    plans,
    apiCache,
    aiCalls,
    ingredientFoods,
    libraryCards,
    pantryItems,
    prepBatches,
    prepRecipes,
    prepSeed,
    people,
    settings,
  ]) {
    await db.delete(table);
  }
  resetCallCounters();
});

const item = (name: string, qty: number, unit: Unit = "g", grams: number | null = qty): ItemDraft => ({
  name,
  category: "other",
  kind: "tracked",
  qty,
  unit,
  grams,
  status: "in",
  useBy: null,
});
const stock = (...items: ItemDraft[]) => addItems(items, "manual");

type Line = [name: string, grams: number, query?: string];
async function setDish(id: number, title: string, lines: Line[]) {
  await (await getDb())
    .update(planMeals)
    .set({
      cardId: null,
      source: "ai",
      alternates: [],
      idea: {
        title,
        summary: "",
        cuisine: null,
        cookMinutes: 20,
        ingredients: lines.map(([name, grams, query]) => ({ name, qty: grams, unit: "g" as const, grams, query: query ?? name })),
        extra: [],
        partial: false,
        sourceUrl: null,
        sourceType: null,
      },
    })
    .where(eq(planMeals.id, id));
}
async function blankWeek(): Promise<PlanState> {
  const state = await generatePlan(WEEK);
  for (const meal of state.days.flatMap((day) => day.meals)) {
    if (meal.kind === "idea") await setDish(meal.id, "Nothing much", [["water", 240]]);
  }
  return getPlanState(WEEK);
}
const dinnerOn = (state: PlanState, day: number): MealView => state.days[day].meals.find((meal) => meal.slot === "dinner")!;
const mealIn = (state: PlanState, id: number) => state.days.flatMap((day) => day.meals).find((meal) => meal.id === id)!;
const pantryEntry = async (name: string) => (await listPantry()).find((entry) => entry.name === name);

async function planOf(name: string): Promise<number> {
  const id = (await getPrepState(WEEK)).templates.find((t) => t.name === name)!.id;
  const state = await planBatch(WEEK, id, 1, WEEK);
  return Math.max(...state.batches.filter((batch) => batch.status === "planned").map((batch) => batch.id));
}

/** Makes a batch; `extra` adds entries taken through "Used something else?". */
async function makeWith(name: string, opts: { yieldGrams?: number; extra?: [string, number][]; zero?: string[] } = {}) {
  const id = await planOf(name);
  const preview = await makePreview(id);
  const all = [...preview.lines, ...preview.others];
  const takes = preview.lines
    .filter((line) => !(opts.zero ?? []).includes(line.name))
    .map((line) => ({ itemId: line.itemId, qty: line.take }));
  for (const [entry, qty] of opts.extra ?? []) {
    const itemId = all.find((line) => line.name === entry)!.itemId;
    const shown = takes.find((take) => take.itemId === itemId);
    // A line already shown is edited in place; any other is added.
    if (shown) shown.qty = qty;
    else takes.push({ itemId, qty });
  }
  await makeBatch(WEEK, id, { storage: "fridge", today: TODAY, takes, ...(opts.yieldGrams && { yieldGrams: opts.yieldGrams }) });
  return preview;
}


type Kind = Parameters<typeof readyToEat>[0];
type Probe = [kind: Kind, main: string, name: string, unit: Unit | null, ready: boolean];

describe("readyToEat: ready-to-eat food is not dry or raw weight", () => {
  const cases: Probe[] = [
    ["legume", "black beans", "canned black beans", null, true],
    ["legume", "black beans", "black beans", "can", true],
    ["legume", "chickpeas", "jarred chickpeas", null, true],
    ["legume", "chickpeas", "tinned chickpeas", null, true],
    ["legume", "black beans", "refried black beans", null, true],
    ["legume", "lentils", "precooked lentils", null, true],
    ["legume", "lentils", "pre-cooked lentils", null, true],
    ["legume", "lentils", "pre cooked lentils", null, true],
    ["legume", "lentils", "steamed lentils", null, true],
    ["legume", "lentils", "ready-to-eat lentils", null, true],
    ["legume", "chickpeas", "frozen chickpeas", null, true],
    ["grain", "white rice", "microwave rice pouch", null, true],
    ["grain", "white rice", "ready rice", null, true],
    ["grain", "white rice", "jasmine rice pouch", null, true],
    ["grain", "brown rice", "frozen brown rice", null, true],
    ["grain", "quinoa", "frozen cooked quinoa", null, true],
    ["grain", "white rice", "leftover rice", null, true],
    ["grain", "white rice", "rice, cooked", null, true],
    ["grain", "white rice", "fried rice", null, true],
    ["protein", "chicken thighs", "rotisserie chicken", null, true],
    ["protein", "eggs", "hard-boiled eggs", null, true],
    // Canned food named by its container, not the word "canned".
    ["legume", "black beans", "can of black beans", "item", true],
    ["legume", "chickpeas", "chickpeas (15 oz can)", "g", true],
  ];
  for (const [kind, main, name, unit, ready] of cases) {
    it(`${kind}/${main} <- "${name}" (${unit ?? "no unit"}) is ready to eat`, () => {
      expect(readyToEat(kind, main, name, unit)).toBe(ready);
    });
  }
});

describe("readyToEat: dry or raw food is not ready to eat", () => {
  const cases: Probe[] = [
    ["grain", "white rice", "jasmine rice", "g", false],
    ["grain", "white rice", "wild rice blend", null, false],
    ["grain", "white rice", "basmati rice", "bag", false],
    ["grain", "white rice", "uncooked white rice", null, false],
    ["grain", "brown rice", "brown rice (uncooked)", null, false],
    ["grain", "white rice", "parboiled rice", null, false],
    ["grain", "white rice", "boil-in-bag rice", null, false],
    ["grain", "white rice", "long grain rice, 5 lb bag", null, false],
    ["grain", "farro", "farro, pearled", null, false],
    ["grain", "white rice", "par-boiled rice", null, false],
    ["protein", "chicken thighs", "frozen raw chicken thighs", null, false],
    ["protein", "chicken breast", "frozen chicken breast", null, false],
    ["protein", "chicken thighs", "chicken thighs", "package", false],
    ["legume", "black beans", "pre-soaked dried black beans", null, false],
    ["legume", "black beans", "dried black beans", "bag", false],
    ["legume", "white beans", "cannellini beans", "bag", false],
    ["legume", "pinto beans", "Cannery Row dried pinto beans", null, false],
    // Dry beans and lentils kept in a jar.
    ["legume", "black beans", "dried black beans", "jar", false],
    ["legume", "lentils", "dry lentils", "jar", false],
  ];
  for (const [kind, main, name, unit, ready] of cases) {
    it(`${kind}/${main} <- "${name}" (${unit ?? "no unit"}) is dry or raw`, () => {
      expect(readyToEat(kind, main, name, unit)).toBe(ready);
    });
  }
});

describe("readyToEat in a real batch: what the main ingredient counts as", () => {
  it("observe: canReplace for the probe names", () => {
    log("canReplace", [
      ["legume", "black beans", "can of black beans"],
      ["legume", "chickpeas", "chickpeas (15 oz can)"],
      ["grain", "white rice", "par-boiled rice"],
      ["legume", "black beans", "dried black beans"],
    ].map(([k, m, n]) => `${m} <- ${n}: ${canReplace(k as Kind, m, n)}`));
  });

  it("dried black beans kept in a jar (450 g) count as 450 g dry: weighed 1035 g gives a ratio near 2.3", async () => {
    await addPerson("Ana");
    await stock(item("dried black beans", 1, "jar", 450), item("salt", 100));
    const preview = await makeWith("Black beans", { extra: [["dried black beans", 1]], yieldGrams: 1035 });
    log("main take (jar of dried beans)", preview.main);
    const ratio = (await pantryEntry("cooked black beans"))!.madeFrom!.ratio!;
    log("ratio, jar of dried beans", ratio);
    expect(ratio).toBeGreaterThan(2);
    expect(ratio).toBeLessThan(2.6);
  });

  it("par-boiled rice (185 g) counts as 185 g dry: weighed 555 g gives a ratio near 3", async () => {
    await addPerson("Ana");
    await stock(item("par-boiled rice", 185), item("salt", 100));
    const preview = await makeWith("White rice", { extra: [["par-boiled rice", 185]], yieldGrams: 555 });
    log("main take (par-boiled rice)", preview.main);
    const ratio = (await pantryEntry("cooked white rice"))!.madeFrom!.ratio!;
    log("ratio, par-boiled rice", ratio);
    expect(ratio).toBeGreaterThan(2.5);
    expect(ratio).toBeLessThan(3.5);
  });

  it("a can of black beans named by its container (425 g, unit item) + 100 g dry, weighed 655 g, gives a ratio above 2", async () => {
    await addPerson("Ana");
    await stock(item("black beans", 100), item("can of black beans", 1, "item", 425), item("salt", 100));
    const preview = await makeWith("Black beans", { extra: [["can of black beans", 1]], yieldGrams: 655 });
    log("main take (can of black beans)", preview.main);
    const ratio = (await pantryEntry("cooked black beans"))!.madeFrom!.ratio!;
    log("ratio, can of black beans", ratio);
    expect(ratio).toBeGreaterThan(2);
  });

  it("frozen raw chicken thighs count as raw: 907 g weighed 680 g gives a ratio near 0.75", async () => {
    await addPerson("Ana");
    await stock(item("frozen raw chicken thighs", 907), item("salt", 100));
    await makeWith("Chicken thighs", { extra: [["frozen raw chicken thighs", 907]], yieldGrams: 680 });
    const ratio = (await pantryEntry("cooked chicken thighs"))!.madeFrom!.ratio!;
    log("ratio, frozen raw chicken thighs", ratio);
    expect(ratio).toBeGreaterThan(0.6);
    expect(ratio).toBeLessThan(0.9);
  });

  it("pre-soaked dried black beans count as dry", async () => {
    await addPerson("Ana");
    await stock(item("pre-soaked dried black beans", 450), item("salt", 100));
    await makeWith("Black beans", { extra: [["pre-soaked dried black beans", 450]], yieldGrams: 1035 });
    const ratio = (await pantryEntry("cooked black beans"))!.madeFrom!.ratio!;
    log("ratio, pre-soaked dried", ratio);
    expect(ratio).toBeGreaterThan(2);
    expect(ratio).toBeLessThan(2.6);
  });

  it("precooked lentils count at the table's ratio (control)", async () => {
    await addPerson("Ana");
    await stock(item("precooked lentils", 500), item("salt", 100));
    await makeWith("Lentils", { extra: [["precooked lentils", 500]], yieldGrams: 500 });
    const lentils = (await pantryEntry("cooked lentils"))!.madeFrom!.ratio!;
    log("ratio, precooked lentils", lentils);
    expect(lentils).toBeGreaterThan(2);
  });

  it("microwave rice (250 g) counts at the table's ratio (control)", async () => {
    await addPerson("Ana");
    await stock(item("microwave rice", 250), item("salt", 100));
    await makeWith("White rice", { extra: [["microwave rice", 250]], yieldGrams: 250 });
    const rice = (await pantryEntry("cooked white rice"))!.madeFrom!.ratio!;
    log("ratio, microwave rice", rice);
    expect(rice).toBeGreaterThan(2.5);
  });

  it("a microwave rice pouch (250 g) taken for white rice is not counted as 185 g of dry rice", async () => {
    await addPerson("Ana");
    await stock(item("microwave rice pouch", 250), item("salt", 100));
    const preview = await makeWith("White rice", { extra: [["microwave rice pouch", 250]], yieldGrams: 250 });
    log("main take (rice pouch)", preview.main);
    const rice = (await pantryEntry("cooked white rice"))!.madeFrom!.ratio!;
    log("ratio, microwave rice pouch", rice);
    expect(rice).toBeGreaterThan(2.5);
  });
});

describe("dressings and sauces: exact deductions, undo, nutrition, hard rules", () => {
  const snapshot = async () =>
    (await listPantry())
      .map((entry) => [entry.name, entry.qty, entry.unit, entry.grams, entry.status] as const)
      .sort((a, b) => a[0].localeCompare(b[0]));

  it("yogurt herb dressing made with 100 g of yogurt: exact deductions, inputs as taken, undo restores exactly", async () => {
    await addPerson("Ana");
    await stock(item("plain yogurt", 100), item("parsley", 100), item("lemon juice", 100), item("garlic", 100), item("salt", 100));
    const before = await snapshot();
    resetCallCounters();
    const preview = await makeWith("Yogurt herb dressing");
    const takes = Object.fromEntries(preview.lines.map((line) => [line.name, line.take]));
    log("takes", takes);
    const after = Object.fromEntries((await snapshot()).map(([name, qty]) => [name, qty]));
    log("pantry after", after);
    expect(after["plain yogurt"]).toBeUndefined();
    expect(after["parsley"]).toBeCloseTo(85, 5);
    expect(after["lemon juice"]).toBeCloseTo(85, 5);
    expect(after["garlic"]).toBeCloseTo(95, 5);
    const made = (await pantryEntry("yogurt herb dressing"))!;
    const inputs = Object.fromEntries(made.madeFrom!.inputs.map((input) => [input.name, input.grams]));
    log("made grams, inputs", [made.grams, inputs]);
    expect(inputs["plain yogurt"]).toBeCloseTo(100, 5);
    expect(made.grams).toBeLessThanOrEqual(100 + 15 + 15 + 5 + 10);
    expect(callCounters.ai.count()).toBe(0);
    const batchId = (await getPrepState(WEEK)).batches.find((batch) => batch.status === "made")!.id;
    await undoBatch(WEEK, batchId);
    expect(await snapshot()).toEqual(before);
  });

  it("taking more parsley than the recipe counts the amount taken (excess)", async () => {
    await addPerson("Ana");
    await stock(item("plain yogurt", 300), item("parsley", 100), item("lemon juice", 100), item("garlic", 100), item("salt", 100));
    await makeWith("Yogurt herb dressing", { extra: [["parsley", 45]] });
    const made = (await pantryEntry("yogurt herb dressing"))!;
    const inputs = Object.fromEntries(made.madeFrom!.inputs.map((input) => [input.name, input.grams]));
    log("excess parsley: grams, inputs", [made.grams, inputs]);
    expect(inputs["parsley"]).toBeCloseTo(45, 5);
    expect((await pantryEntry("parsley"))!.qty).toBeCloseTo(55, 5);
  });

  it("nutrition: 100 g of a 138 g dressing made from 100 g yogurt counts about 72 g yogurt", async () => {
    await addPerson("Ana");
    await stock(item("plain yogurt", 100), item("parsley", 100), item("lemon juice", 100), item("garlic", 100), item("salt", 100));
    const week = await blankWeek();
    await makeWith("Yogurt herb dressing", { yieldGrams: 138 });
    const dinner = dinnerOn(week, 1);
    const servings = mealIn(week, dinner.id).servings;
    await setDish(dinner.id, "Greens", [["yogurt herb dressing", 100 / servings]]);
    // Macros are per serving; the dish holds 100 g of dressing in all.
    const kcal = mealIn(await getPlanState(WEEK), dinner.id).macros!.totals.kcal! * servings;
    log("kcal for 100 g of dressing (servings)", [kcal, servings]);
    // Yogurt is the input with fixture nutrients (97 kcal/100 g); parsley, lemon and garlic add a little.
    expect(kcal).toBeGreaterThan((100 / 138) * 97 * 0.95);
    expect(kcal).toBeLessThan((100 / 138) * 97 * 1.15);
  });

  it("hard rule follows what was taken: tahini added to a yogurt dressing blocks it for a sesame eater", async () => {
    await addPerson("Sam");
    const [sam] = await listPeople();
    await addRules(sam.id, "sesame", "allergy");
    await stock(item("plain yogurt", 300), item("parsley", 100), item("lemon juice", 100), item("garlic", 100), item("tahini", 100), item("salt", 100));
    const week = await blankWeek();
    await makeWith("Yogurt herb dressing", { extra: [["tahini", 30]] });
    const made = (await pantryEntry("yogurt herb dressing"))!;
    log("contents", made.madeFrom!.contents);
    expect(made.madeFrom!.contents.map((c) => c.toLowerCase())).toContain("tahini");
    const dinner = dinnerOn(week, 1).id;
    await setDish(dinner, "Dressed greens", [["yogurt herb dressing", 60], ["lettuce", 80]]);
    const state = await getPlanState(WEEK);
    expect(mealIn(state, dinner).title).toBeNull();
    expect(JSON.stringify(state.days).toLowerCase()).not.toContain("dressed greens");
  });

  it("hard rule: a lemon tahini dressing made with only part of the tahini (renamed 'house dressing') is still blocked", async () => {
    await addPerson("Sam");
    const [sam] = await listPeople();
    await addRules(sam.id, "sesame", "allergy");
    await stock(item("tahini", 20), item("lemon juice", 100), item("garlic", 100), item("salt", 100));
    const week = await blankWeek();
    await makeWith("Lemon tahini dressing");
    const made = (await listPantry()).find((entry) => entry.source === "prep")!;
    log("tahini dressing entry", [made.name, made.grams, made.madeFrom!.inputs.map((i) => [i.name, i.grams])]);
    await (await getDb()).update(pantryItems).set({ name: "house dressing", normalizedName: "house dressing" }).where(eq(pantryItems.id, made.id));
    const dinner = dinnerOn(week, 2).id;
    await setDish(dinner, "Slaw", [["house dressing", 40], ["cabbage", 120]]);
    const state = await getPlanState(WEEK);
    expect(mealIn(state, dinner).title).toBeNull();
    expect(JSON.stringify(state.days).toLowerCase()).not.toContain("slaw");
  });
});
