// Phase 6 "Done when": cooking, undo, mixed units, skipping and ticking off the shopping list.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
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
import { addPerson, addRules, listPeople } from "@/lib/household/store";
import { amountIn } from "@/lib/pantry/amounts";
import { shelfLifeDays } from "@/lib/pantry/shelf-life";
import { addItems, deleteItem, listPantry, updateItem } from "@/lib/pantry/store";
import type { Category, ItemDraft, Unit } from "@/lib/pantry/types";
import { setChecked } from "@/lib/plan/checkoff";
import { cookMeal, cookPreview, undoCook } from "@/lib/plan/cook";
import { remainderOf, suggestDeductions } from "@/lib/plan/deduct";
import { generatePlan, getPlanState, replanWeek, swapMeal, updateMeal } from "@/lib/plan/store";
import type { PlanState } from "@/lib/plan/types";
import { cookBody, mealPatchBody } from "@/lib/plan/validation";

const WEEK = "2026-12-14";
const NEXT = "2026-12-21";
const TODAY = "2026-12-14";

beforeEach(async () => {
  vi.unstubAllEnvs();
  mockAi.reset();
  const db = await getDb();
  for (const table of [cookEvents, shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings]) {
    await db.delete(table);
  }
  resetCallCounters();
});

async function household(...names: string[]) {
  for (const name of names) await addPerson(name);
  return (await listPeople()).map((person) => person.id);
}

type Line = [name: string, qty: number | null, unit: Unit | null, grams: number | null];

