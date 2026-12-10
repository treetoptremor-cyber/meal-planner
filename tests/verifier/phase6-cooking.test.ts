// Verifier (phase 6): cooking, undo, mixed units, skipping and ticking off the shopping list,
// checked independently of the builder's tests. Mock AI and mock FoodData Central only.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import {
  aiCalls,
  apiCache,
  cookEvents,
  ingredientFoods,
  libraryCards,
  pantryItems,
  people,
  planMeals,
  plans,
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { addPerson, addRules, listPeople, removePerson } from "@/lib/household/store";
import { addItems, deleteItem, listPantry } from "@/lib/pantry/store";
import type { Category, ItemDraft, Unit } from "@/lib/pantry/types";
import { setChecked } from "@/lib/plan/checkoff";
import { cookMeal, cookPreview, undoCook } from "@/lib/plan/cook";
import { generatePlan, getPlanState, replanWeek, swapMeal, updateMeal } from "@/lib/plan/store";
import type { MealView, PlanState } from "@/lib/plan/types";

const WEEK = "2027-02-01";
const NEXT = "2027-02-08";
const TODAY = "2027-02-01";

beforeEach(async () => {
  vi.unstubAllEnvs();
  mockAi.reset();
  const db = await getDb();
  for (const table of [cookEvents, shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings]) {
    await db.delete(table);
  }
  resetCallCounters();
});

const counts = () => ({ ai: callCounters.ai.count(), nutrition: callCounters.nutrition.count() });
type Line = [name: string, qty: number | null, unit: Unit | null, grams: number | null];

async function setDish(mealId: number, lines: Line[], title = "Verifier dish") {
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
        ingredients: lines.map(([name, qty, unit, grams]) => ({ name, qty, unit, grams, query: name })),
        extra: [],
        partial: false,
        sourceUrl: null,
        sourceType: null,
      },
    })
    .where(eq(planMeals.id, mealId));
}

async function plainWeek(week = WEEK): Promise<PlanState> {
  const state = await generatePlan(week);
  for (const meal of state.days.flatMap((day) => day.meals)) {
    if (meal.kind === "idea") await setDish(meal.id, [["water", 1, "cup", 240]], "Plain");
  }
  resetCallCounters();
  return getPlanState(week);
}

const at = (state: PlanState, day: number, slot: "lunch" | "dinner"): MealView =>
  state.days[day].meals.find((meal) => meal.slot === slot)!;
const tracked = (name: string, qty: number, unit: Unit, grams: number | null, extra: Partial<ItemDraft> = {}): ItemDraft => ({
  name,
  category: "other" as Category,
  kind: "tracked",
  qty,
  unit,
  grams,
  status: "in",
  useBy: null,
  ...extra,
});
const staple = (name: string, status: ItemDraft["status"] = "in"): ItemDraft =>
  tracked(name, 1, "item", 40, { kind: "staple", category: "spices", status });
const stock = (...items: ItemDraft[]) => addItems(items, "manual");
const table = async () =>
  Object.fromEntries((await listPantry()).map((e) => [e.name, e.kind === "staple" ? e.status : [e.qty, e.unit, e.grams]]));
const rawPantry = async () =>
  (await (await getDb()).select().from(pantryItems)).sort((a, b) => a.id - b.id);
const named = async (name: string) => (await listPantry()).find((e) => e.name === name)!;

// ---------------------------------------------------------------------------------------

