// Verifier, phase 9 fix round 4 (08a51a3): the "Already cooked" switch on Made it. Written
// independently of the builder's tests, with different names that fool the guess in both
// directions. Checks the ratio, the weight the field starts from, stored inputs, pantry cover,
// shopping, cooking deductions, nutrition, undo, that nothing re-guesses afterwards, API
// validation of `takes[].cooked`, that hard rules ignore the switch, and the two stated limits.
// Tests named "observe:" record figures for the report and always pass.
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
import { addItems, listPantry, updateItem } from "@/lib/pantry/store";
import type { ItemDraft, Unit } from "@/lib/pantry/types";
import { cookMeal, cookPreview, undoCook } from "@/lib/plan/cook";
import { generatePlan, getPlanState } from "@/lib/plan/store";
import type { PlanState } from "@/lib/plan/types";
import { cookBody } from "@/lib/plan/validation";
import { getPrepState, makeBatch, makePreview, planBatch, undoBatch } from "@/lib/prep/store";
import { takenOfMain, usualYield } from "@/lib/prep/used";
import { makeBody } from "@/lib/prep/validation";

const WEEK = "2026-12-14";
const TODAY = WEEK;
const log = (label: string, value: unknown) => console.log(`[verifier] ${label}: ${JSON.stringify(value)}`);

async function reset() {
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
}
beforeEach(reset);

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
const snapshot = async () =>
  (await listPantry()).map((entry) => [entry.name, entry.qty, entry.unit, entry.grams, entry.status, entry.useBy]).sort();
const buying = (state: PlanState) =>
  Object.fromEntries(state.shopping.filter((line) => !line.checked).map((line) => [line.name, line.qty]));

async function planOf(name: string): Promise<number> {
  const id = (await getPrepState(WEEK)).templates.find((entry) => entry.name === name)!.id;
  const state = await planBatch(WEEK, id, 1, WEEK);
  return Math.max(...state.batches.filter((batch) => batch.status === "planned").map((batch) => batch.id));
}

type Recipe = "Black beans" | "White rice";
interface Probe {
  recipe: Recipe;
  name: string;
  qty: number;
  /** What the code is expected to guess, which is wrong for this item. */
  guess: boolean;
}
// Cooked leftovers whose names say nothing: the guess is dry.
const BEANS_GUESS_DRY: Probe = { recipe: "Black beans", name: "Sunday's black beans", qty: 460, guess: false };
const RICE_GUESS_DRY: Probe = { recipe: "White rice", name: "Grandma's white rice", qty: 555, guess: false };
// Dry food kept in a tin: the guess is canned (ready to eat).
const BEANS_GUESS_COOKED: Probe = { recipe: "Black beans", name: "black beans, tin", qty: 460, guess: true };
const RICE_GUESS_COOKED: Probe = { recipe: "White rice", name: "white rice tin", qty: 185, guess: true };
const PROBES = [BEANS_GUESS_DRY, RICE_GUESS_DRY, BEANS_GUESS_COOKED, RICE_GUESS_COOKED];

/** Plans a batch, takes all of the probe item (nothing else), with the switch as given. */
async function make(probe: Probe, cooked: boolean | undefined, yieldGrams?: number) {
  await reset();
  await addPerson("Ana");
  await addItems([item(probe.name, probe.qty), item("salt", 100)], "manual");
  const before = await snapshot();
  const id = await planOf(probe.recipe);
  const preview = await makePreview(id);
  const main = preview.main!;
  const entry = main.items.find((one) => one.name === probe.name)!;
  const take = { itemId: entry.itemId, qty: probe.qty, ...(cooked === undefined ? {} : { cooked }) };
  await makeBatch(WEEK, id, { storage: "fridge", today: TODAY, takes: [take], ...(yieldGrams && { yieldGrams }) });
  const output = (await listPantry()).find((one) => one.source === "prep")!;
  return { id, preview, main, entry, output, from: output.madeFrom!, before };
}

describe("the probe names fool the guess", () => {
  for (const probe of PROBES) {
    it(`"${probe.name}" for ${probe.recipe} starts as ${probe.guess ? "Already cooked" : "Dry / raw"}`, async () => {
      const { entry } = await make(probe, undefined, 1000);
      log(`preview entry ${probe.name}`, entry);
      expect(entry.ready).toBe(probe.guess);
      expect(entry.ratio).toBeGreaterThan(1.5);
    });
  }
});