/** Gives a planned meal exactly these ingredients, per serving. */
async function setDish(mealId: number, lines: Line[], title = "Test dish") {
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

/** A planned week whose every meal needs nothing, so each test adds only what it is about. */
async function blankWeek(week = WEEK): Promise<PlanState> {
  const state = await generatePlan(week);
  for (const meal of state.days.flatMap((day) => day.meals)) {
    if (meal.kind === "idea") await setDish(meal.id, [["water", 1, "cup", 240]], "Nothing much");
  }
  const blank = await getPlanState(week);
  resetCallCounters();
  return blank;
}

const at = (state: PlanState, day: number, slot: "lunch" | "dinner") => state.days[day].meals.find((meal) => meal.slot === slot)!;

const item = (name: string, qty: number, unit: Unit, grams: number | null, extra: Partial<ItemDraft> = {}): ItemDraft => ({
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
const staple = (name: string, status: ItemDraft["status"] = "in") =>
  item(name, 1, "item", 40, { kind: "staple", category: "spices", status });
const stock = (...items: ItemDraft[]) => addItems(items, "manual");

/** name -> [qty, unit, grams] */
const amounts = async () =>
  Object.fromEntries((await listPantry()).map((entry) => [entry.name, [entry.qty, entry.unit, entry.grams]]));
const named = async (name: string) => (await listPantry()).find((entry) => entry.name === name)!;
const buying = (state: PlanState, name: string) => state.shopping.filter((line) => line.name === name);
const noCalls = () => expect([callCounters.ai.count(), callCounters.nutrition.count()]).toEqual([0, 0]);

/** Two people; Tuesday dinner is 4 servings, two of them Wednesday's lunch. */
async function tuesday(lines: Line[]) {
  await household("Ana", "Bo");
  const state = await blankWeek();
  await setDish(at(state, 1, "dinner").id, lines);
  return { state, dinner: at(state, 1, "dinner").id, lunch: at(state, 2, "lunch").id };
}

describe("cooking a meal", () => {
  it("previews, then leaves exactly the expected amounts, leftovers included", async () => {
    await stock(
      item("rice", 1000, "g", 1000),
      item("carrots", 6, "item", 360),
      item("chicken thighs", 2, "lb", 907.2),
      item("kale", 1, "bunch", 190),
    );
    const { dinner } = await tuesday([
      ["rice", 75, "g", 75],
      ["carrot", 1, "item", 60],
      ["chicken thighs", 4, "oz", 113.4],
    ]);
    const before = await listPantry();

    const preview = await cookPreview(dinner);
    expect(preview.servings).toBe(4);
    expect(Object.fromEntries(preview.lines.map((line) => [line.name, line.take]))).toEqual({
      rice: 300,
      carrots: 4,
      "chicken thighs": 1,
    });
    expect(preview.others.map((other) => other.name)).toEqual(["kale"]);
    // Looking changes nothing.
    expect(await listPantry()).toEqual(before);

    const state = await cookMeal(dinner);
    expect(await amounts()).toEqual({
      rice: [700, "g", 700],
      carrots: [2, "item", 120],
      "chicken thighs": [1, "lb", 453.6],
      kale: [1, "bunch", 190],
    });
    expect(at(state, 1, "dinner")).toMatchObject({ status: "cooked", servings: 4 });
    noCalls();
  });

  it("undo restores everything exactly", async () => {
    await stock(
      item("rice", 1000, "g", 1000, { useBy: "2027-01-01" }),
      item("carrots", 4, "item", 243.7),
      item("milk", 4, "cup", 960),
      staple("cumin"),
    );
    const { dinner } = await tuesday([
      ["rice", 75, "g", 75],
      ["carrots", 1, "item", 60],
      ["milk", 50, "g", 50],
      ["cumin", 1, "tsp", 2],
    ]);
    const before = await listPantry();
    const cumin = await named("cumin");

    await cookMeal(dinner, { staples: [{ itemId: cumin.id, status: "low" }] });
    // All the carrots are gone, so the entry is too.
    expect((await listPantry()).map((entry) => entry.name).sort()).toEqual(["cumin", "milk", "rice"]);
    const state = await undoCook(dinner);

    expect(await listPantry()).toEqual(before);
    expect(at(state, 1, "dinner")).toMatchObject({ status: "planned", servings: 4 });
    noCalls();
    // And it can be cooked and undone again.
    await cookMeal(dinner);
    await undoCook(dinner);
    expect(await listPantry()).toEqual(before);
  });

  it("takes mixed units: cups from grams, grams from cups, and more", async () => {
    await stock(
      item("rice", 1000, "g", 1000),
      item("milk", 4, "cup", 960),
      item("flour", 2, "lb", 907.2),
      item("broth", 1, "l", 1000),
      item("garlic", 1, "head", 50),
      item("yogurt", 2, "cup", null),
    );
    const { dinner } = await tuesday([
      ["rice", 0.5, "cup", 90], // 360 g
      ["milk", 120, "g", 120], // 480 g = 2 cups
      ["flour", 2, "oz", 56.7], // 8 oz = 0.5 lb
      ["broth", 1, "cup", null], // 4 cups = 946.352 ml
      ["garlic", 1, "clove", 3], // 12 g of a 50 g head
      ["yogurt", 4, "tbsp", null], // 16 tbsp = 1 cup, with no weight at all
    ]);
    await cookMeal(dinner);
    expect(await amounts()).toEqual({
      rice: [640, "g", 640],
      milk: [2, "cup", 480],
      flour: [1.5, "lb", 680.4],
      broth: [0.0536, "l", 53.6],
      garlic: [0.76, "head", 38],
      yogurt: [1, "cup", null],
    });
    await undoCook(dinner);
    expect(await amounts()).toMatchObject({ rice: [1000, "g", 1000], milk: [4, "cup", 960], broth: [1, "l", 1000] });
  });

  it("never goes below zero, and removes what is used up", async () => {
    await stock(item("rice", 100, "g", 100), item("eggs", 2, "item", 100));
    const { dinner } = await tuesday([
      ["rice", 75, "g", 75],
      ["eggs", 1, "item", 50],
    ]);
    const preview = await cookPreview(dinner);
    expect(preview.lines.map((line) => line.take).sort((a, b) => a - b)).toEqual([2, 100]);
    expect(preview.short.sort()).toEqual(["eggs", "rice"]);
    // Asking for far more than there is takes what there is.
    await cookMeal(dinner, { takes: preview.lines.map((line) => ({ itemId: line.itemId, qty: 9999 })) });
    expect(await listPantry()).toEqual([]);
    await undoCook(dinner);
    expect(await amounts()).toEqual({ rice: [100, "g", 100], eggs: [2, "item", 100] });
  });

  it("uses the entry to use soonest first, then the next", async () => {
    await stock(
      item("rice", 500, "g", 500, { useBy: "2027-06-01" }),
      item("Rice", 100, "g", 100, { useBy: "2026-12-20" }),
    );
    const { dinner } = await tuesday([["rice", 75, "g", 75]]);
    await cookMeal(dinner);
    expect((await listPantry()).map((entry) => [entry.name, entry.qty])).toEqual([["rice", 300]]);
  });

  it("takes what the user changed it to, including something not suggested", async () => {
    await stock(item("rice", 1000, "g", 1000), item("chicken", 600, "g", 600));
    const { dinner } = await tuesday([
      ["rice", 75, "g", 75],
      ["chicken thighs", 100, "g", 100],
    ]);
    const preview = await cookPreview(dinner);
    expect(preview.missing).toEqual(["chicken thighs"]);
    const [rice] = preview.lines;
    const [chicken] = preview.others;
    await cookMeal(dinner, {
      takes: [
        { itemId: rice.itemId, qty: 0 },
        { itemId: chicken.itemId, qty: 250 },
      ],
    });
    expect(await amounts()).toEqual({ rice: [1000, "g", 1000], chicken: [350, "g", 350] });
  });

  it("lists what it can't work out with nothing taken", async () => {
    await stock(item("spinach", 1, "bag", null));
    const { dinner } = await tuesday([["spinach", 30, "g", 30]]);
    const preview = await cookPreview(dinner);
    expect(preview.lines).toMatchObject([{ name: "spinach", take: 0, have: 1, unit: "bag" }]);
    await cookMeal(dinner);
    expect(await amounts()).toEqual({ spinach: [1, "bag", null] });
  });

  it("never deducts staples, and records what the user says about running low", async () => {
    await stock(staple("cumin"), staple("olive oil"), staple("salt", "low"));
    const { dinner } = await tuesday([
      ["cumin", 1, "tsp", 2],
      ["extra virgin olive oil", 1, "tbsp", 14],
      ["rice", 75, "g", 75],
    ]);
    const preview = await cookPreview(dinner);
    expect(preview.lines).toEqual([]);
    expect(preview.staples.map((entry) => [entry.name, entry.status]).sort()).toEqual([
      ["cumin", "in"],
      ["olive oil", "in"],
    ]);
    const cumin = await named("cumin");
    await expect(cookMeal(dinner, { takes: [{ itemId: cumin.id, qty: 1 }] })).rejects.toThrow("staple");
    await cookMeal(dinner, { staples: [{ itemId: cumin.id, status: "out" }] });
    expect((await listPantry()).map((entry) => [entry.name, entry.status, entry.grams]).sort()).toEqual([
      ["cumin", "out", 40],
      ["olive oil", "in", 40],
      ["salt", "low", 40],
    ]);
    // Out of cumin now: it goes on the list.
    expect(buying(await getPlanState(WEEK), "cumin")).toHaveLength(1);
  });

  it("keeps later changes when undone", async () => {
    await stock(item("rice", 1000, "g", 1000), staple("cumin"));
    const { dinner } = await tuesday([
      ["rice", 75, "g", 75],
      ["cumin", 1, "tsp", 2],
    ]);
    const cumin = await named("cumin");
    await cookMeal(dinner, { staples: [{ itemId: cumin.id, status: "low" }] });
    await updateItem((await named("rice")).id, { qty: 2000 });
    await updateItem(cumin.id, { status: "out" });
    await undoCook(dinner);
    expect(await amounts()).toMatchObject({ rice: [2300, "g", 2300] });
    expect((await named("cumin")).status).toBe("out");
  });

  it("brings back what was taken from an entry removed since, in any order of undo", async () => {
    await stock(item("rice", 500, "g", 500));
    const { dinner, state } = await tuesday([["rice", 75, "g", 75]]);
    const friday = at(state, 4, "dinner").id;
    await setDish(friday, [["rice", 50, "g", 50]]);
    const before = await listPantry();

    for (const order of [
      [dinner, friday],
      [friday, dinner],
    ]) {
      await cookMeal(dinner); // 300 g
      await cookMeal(friday); // the other 200 g
      expect(await listPantry()).toEqual([]);
      for (const meal of order) await undoCook(meal);
      expect(await listPantry()).toEqual(before);
    }

    await cookMeal(dinner);
    await deleteItem((await named("rice")).id);
    await undoCook(dinner);
    expect(await amounts()).toEqual({ rice: [300, "g", 300] });
  });

  it("refuses leftovers, a second time, and undo of what isn't cooked", async () => {
    await stock(item("rice", 1000, "g", 1000));
    const { dinner, lunch } = await tuesday([["rice", 75, "g", 75]]);
    await expect(cookPreview(lunch)).rejects.toThrow("Leftovers");
    await expect(cookMeal(lunch)).rejects.toThrow("Leftovers");
    await expect(undoCook(dinner)).rejects.toThrow("isn't marked cooked");
    const results = await Promise.allSettled([cookMeal(dinner), cookMeal(dinner)]);
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
    expect(await amounts()).toEqual({ rice: [700, "g", 700] });
    await expect(swapMeal(dinner)).rejects.toThrow("already done");
    await expect(updateMeal(dinner, { guests: 2 })).rejects.toThrow("already done");
    await expect(updateMeal(dinner, { status: "skipped" })).rejects.toThrow("Undo it first");
    await expect(cookMeal(999_999)).rejects.toMatchObject({ status: 404 });
  });

  it("changes nothing when the pantry no longer matches the confirmed list", async () => {
    await stock(item("rice", 1000, "g", 1000), item("carrots", 6, "item", 360));
    const { dinner } = await tuesday([["rice", 75, "g", 75]]);
    const rice = await named("rice");
    const before = await listPantry();
    await expect(
      cookMeal(dinner, { takes: [{ itemId: rice.id, qty: 100 }, { itemId: 999_999, qty: 1 }] }),
    ).rejects.toMatchObject({ status: 404 });
    expect(await listPantry()).toEqual(before);
    expect(at(await getPlanState(WEEK), 1, "dinner").status).toBe("planned");
  });

  it("is not offered for a meal that isn't safe to show", async () => {
    const [ana] = await household("Ana");
    const state = await blankWeek();
    await setDish(at(state, 1, "dinner").id, [["peanut butter", 1, "tbsp", 16]]);
    await addRules(ana, "peanut", "allergy");
    await expect(cookPreview(at(state, 1, "dinner").id)).rejects.toThrow("Pick a meal");
    await expect(cookMeal(at(state, 1, "dinner").id)).rejects.toThrow("Pick a meal");
  });

  it("takes the cooked meal off the shopping list and survives a re-plan", async () => {
    const { dinner } = await tuesday([["rice", 75, "g", 75]]);
    expect(buying(await getPlanState(WEEK), "rice")).toMatchObject([{ qty: 300 }]);
    expect(buying(await cookMeal(dinner), "rice")).toEqual([]);
    const replanned = await replanWeek(WEEK);
    expect(at(replanned, 1, "dinner")).toMatchObject({ status: "cooked", title: "Test dish", servings: 4 });
  });

  it("won't take leftovers a cooked dinner didn't make", async () => {
    const { dinner, lunch } = await tuesday([["rice", 75, "g", 75]]);
    await updateMeal(lunch, { kind: "idea" });
    await cookMeal(dinner);
    await expect(updateMeal(lunch, { kind: "leftover" })).rejects.toThrow("didn't make enough");
    await undoCook(dinner);
    await updateMeal(lunch, { kind: "leftover" });
    await cookMeal(dinner);
    // Made with the lunch in mind, so switching off and back is fine.
    await updateMeal(lunch, { kind: "idea" });
    await updateMeal(lunch, { kind: "leftover" });
  });
});

describe("skipping", () => {
  it("deducts nothing, drops the meal from the list, and can be taken back", async () => {
    await stock(item("rice", 100, "g", 100));
    const { dinner } = await tuesday([["rice", 75, "g", 75]]);
    const before = await listPantry();
    const state = await updateMeal(dinner, { status: "skipped" });
    expect(await listPantry()).toEqual(before);
    expect(at(state, 1, "dinner").status).toBe("skipped");
    expect(at(state, 2, "lunch")).toMatchObject({ state: "needs_pick", problem: expect.stringContaining("skipped") });
    expect(buying(state, "rice")).toEqual([]);
    await expect(cookMeal(dinner)).rejects.toThrow("marked skipped");

    const back = await updateMeal(dinner, { status: "planned" });
    expect(at(back, 2, "lunch")).toMatchObject({ kind: "leftover", state: "ready" });
    expect(buying(back, "rice")).toMatchObject([{ qty: 200 }]);
    noCalls();
  });

  it("a skipped lunch is not cooked for", async () => {
    const { lunch } = await tuesday([["rice", 75, "g", 75]]);
    expect(at(await updateMeal(lunch, { status: "skipped" }), 1, "dinner").servings).toBe(2);
    expect(at(await updateMeal(lunch, { status: "planned" }), 1, "dinner").servings).toBe(4);
  });

  it("Sunday gives next Monday's lunch its own idea, and links up again when taken back", async () => {
    await household("Ana");
    const first = await generatePlan(WEEK);
    const second = await generatePlan(NEXT);
    const sunday = at(first, 6, "dinner").id;
    expect(at(second, 0, "lunch").kind).toBe("leftover");

    await updateMeal(sunday, { status: "skipped" });
    const own = at(await getPlanState(NEXT), 0, "lunch");
    expect(own).toMatchObject({ kind: "idea", state: "ready" });

    await updateMeal(sunday, { status: "planned" });
    expect(at(await getPlanState(NEXT), 0, "lunch")).toMatchObject({ kind: "leftover", leftoverFrom: at(first, 6, "dinner").date });
  });

  it("Sunday skipped before next week is planned also links up when taken back", async () => {
    await household("Ana");
    const sunday = at(await generatePlan(WEEK), 6, "dinner").id;
    await updateMeal(sunday, { status: "skipped" });
    expect(at(await generatePlan(NEXT), 0, "lunch").kind).toBe("idea");
    await updateMeal(sunday, { status: "planned" });
    expect(at(await getPlanState(NEXT), 0, "lunch").kind).toBe("leftover");
  });

  it("Sunday stays skipped even if no new lunch can be found", async () => {
    await household("Ana");
    const first = await generatePlan(WEEK);
    await generatePlan(NEXT);
    mockAi.setResponse("plan-meals", { nonsense: true });
    const state = await updateMeal(at(first, 6, "dinner").id, { status: "skipped" });
    expect(at(state, 6, "dinner").status).toBe("skipped");
    expect(at(await getPlanState(NEXT), 0, "lunch")).toMatchObject({ kind: "idea", state: "needs_pick" });
  });
});

describe("ticking off the shopping list", () => {
  const chicken: Line = ["chicken thighs", 0.5, "lb", 226.8];

  it('adds "2 lb chicken thighs" to the pantry with grams and a use-by date', async () => {
    await tuesday([chicken]);
    const [line] = buying(await getPlanState(WEEK), "chicken thighs");
    expect(line).toMatchObject({ qty: 2, unit: "lb", checked: false });

    const state = await setChecked(line.id, true, TODAY);
    expect(await listPantry()).toMatchObject([
      {
        name: "chicken thighs",
        category: "meat_seafood",
        kind: "tracked",
        qty: 2,
        unit: "lb",
        grams: 907.2,
        useBy: "2026-12-16",
        source: "shopping",
      },
    ]);
    expect(buying(state, "chicken thighs")).toMatchObject([{ id: line.id, checked: true, qty: 2 }]);
    noCalls();
    // Ticking twice adds once.
    await setChecked(line.id, true, TODAY);
    expect(await listPantry()).toHaveLength(1);

    const unticked = await setChecked(line.id, false, TODAY);
    expect(await listPantry()).toEqual([]);
    expect(buying(unticked, "chicken thighs")).toMatchObject([{ id: line.id, checked: false, qty: 2 }]);
  });

  it("gives counted food and volumes a weight from the recipes", async () => {
    await tuesday([
      ["carrots", 0.75, "item", 45],
      ["rice", 0.25, "cup", 45],
    ]);
    const state = await getPlanState(WEEK);
    for (const line of state.shopping) await setChecked(line.id, true, TODAY);
    // Rice is solid, so it is bought by weight, not by the cup.
    expect(await amounts()).toEqual({ carrots: [3, "item", 180], rice: [180, "g", 180] });
    expect((await named("carrots")).useBy).toBe("2027-01-04");
    expect((await getPlanState(WEEK)).shopping.every((line) => line.checked)).toBe(true);
  });

  it("restocks a staple that is low, and puts it back on unticking", async () => {
    await stock(staple("cumin", "low"));
    await tuesday([["cumin", 1, "tsp", 2]]);
    const before = await listPantry();
    const [line] = buying(await getPlanState(WEEK), "cumin");
    await setChecked(line.id, true, TODAY);
    expect(await listPantry()).toMatchObject([{ id: before[0].id, kind: "staple", status: "in", useBy: "2028-12-13" }]);
    await setChecked(line.id, false, TODAY);
    expect(await listPantry()).toEqual(before);
  });

  it("adds a new spice as a staple", async () => {
    await tuesday([["cumin", 1, "tsp", 2]]);
    const [line] = buying(await getPlanState(WEEK), "cumin");
    await setChecked(line.id, true, TODAY);
    // 8 g, asked for by weight and so rounded up to the next 5 g.
    expect(await listPantry()).toMatchObject([{ name: "cumin", kind: "staple", qty: null, status: "in", grams: 10 }]);
  });

  it("lists more of a food on its own line after one was ticked, and merges on unticking", async () => {
    const { dinner } = await tuesday([chicken]);
    const [line] = buying(await getPlanState(WEEK), "chicken thighs");
    await setChecked(line.id, true, TODAY);
    const more = await updateMeal(dinner, { guests: 4 });
    expect(buying(more, "chicken thighs").map((entry) => [entry.checked, entry.qty])).toEqual([
      [true, 2],
      [false, 2],
    ]);
    const merged = await setChecked(line.id, false, TODAY);
    expect(buying(merged, "chicken thighs")).toMatchObject([{ checked: false, qty: 4 }]);
    expect(await listPantry()).toEqual([]);
  });

  it("won't untick what has since been cooked, until that is undone", async () => {
    const { dinner } = await tuesday([chicken]);
    const [line] = buying(await getPlanState(WEEK), "chicken thighs");
    await setChecked(line.id, true, TODAY);
    await cookMeal(dinner, { takes: [{ itemId: (await named("chicken thighs")).id, qty: 1 }] });
    await expect(setChecked(line.id, false, TODAY)).rejects.toThrow("used or edited");
    expect(await amounts()).toEqual({ "chicken thighs": [1, "lb", 453.6] });
    await undoCook(dinner);
    await setChecked(line.id, false, TODAY);
    expect(await listPantry()).toEqual([]);
  });

  it("answers 404 for a line that is gone", async () => {
    await expect(setChecked(999_999, true, TODAY)).rejects.toMatchObject({ status: 404 });
  });
});

describe("the parts", () => {
  const amount = (qty: number | null, unit: Unit | null, grams: number | null) => ({ qty, unit, grams });

  it("converts between units only when it can tell", () => {
    expect(amountIn(amount(16, "tbsp", null), amount(2, "cup", null))).toBeCloseTo(1, 4);
    expect(amountIn(amount(1, "kg", null), amount(2, "lb", 907.2))).toBeCloseTo(2.2046, 4);
    expect(amountIn(amount(1, "cup", 150), amount(500, "g", 500))).toBe(150);
    expect(amountIn(amount(1, "cup", null), amount(500, "g", 500))).toBeNull();
    expect(amountIn(amount(100, "g", 100), amount(1, "jar", null))).toBeNull();
    expect(amountIn(amount(null, null, 90), amount(3, "item", 180))).toBe(1.5);
  });

  it("calls a crumb nothing", () => {
    expect(remainderOf(amount(2, "lb", 907.2), 1.9999)).toBeNull();
    expect(remainderOf(amount(3, "item", 180), 2.9999)).toBeNull();
    expect(remainderOf(amount(1, "kg", 1000), 0.999)).toEqual({ qty: 0.001, grams: 1 });
    expect(remainderOf(amount(100, "g", 100), 99.7)).toBeNull();
    // Very light things are not crumbs.
    expect(remainderOf(amount(5, "item", 0.5), 1)).toEqual({ qty: 4, grams: 0.4 });
  });

  it("doesn't take the same stock twice for two lines of one food", () => {
    const pantry = [{ ...item("lemon", 3, "item", 300), id: 1, source: "manual" as const, addedAt: TODAY }];
    const need = { name: "lemon", qty: 2, unit: "item" as const, grams: 200 };
    expect(suggestDeductions([need, need], pantry)).toMatchObject({ takes: new Map([[1, 3]]), short: ["lemon"] });
  });

  it("gives longer-lasting food a later date", () => {
    expect(shelfLifeDays("chicken thighs", "meat_seafood")).toBe(2);
    expect(shelfLifeDays("baby spinach", "produce")).toBe(4);
    expect(shelfLifeDays("potatoes", "produce")).toBe(30);
    expect(shelfLifeDays("eggs", "dairy_eggs")).toBe(28);
    expect(shelfLifeDays("something", "canned_jarred")).toBe(540);
  });

  it("checks request bodies", () => {
    for (const bad of [
      { takes: [{ itemId: 1, qty: -1 }] },
      { takes: [{ itemId: 1, qty: Infinity }] },
      { takes: [{ itemId: 1, qty: 1 }, { itemId: 1, qty: 1 }] },
      { staples: [{ itemId: 1, status: "gone" }] },
      { servings: 3 },
    ]) {
      expect(cookBody.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(mealPatchBody.safeParse({ status: "cooked" }).success).toBe(false);
    expect(mealPatchBody.safeParse({ status: "skipped" }).success).toBe(true);
  });
});