describe("Done when: cooking leaves exactly the expected pantry amounts", () => {
  it("3 people, 1 guest, leftovers for 3: preview and result scaled to 7 servings", async () => {
    await stock(tracked("lentils", 2, "kg", 2000), tracked("onions", 10, "item", 1500), tracked("spinach", 300, "g", 300));
    for (const name of ["Ana", "Bo", "Cy"]) await addPerson(name);
    const week = await plainWeek();
    const thu = at(week, 3, "dinner").id;
    await setDish(thu, [
      ["lentils", 80, "g", 80],
      ["onion", 0.5, "item", 75],
      ["spinach", 40, "g", 40],
    ]);
    await updateMeal(thu, { guests: 1 });
    const preview = await cookPreview(thu);
    expect(preview.servings).toBe(7);
    expect(Object.fromEntries(preview.lines.map((l) => [l.name, l.take]))).toEqual({ lentils: 0.56, onions: 3.5, spinach: 280 });
    await cookMeal(thu);
    expect(await table()).toEqual({ lentils: [1.44, "kg", 1440], onions: [6.5, "item", 975], spinach: [20, "g", 20] });
    expect(counts()).toEqual({ ai: 0, nutrition: 0 });
  });

  it("next lunch switched to its own idea: the dinner is cooked for its eaters only", async () => {
    await stock(tracked("rice", 1000, "g", 1000));
    for (const name of ["Ana", "Bo"]) await addPerson(name);
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [["rice", 100, "g", 100]]);
    await updateMeal(at(week, 2, "lunch").id, { kind: "idea" });
    expect((await cookPreview(tue)).servings).toBe(2);
    await cookMeal(tue);
    expect(await table()).toEqual({ rice: [800, "g", 800] });
  });

  it("a person taken off a dinner lowers what is taken", async () => {
    await stock(tracked("rice", 1000, "g", 1000));
    for (const name of ["Ana", "Bo"]) await addPerson(name);
    const [ana] = (await listPeople()).map((p) => p.id);
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [["rice", 100, "g", 100]]);
    await updateMeal(tue, { attendees: [ana] });
    // 1 at dinner + 2 at Wednesday's leftover lunch.
    expect((await cookPreview(tue)).servings).toBe(3);
    await cookMeal(tue);
    expect(await table()).toEqual({ rice: [700, "g", 700] });
  });

  it("an own-idea lunch can be cooked; Sunday dinner is cooked for next Monday's lunch too", async () => {
    await stock(tracked("pasta", 1000, "g", 1000), tracked("rice", 1000, "g", 1000));
    for (const name of ["Ana", "Bo"]) await addPerson(name);
    const week = await plainWeek();
    // First week: Monday lunch is its own idea.
    const mon = at(week, 0, "lunch");
    expect(mon.kind).toBe("idea");
    await setDish(mon.id, [["pasta", 100, "g", 100]]);
    await cookMeal(mon.id);
    expect((await table()).pasta).toEqual([800, "g", 800]);
    const sun = at(week, 6, "dinner").id;
    await setDish(sun, [["rice", 50, "g", 50]]);
    expect((await cookPreview(sun)).servings).toBe(4);
    await cookMeal(sun);
    expect((await table()).rice).toEqual([800, "g", 800]);
  });

  it("leftover lunches can't be cooked and take nothing; skipping takes nothing", async () => {
    await stock(tracked("rice", 1000, "g", 1000));
    for (const name of ["Ana", "Bo"]) await addPerson(name);
    const week = await plainWeek();
    await setDish(at(week, 1, "dinner").id, [["rice", 100, "g", 100]]);
    const lunch = at(week, 2, "lunch");
    expect(lunch.kind).toBe("leftover");
    await expect(cookPreview(lunch.id)).rejects.toThrow();
    await expect(cookMeal(lunch.id)).rejects.toThrow();
    const before = await rawPantry();
    await updateMeal(lunch.id, { status: "skipped" });
    await updateMeal(at(week, 1, "dinner").id, { status: "skipped" });
    await expect(cookMeal(at(week, 1, "dinner").id)).rejects.toThrow();
    expect(await rawPantry()).toEqual(before);
    expect(await (await getDb()).select().from(cookEvents)).toEqual([]);
  });

  it("staples are never deducted, even if a request asks; they are offered as 'running low?'", async () => {
    await stock(staple("cumin"), staple("olive oil"), tracked("rice", 500, "g", 500));
    await addPerson("Ana");
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [
      ["cumin", 1, "tsp", 2],
      ["olive oil", 2, "tbsp", 27],
      ["rice", 100, "g", 100],
    ]);
    const preview = await cookPreview(tue);
    expect(preview.staples.map((s) => s.name).sort()).toEqual(["cumin", "olive oil"]);
    expect(preview.lines.map((l) => l.name)).toEqual(["rice"]);
    const cumin = await named("cumin");
    await expect(cookMeal(tue, { takes: [{ itemId: cumin.id, qty: 1 }] })).rejects.toThrow(/staple/);
    expect(await table()).toEqual({ cumin: "in", "olive oil": "in", rice: [500, "g", 500] });
    await cookMeal(tue, { staples: [{ itemId: cumin.id, status: "out" }] });
    expect(await table()).toEqual({ cumin: "out", "olive oil": "in", rice: [300, "g", 300] });
    const staples = (await listPantry()).filter((e) => e.kind === "staple");
    expect(staples.every((s) => s.qty === null)).toBe(true);
  });

  it("never below zero: taking more than there is removes the entry, and undo brings it back exactly", async () => {
    await stock(tracked("kale", 1, "bunch", 190), tracked("rice", 500, "g", 500));
    await addPerson("Ana");
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [["kale", 1, "bunch", 190]]);
    const before = await rawPantry();
    const kale = await named("kale");
    const rice = await named("rice");
    await cookMeal(tue, { takes: [{ itemId: kale.id, qty: 50 }, { itemId: rice.id, qty: 9999 }] });
    expect(await rawPantry()).toEqual([]);
    await undoCook(tue);
    expect(await rawPantry()).toEqual(before);
  });

  it("rejects negative amounts at the API layer", async () => {
    const { cookBody } = await import("@/lib/plan/validation");
    expect(cookBody.safeParse({ takes: [{ itemId: 1, qty: -1 }] }).success).toBe(false);
    expect(cookBody.safeParse({ takes: [{ itemId: 1, qty: Number.NaN }] }).success).toBe(false);
  });
});