describe("flipping the switch against the guess", () => {
  for (const probe of PROBES) {
    const flipped = !probe.guess;
    it(`"${probe.name}" flipped to ${flipped ? "cooked" : "dry"}: ratio, stored input, starting weight`, async () => {
      const W = 1200;
      const guessed = await make(probe, undefined, W);
      const table = guessed.entry.ratio!;
      const setGuess = await make(probe, probe.guess, W);
      const flip = await make(probe, flipped, W);
      const dryOf = (cooked: boolean) => (cooked ? probe.qty / table : probe.qty);
      // Left out = the guess; set to the guess = the same.
      expect(guessed.from.ratio).toBeCloseTo(W / dryOf(probe.guess), 5);
      expect(setGuess.from.ratio).toBeCloseTo(W / dryOf(probe.guess), 5);
      // Flipped: the ratio and the stored main input follow the switch.
      expect(flip.from.ratio).toBeCloseTo(W / dryOf(flipped), 5);
      const mainInput = flip.from.inputs.find((input) => input.name === flip.main.name)!;
      expect(mainInput.grams).toBeCloseTo(dryOf(flipped), 3);
      log(`${probe.name}: ratio guess vs flipped, stored input grams`, [guessed.from.ratio, flip.from.ratio, mainInput.grams]);

      // No weight typed: the stored weight is what the field started from. It follows the switch.
      const startGuess = (await make(probe, undefined)).output.grams!;
      const startFlip = (await make(probe, flipped)).output.grams!;
      const expectedFlip = Math.round((flip.main.yieldGrams * dryOf(flipped)) / flip.main.grams!);
      log(`${probe.name}: starting weight guess vs flipped (expected flipped)`, [startGuess, startFlip, expectedFlip]);
      expect(Math.abs(startFlip - expectedFlip)).toBeLessThanOrEqual(1);
      if (flipped) expect(startFlip).toBeLessThan(startGuess / 2);
      else expect(startFlip).toBeGreaterThan(startGuess * 2);

      // What the browser computes for the field and note agrees with the server.
      const takes = [{ itemId: flip.entry.itemId, qty: probe.qty, cooked: flipped }];
      expect(usualYield(flip.main, takes, flip.preview.yieldGrams, flip.preview.parts)).toBe(startFlip);
      expect(takenOfMain(flip.main, takes).cooked).toEqual(flipped ? [probe.name] : []);
    });
  }

  it("undo is exact whichever way the switch is set, and the batch can be made again the other way", async () => {
    for (const probe of PROBES) {
      const first = await make(probe, !probe.guess, 1000);
      await undoBatch(WEEK, first.id);
      expect(await snapshot()).toEqual(first.before);
      const preview = await makePreview(first.id);
      const entry = preview.main!.items.find((one) => one.name === probe.name)!;
      await makeBatch(WEEK, first.id, {
        storage: "freezer",
        today: TODAY,
        takes: [{ itemId: entry.itemId, qty: probe.qty, cooked: probe.guess }],
        yieldGrams: 1000,
      });
      await undoBatch(WEEK, first.id);
      expect(await snapshot()).toEqual(first.before);
    }
  });
});

/** A week whose only real dinner (Tuesday) needs `grams` of `food` in total. */
async function weekNeeding(food: string, grams: number) {
  const state = await generatePlan(WEEK);
  const db = await getDb();
  const idea = (title: string, ingredients: { name: string; grams: number }[]) => ({
    title,
    summary: "",
    cuisine: null,
    cookMinutes: 20,
    ingredients: ingredients.map((one) => ({ name: one.name, qty: one.grams, unit: "g" as const, grams: one.grams, query: one.name })),
    extra: [],
    partial: false,
    sourceUrl: null,
    sourceType: null,
  });
  for (const meal of state.days.flatMap((day) => day.meals)) {
    if (meal.kind === "idea") {
      await db.update(planMeals).set({ cardId: null, source: "ai", alternates: [], idea: idea("Nothing much", [{ name: "water", grams: 240 }]) }).where(eq(planMeals.id, meal.id));
    }
  }
  const week = await getPlanState(WEEK);
  const dinner = week.days[1].meals.find((meal) => meal.slot === "dinner")!;
  await db
    .update(planMeals)
    .set({ idea: idea("Bowl", [{ name: food, grams: grams / dinner.servings }]) })
    .where(eq(planMeals.id, dinner.id));
  return dinner.id;
}

describe("after making: cover, shopping, cooking, nutrition follow the switch", () => {
  const W = 1000;
  for (const probe of [BEANS_GUESS_DRY, BEANS_GUESS_COOKED]) {
    const flipped = !probe.guess;
    const food = "black beans";

    it(`"${probe.name}" flipped to ${flipped ? "cooked" : "dry"}: shopping shortfall`, async () => {
      const need = 400;
      const results: Record<string, number> = {};
      for (const cooked of [probe.guess, flipped]) {
        const made = await make(probe, cooked, W);
        await weekNeeding(food, need);
        const dryCovered = W / made.from.ratio!;
        const short = buying(await getPlanState(WEEK))[food] ?? 0;
        results[String(cooked)] = short;
        const expected = Math.max(0, need - dryCovered);
        log(`${probe.name} cooked=${cooked}: covers ${dryCovered.toFixed(1)} g dry, buying`, short);
        if (expected === 0) expect(short).toBe(0);
        else {
          expect(short).toBeGreaterThanOrEqual(expected - 0.01);
          expect(short).toBeLessThan(expected + 5);
        }
      }
      expect(results[String(flipped)]).not.toBe(results[String(probe.guess)]);
    });

    it(`"${probe.name}" flipped to ${flipped ? "cooked" : "dry"}: cooking deducts at the switch's ratio, undo is exact`, async () => {
      const need = 100;
      const takes: Record<string, number> = {};
      for (const cooked of [probe.guess, flipped]) {
        const made = await make(probe, cooked, W);
        const dinner = await weekNeeding(food, need);
        const preview = await cookPreview(dinner);
        const line = preview.lines.find((one) => one.name === made.output.name)!;
        takes[String(cooked)] = line.take;
        expect(line.take).toBeCloseTo(Math.min(W, need * made.from.ratio!), 0);
        const before = await snapshot();
        await cookMeal(dinner);
        expect((await listPantry()).find((one) => one.id === made.output.id)?.grams ?? 0).toBeCloseTo(W - line.take, 0);
        await undoCook(dinner);
        expect(await snapshot()).toEqual(before);
        // Cooking and undoing it did not change what the batch is counted as.
        const after = (await listPantry()).find((one) => one.id === made.output.id)!;
        expect(after.madeFrom!.ratio).toBe(made.from.ratio);
        expect(after.madeFrom!.inputs).toEqual(made.from.inputs);
      }
      log(`${probe.name}: cooking take guess vs flipped`, takes);
      expect(takes[String(flipped)]).not.toBeCloseTo(takes[String(probe.guess)], 0);
    });

    it(`"${probe.name}" flipped to ${flipped ? "cooked" : "dry"}: nutrition of the cooked food`, async () => {
      const kcal: Record<string, number> = {};
      const ratios: Record<string, number> = {};
      for (const cooked of [probe.guess, flipped]) {
        const made = await make(probe, cooked, W);
        const dinner = await weekNeeding("cooked black beans", 500);
        const meal = (await getPlanState(WEEK)).days.flatMap((day) => day.meals).find((one) => one.id === dinner)!;
        kcal[String(cooked)] = meal.macros!.totals.kcal!;
        ratios[String(cooked)] = made.from.ratio!;
      }
      log(`${probe.name}: kcal per serving guess vs flipped, ratios`, [kcal, ratios]);
      // The same cooked weight stands for weight / ratio of dry beans.
      expect(kcal[String(probe.guess)] / kcal[String(flipped)]).toBeCloseTo(ratios[String(flipped)] / ratios[String(probe.guess)], 1);
    });
  }

  it("nothing re-guesses later: re-planning, the week, Prep state and cook previews leave the stored figures alone", async () => {
    const made = await make(BEANS_GUESS_DRY, true, W);
    const dinner = await weekNeeding("black beans", 100);
    await getPlanState(WEEK);
    await getPrepState(WEEK);
    await cookPreview(dinner);
    await generatePlan(WEEK);
    await getPlanState(WEEK);
    const after = (await listPantry()).find((one) => one.id === made.output.id)!;
    expect(after.madeFrom).toEqual(made.from);
    expect(after.grams).toBe(W);
  });

  it("observe: with a can of the same food also in the pantry, which lot cooking takes and what nutrition counts", async () => {
    const out: Record<string, unknown> = {};
    for (const cooked of [false, true]) {
      const made = await make(BEANS_GUESS_DRY, cooked, W);
      await addItems([item("canned black beans", 425)], "manual");
      const dinner = await weekNeeding("cooked black beans", 500);
      const meal = (await getPlanState(WEEK)).days.flatMap((day) => day.meals).find((one) => one.id === dinner)!;
      const lines = (await cookPreview(dinner)).lines.map((line) => [line.name, Math.round(line.take)]);
      out[String(cooked)] = { ratio: made.from.ratio, kcal: meal.macros!.totals.kcal, takes: lines };
    }
    log("batch + canned beans: per switch", out);
  });

  it("batch prep with the switch makes 0 external calls", async () => {
    resetCallCounters();
    await make(BEANS_GUESS_DRY, true, W);
    expect(callCounters.ai.count()).toBe(0);
  });
});