describe("Done when: undo restores amounts exactly", () => {
  it("restores every column of every entry (tracked, used-up and staples) and can repeat", async () => {
    await stock(
      tracked("chicken thighs", 1.5, "lb", 680.4, { useBy: "2027-02-03", category: "meat_seafood" }),
      tracked("chicken thighs", 1, "lb", 453.6, { useBy: "2027-02-05", category: "meat_seafood" }),
      tracked("carrots", 2, "item", 122.3),
      tracked("milk", 3.3, "cup", 792.1),
      staple("paprika", "in"),
    );
    for (const name of ["Ana", "Bo"]) await addPerson(name);
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [
      ["chicken thighs", 0.5, "lb", 226.8],
      ["carrot", 1, "item", 61],
      ["milk", 0.33, "cup", 79.2],
      ["paprika", 1, "tsp", 2],
    ]);
    const before = await rawPantry();
    const paprika = await named("paprika");
    await cookMeal(tue, { staples: [{ itemId: paprika.id, status: "low" }] });
    const cooked = await table();
    // Earliest use-by first: the 1.5 lb entry is used up, 0.5 lb from the next.
    expect(cooked["chicken thighs"]).toEqual([0.5, "lb", 226.8]);
    expect(cooked).not.toHaveProperty("carrots");
    expect(cooked.paprika).toBe("low");
    await undoCook(tue);
    expect(await rawPantry()).toEqual(before);
    await expect(undoCook(tue)).rejects.toThrow();
    for (let round = 0; round < 3; round++) {
      await cookMeal(tue);
      await undoCook(tue);
    }
    expect(await rawPantry()).toEqual(before);
    const events = await (await getDb()).select().from(cookEvents);
    expect(events).toHaveLength(4);
    expect(events.every((e) => e.undoneAt !== null)).toBe(true);
  });

  it("an entry deleted by the user after cooking gets back what was taken", async () => {
    await stock(tracked("rice", 1000, "g", 1000));
    await addPerson("Ana");
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [["rice", 100, "g", 100]]);
    await cookMeal(tue);
    await deleteItem((await named("rice")).id);
    await undoCook(tue);
    expect(await table()).toEqual({ rice: [200, "g", 200] });
  });

  it("two cooks at once: only one deducts", async () => {
    await stock(tracked("rice", 1000, "g", 1000));
    await addPerson("Ana");
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [["rice", 100, "g", 100]]);
    const results = await Promise.allSettled([cookMeal(tue), cookMeal(tue), cookMeal(tue)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await table()).toEqual({ rice: [800, "g", 800] });
    const undos = await Promise.allSettled([undoCook(tue), undoCook(tue)]);
    expect(undos.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await table()).toEqual({ rice: [1000, "g", 1000] });
  });

  it("a cooked meal can't be swapped or edited, survives a re-plan, and can still be undone", async () => {
    await stock(tracked("rice", 1000, "g", 1000));
    await addPerson("Ana");
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [["rice", 100, "g", 100]], "Kept rice");
    await cookMeal(tue);
    await expect(swapMeal(tue)).rejects.toThrow();
    await expect(updateMeal(tue, { guests: 3 })).rejects.toThrow();
    await expect(updateMeal(tue, { status: "skipped" })).rejects.toThrow();
    const replanned = await replanWeek(WEEK);
    expect(at(replanned, 1, "dinner")).toMatchObject({ id: tue, status: "cooked", title: "Kept rice" });
    await undoCook(tue);
    expect(await table()).toEqual({ rice: [1000, "g", 1000] });
  });
});

describe("Done when: mixed units deduct correctly", () => {
  it("cups from grams, grams from cups, ml from cups, oz from lb, tbsp from ml, kg from g", async () => {
    await stock(
      tracked("flour", 1000, "g", 1000),
      tracked("rice", 4, "cup", 740), // 185 g a cup
      tracked("milk", 4, "cup", 976),
      tracked("ground beef", 2, "lb", 907.2),
      tracked("soy milk", 1000, "ml", 1000),
      tracked("potatoes", 2, "kg", 2000),
    );
    for (const name of ["Ana", "Bo"]) await addPerson(name);
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id; // 4 servings
    await setDish(tue, [
      ["flour", 0.25, "cup", 30], // 120 g
      ["rice", 92.5, "g", 92.5], // 370 g = 2 cups
      ["milk", 59.15, "ml", 61], // 236.6 ml = 1 cup
      ["ground beef", 4, "oz", 113.4], // 16 oz = 1 lb
      ["soy milk", 1, "tbsp", 15], // 59.15 ml
      ["potatoes", 250, "g", 250], // 1 kg
    ]);
    await cookMeal(tue);
    const after = await table();
    expect(after.flour[0]).toBeCloseTo(880, 6);
    expect(after.rice[0]).toBeCloseTo(2, 6);
    expect(after.milk[0]).toBeCloseTo(3, 3);
    expect(after["ground beef"]).toEqual([1, "lb", 453.6]);
    expect(after["soy milk"][0]).toBeCloseTo(940.85, 1);
    expect(after.potatoes).toEqual([1, "kg", 1000]);
    expect(after.rice[2]).toBeCloseTo(370, 1);
    await undoCook(tue);
    expect(await table()).toEqual({
      flour: [1000, "g", 1000],
      rice: [4, "cup", 740],
      milk: [4, "cup", 976],
      "ground beef": [2, "lb", 907.2],
      "soy milk": [1000, "ml", 1000],
      potatoes: [2, "kg", 2000],
    });
  });
});

describe("Done when: ticking off shopping adds to the pantry", () => {
  it('"2 lb chicken thighs": in the pantry with 907.2 g and a use-by date, 0 external calls; untick removes it', async () => {
    for (const name of ["Ana", "Bo"]) await addPerson(name);
    const week = await plainWeek();
    await setDish(at(week, 3, "dinner").id, [["chicken thighs", 0.5, "lb", 226.8]]);
    const state = await getPlanState(WEEK);
    const line = state.shopping.find((s) => s.name === "chicken thighs")!;
    expect(line).toMatchObject({ qty: 2, unit: "lb" });
    resetCallCounters();
    await Promise.all([setChecked(line.id, true, TODAY), setChecked(line.id, true, TODAY)]);
    const items = await listPantry();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: "chicken thighs", kind: "tracked", qty: 2, unit: "lb", grams: 907.2 });
    expect(items[0].useBy).toMatch(/^2027-02-0\d$/);
    expect(items[0].useBy! > TODAY).toBe(true);
    expect(counts()).toEqual({ ai: 0, nutrition: 0 });
    // Now in the pantry, so cooking it takes from it.
    const after = await getPlanState(WEEK);
    expect(after.shopping.filter((s) => s.name === "chicken thighs" && !s.checked)).toEqual([]);
    expect((await cookPreview(at(after, 3, "dinner").id)).lines).toMatchObject([{ name: "chicken thighs", take: 2 }]);
    await setChecked(line.id, false, TODAY);
    expect(await listPantry()).toEqual([]);
  });

  it("the date comes from the request (the phone's day), and a bad date is refused", async () => {
    const { checkBody } = await import("@/lib/plan/validation");
    expect(checkBody.safeParse({ checked: true, today: "2027-13-40" }).success).toBe(false);
    expect(checkBody.safeParse({ checked: true, today: "x" }).success).toBe(false);
    expect(checkBody.safeParse({ checked: true, extra: 1 }).success).toBe(false);
  });
});