describe("takes[].cooked through the API", () => {
  const body = (cooked: unknown) => ({ storage: "fridge", today: TODAY, takes: [{ itemId: 1, qty: 1, cooked }] });

  it("accepts true, false or left out; rejects every other type", () => {
    expect(makeBody.safeParse(body(true)).success).toBe(true);
    expect(makeBody.safeParse(body(false)).success).toBe(true);
    expect(makeBody.safeParse({ storage: "fridge", today: TODAY, takes: [{ itemId: 1, qty: 1 }] }).success).toBe(true);
    for (const bad of ["true", "yes", 1, 0, null, {}, [], "cooked"]) {
      expect(makeBody.safeParse(body(bad)).success, JSON.stringify(bad)).toBe(false);
    }
    // Unknown keys are still refused, and the meal Cooked body does not take the flag.
    expect(makeBody.safeParse({ storage: "fridge", today: TODAY, takes: [{ itemId: 1, qty: 1, dry: true }] }).success).toBe(false);
    expect(cookBody.safeParse({ takes: [{ itemId: 1, qty: 1, cooked: true }] }).success).toBe(false);
  });

  it("refuses a flag on a non-main item (another input, a dressing input), and saves nothing", async () => {
    await addPerson("Ana");
    await addItems([item("black beans", 460), item("salt", 100), item("bay leaf", 10)], "manual");
    const before = await snapshot();
    const id = await planOf("Black beans");
    const preview = await makePreview(id);
    const all = [...preview.lines, ...preview.others];
    const mainEntry = preview.main!.items.find((one) => one.name === "black beans")!;
    for (const other of all.filter((line) => line.itemId !== mainEntry.itemId)) {
      for (const cooked of [true, false]) {
        await expect(
          makeBatch(WEEK, id, {
            storage: "fridge",
            today: TODAY,
            takes: [{ itemId: mainEntry.itemId, qty: 460 }, { itemId: other.itemId, qty: 1, cooked }],
          }),
        ).rejects.toThrow(/main ingredient/);
      }
    }
    expect(await snapshot()).toEqual(before);
    expect((await getPrepState(WEEK)).batches.find((batch) => batch.id === id)!.status).toBe("planned");

    // A dressing has no main ingredient to flag.
    await addItems([item("plain yogurt", 300)], "manual");
    const dressing = await planOf("Yogurt herb dressing");
    const yogurt = (await makePreview(dressing)).lines.find((line) => line.name === "plain yogurt")!;
    await expect(
      makeBatch(WEEK, dressing, { storage: "fridge", today: TODAY, takes: [{ itemId: yogurt.itemId, qty: 245, cooked: true }] }),
    ).rejects.toThrow(/main ingredient/);
  });
});

describe("hard rules ignore the switch and follow what was taken", () => {
  for (const cooked of [true, false, undefined]) {
    it(`"sesame black beans" taken with the switch ${String(cooked)}: contents and the meal block`, async () => {
      await addPerson("Sam");
      const [sam] = await listPeople();
      await addRules(sam.id, "sesame", "allergy");
      await addItems([item("sesame black beans", 460), item("salt", 100)], "manual");
      const id = await planOf("Black beans");
      const preview = await makePreview(id);
      const entry = preview.main!.items.find((one) => one.name === "sesame black beans");
      expect(entry, "sesame black beans is offered as a stand-in").toBeDefined();
      await makeBatch(WEEK, id, {
        storage: "fridge",
        today: TODAY,
        takes: [{ itemId: entry!.itemId, qty: 460, ...(cooked === undefined ? {} : { cooked }) }],
        yieldGrams: 900,
      });
      const output = (await listPantry()).find((one) => one.source === "prep")!;
      expect(output.madeFrom!.contents.map((one) => one.toLowerCase())).toContain("sesame black beans");
      const dinner = await weekNeeding("cooked black beans", 300);
      const state = await getPlanState(WEEK);
      const meal = state.days.flatMap((day) => day.meals).find((one) => one.id === dinner)!;
      expect(meal.title).toBeNull();
      expect(JSON.stringify(state.days).toLowerCase()).not.toContain('"bowl"');
    });
  }
});

describe("the builder's two stated limits", () => {
  it("observe + check: the suggested take comes from names, but the amount can be typed so the switch gives the right figures", async () => {
    await addPerson("Ana");
    await addItems([item("white rice (made Sunday)", 1000), item("salt", 100)], "manual");
    const id = await planOf("White rice");
    const preview = await makePreview(id);
    const main = preview.main!;
    const entry = main.items.find((one) => one.name === "white rice (made Sunday)")!;
    const suggested = preview.lines.find((line) => line.itemId === entry.itemId)?.take ?? null;
    log("Made it: 'white rice (made Sunday)' 1000 g (really cooked): guess ready, suggested take, recipe dry g, ratio", [entry.ready, suggested, main.grams, entry.ratio]);
    expect(entry.ready).toBe(false);
    // With the suggestion left and the switch flipped, only a third of the recipe's rice counts as used.
    const left = [{ itemId: entry.itemId, qty: suggested!, cooked: true }];
    log("suggested take with switch on: counted dry g, field starts at", [takenOfMain(main, left).grams, usualYield(main, left, preview.yieldGrams)]);
    // Correctable: typing the cooked weight that stands for the recipe's dry amount.
    const typed = Math.round(main.grams! * entry.ratio!);
    const takes = [{ itemId: entry.itemId, qty: typed, cooked: true }];
    expect(takenOfMain(main, takes).grams!).toBeCloseTo(main.grams!, 0);
    expect(Math.abs(usualYield(main, takes, preview.yieldGrams) - preview.yieldGrams)).toBeLessThanOrEqual(1);
  });

  it("observe + check: hand-typed stock is classed by the guess in shopping; editing its name corrects it", async () => {
    await addPerson("Ana");
    const [cookedRice] = await addItems([item("white rice (made Sunday)", 600)], "manual");
    await weekNeeding("white rice", 300);
    const before = buying(await getPlanState(WEEK))["white rice"] ?? 0;
    log("shopping: 300 g dry white rice needed, pantry 600 g 'white rice (made Sunday)' (really cooked, ~200 g dry)", before);
    await updateItem(cookedRice.id, { name: "cooked white rice" });
    const after = buying(await getPlanState(WEEK))["white rice"] ?? 0;
    log("after renaming it 'cooked white rice'", after);
    expect(after).toBeGreaterThanOrEqual(99.99);
    expect(after).toBeLessThan(105);

    await reset();
    await addPerson("Ana");
    const [dryRice] = await addItems([item("rice, not cooked", 400)], "manual");
    await weekNeeding("white rice", 300);
    const dryBefore = buying(await getPlanState(WEEK))["white rice"] ?? 0;
    log("shopping: 300 g dry white rice needed, pantry 400 g 'rice, not cooked' (really dry)", dryBefore);
    await updateItem(dryRice.id, { name: "dry white rice" });
    const dryAfter = buying(await getPlanState(WEEK))["white rice"] ?? 0;
    log("after renaming it 'dry white rice'", dryAfter);
    expect(dryAfter).toBe(0);
  });
});