describe("hard rules and call budgets on the new paths", () => {
  const option = (title: string, names: string[]) => ({
    title,
    summary: "A dish.",
    cuisine: null,
    cook_minutes: 20,
    ingredients: names.map((name) => ({ name, qty: 100, unit: "g", grams: 100, query: name })),
  });
  const slotsOf = (prompt: AiPrompt) => JSON.parse(prompt.input) as { slots: { index: number }[]; round: number };

  it("skipping Sunday: a hostile AI lunch for next Monday never reaches the UI; ≤2 calls; a repeat makes 0", async () => {
    await addPerson("Ana");
    await addPerson("Bo");
    const [ana, bo] = (await listPeople()).map((p) => p.id);
    await addRules(ana, "peanut, sesame", "allergy");
    await addRules(bo, "vegetarian, shellfish, milk", "allergy");
    const first = await generatePlan(WEEK);
    await generatePlan(NEXT);
    const bad = ["pesto", "fish sauce", "Worcestershire sauce", "ghee", "tahini"];
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => ({
      slots: slotsOf(prompt).slots.map(({ index }) => ({
        index,
        options: [0, 1, 2].map((n) => option(`Sneaky ${index}-${n}-${slotsOf(prompt).round}`, ["rice", bad[(index + n) % bad.length]])),
      })),
    }));
    resetCallCounters();
    const sunday = at(first, 6, "dinner").id;
    await updateMeal(sunday, { status: "skipped" });
    expect(counts().ai).toBeLessThanOrEqual(2);
    const next = await getPlanState(NEXT);
    expect(at(next, 0, "lunch")).toMatchObject({ kind: "idea", state: "needs_pick", title: null });
    expect(JSON.stringify(next)).not.toMatch(/pesto|fish sauce|worcestershire|ghee|tahini|sneaky/i);
    expect(JSON.stringify(await getPlanState(WEEK))).not.toMatch(/pesto|fish sauce|worcestershire|ghee|tahini|sneaky/i);

    await updateMeal(sunday, { status: "planned" });
    resetCallCounters();
    await updateMeal(sunday, { status: "skipped" });
    expect(counts()).toEqual({ ai: 0, nutrition: 0 });
  });

  it("skipping Sunday with a good AI answer: 1 call, and skip / unskip / skip again makes 0", async () => {
    await addPerson("Ana");
    const first = await generatePlan(WEEK);
    await generatePlan(NEXT);
    resetCallCounters();
    const sunday = at(first, 6, "dinner").id;
    await updateMeal(sunday, { status: "skipped" });
    expect(counts().ai).toBeLessThanOrEqual(1);
    expect(at(await getPlanState(NEXT), 0, "lunch")).toMatchObject({ kind: "idea", state: "ready" });
    await updateMeal(sunday, { status: "planned" });
    resetCallCounters();
    await updateMeal(sunday, { status: "skipped" });
    await updateMeal(sunday, { status: "planned" });
    await updateMeal(sunday, { status: "skipped" });
    expect(counts()).toEqual({ ai: 0, nutrition: 0 });
  });

  it("cooking, undoing, skipping and ticking make 0 external calls", async () => {
    await stock(tracked("rice", 1000, "g", 1000));
    await addPerson("Ana");
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [["rice", 100, "g", 100], ["leeks", 1, "item", 90]]);
    resetCallCounters();
    await cookPreview(tue);
    await cookMeal(tue);
    await undoCook(tue);
    await updateMeal(at(week, 4, "dinner").id, { status: "skipped" });
    for (const line of (await getPlanState(WEEK)).shopping) await setChecked(line.id, true, TODAY);
    expect(counts()).toEqual({ ai: 0, nutrition: 0 });
  });

  it("a person removed after planning: cooking still works and scales to who is left", async () => {
    await stock(tracked("rice", 1000, "g", 1000));
    await addPerson("Ana");
    await addPerson("Bo");
    const [, bo] = (await listPeople()).map((p) => p.id);
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [["rice", 100, "g", 100]]);
    await removePerson(bo);
    expect((await cookPreview(tue)).servings).toBe(2);
  });

  it("cook_events store amounts only, never recipe text", async () => {
    await stock(tracked("rice", 1000, "g", 1000));
    await addPerson("Ana");
    const week = await plainWeek();
    const tue = at(week, 1, "dinner").id;
    await setDish(tue, [["rice", 100, "g", 100]]);
    await cookMeal(tue);
    const [event] = await (await getDb()).select().from(cookEvents);
    expect(Object.keys(event.deductions).sort()).toEqual(["items", "staples"]);
    expect(JSON.stringify(event)).not.toMatch(/preheat|simmer|stir|step \d/i);
  });
});
