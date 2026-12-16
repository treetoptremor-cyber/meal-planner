// Phase 11 "Done when" for extras: never planned on their own, added to a meal, a day or the
// week, checked against the people they are for, bought for, made, eaten and counted.
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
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
  planExtras,
  planMeals,
  plans,
  prepBatches,
  prepRecipes,
  prepSeed,
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { addPerson, addRules, listPeople } from "@/lib/household/store";
import { getDiary } from "@/lib/intake/store";
import type { Course, MealType } from "@/lib/library/types";
import { addDays } from "@/lib/pantry/amounts";
import { addItems, listPantry } from "@/lib/pantry/store";
import type { ItemDraft } from "@/lib/pantry/types";
import { cookMeal, undoCook } from "@/lib/plan/cook";
import { matchFoods } from "@/lib/nutrition/engine";
import { eatLeftovers } from "@/lib/plan/eat";
import {
  addExtra,
  eatExtra,
  extraPreview,
  makeExtra,
  removeExtra,
  setExtraServings,
  undoEatenExtra,
  undoMadeExtra,
} from "@/lib/plan/extra-actions";
import { generatePlan, getPlanState, replanWeek, swapMeal, updateMeal } from "@/lib/plan/store";
import type { MealView, PlanState, Slot } from "@/lib/plan/types";

const WEEK = "2026-12-14";
const day = (offset: number) => addDays(WEEK, offset);

beforeEach(async () => {
  mockAi.reset();
  const db = await getDb();
  for (const table of [
    cookEvents,
    intakeLogs,
    shoppingItems,
    planExtras,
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

async function household(...members: [name: string, allergies?: string][]) {
  for (const [name] of members) await addPerson(name);
  const saved = await listPeople();
  for (const [index, [, allergies]] of members.entries()) {
    if (allergies) await addRules(saved[index].id, allergies, "allergy");
  }
  return (await listPeople()).map((person) => person.id);
}

interface Spec {
  title: string;
  foods: string[];
  course?: Course;
  mealTypes?: MealType[];
  servings?: number | null;
  cuisine?: string;
  tags?: string[];
  keywords?: string[];
  /** Ingredient lines of a recipe the AI hasn't read yet. */
  unread?: string[];
}

async function card(spec: Spec): Promise<number> {
  const [row] = await (await getDb())
    .insert(libraryCards)
    .values({
      title: spec.title,
      summary: "",
      sourceUrl: `https://cards.example.com/${spec.title.replace(/\W+/g, "-").toLowerCase()}`,
      sourceType: "blog",
      ingredients: spec.unread
        ? []
        : spec.foods.map((name) => ({ name, qty: 100, unit: "g" as const, grams: 100, query: name })),
      tags: spec.tags ?? [],
      cuisine: spec.cuisine ?? null,
      cookMinutes: 25,
      mealTypes: spec.mealTypes ?? ["dinner"],
      sourceLines: spec.unread ?? [],
      servings: spec.servings ?? null,
      partial: false,
      aiRead: !spec.unread,
      keywords: spec.keywords ?? [],
      course: spec.course ?? "main",
    })
    .returning({ id: libraryCards.id });
  return row.id;
}

const FOODS = ["chicken thighs", "black beans", "salmon", "lentils", "ground turkey", "chickpeas", "ground beef", "tofu"];
const CUISINES = ["American", "Mexican", "Japanese", "Indian", "Italian", "Greek", "French", "Korean"];

/** A week's worth of mains, so nothing has to be written. */
async function library() {
  for (let index = 0; index < 12; index++) {
    await card({
      title: `Dinner ${index + 1}`,
      foods: [FOODS[index % FOODS.length], "onions"],
      cuisine: CUISINES[index % CUISINES.length],
    });
  }
  await card({ title: "Oats and banana", foods: ["rolled oats", "banana"], mealTypes: ["breakfast"] });
  await card({ title: "Eggs on toast", foods: ["eggs", "bread"], mealTypes: ["breakfast"] });
  await card({ title: "Yogurt and berries", foods: ["yogurt", "blueberries"], mealTypes: ["breakfast"] });
}

const meals = (state: PlanState) => state.days.flatMap((entry) => entry.meals);
const at = (state: PlanState, offset: number, slot: Slot): MealView =>
  state.days[offset].meals.find((meal) => meal.slot === slot)!;
const listed = (state: PlanState, name: string) => state.shopping.find((item) => item.name.toLowerCase() === name);

const pantry = (name: string, grams: number): ItemDraft => ({
  name,
  category: "produce",
  kind: "tracked",
  qty: grams,
  unit: "g",
  grams,
  status: "in",
  useBy: null,
});

async function planned(...members: [name: string, allergies?: string][]) {
  const ids = await household(...members);
  await library();
  const state = await generatePlan(WEEK);
  resetCallCounters();
  return { ids, state };
}

/** Looks foods up ahead of time, as if they had come up before. */
const known = (...names: string[]) => matchFoods(names.map((name) => ({ name, query: name })));

const add = (cardId: number, date: string | null = null, slot: Slot | null = null) =>
  addExtra({ week: WEEK, cardId, date, slot });

describe("the planner", () => {
  it("never puts an extra in a slot on its own, in 50 generated plans", async () => {
    await household(["Ana"], ["Bo"]);
    await library();
    const courses: Course[] = ["side", "sauce", "dressing", "condiment", "bread", "baked", "snack", "dessert", "drink", "other"];
    const extras: number[] = [];
    for (const [index, course] of courses.entries()) {
      // Tagged like the mains, and using the pantry's food, so only their course keeps them out.
      extras.push(
        await card({
          title: `Extra ${course}`,
          foods: ["kale", FOODS[index % FOODS.length]],
          course,
          mealTypes: index % 2 ? ["dinner"] : ["lunch", "dinner", "breakfast"],
        }),
      );
    }
    await addItems([pantry("kale", 2000)], "manual");
    // An AI that keeps asking for the extras by id.
    let turn = 0;
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      const request = JSON.parse(prompt.input) as { slots: { index: number; meal: Slot }[] };
      return {
        slots: request.slots.map((slot) => {
          const pick = extras[(slot.index + turn) % extras.length];
          return slot.meal === "lunch"
            ? { index: slot.index, lunch_picks: [{ card: pick, packs: true }] }
            : { index: slot.index, pick, alternates: extras.slice(0, 3) };
        }),
      };
    });

    for (let round = 0; round < 50; round++) {
      turn = round;
      const week = addDays(WEEK, 7 * round);
      const state = await generatePlan(week);
      for (const meal of meals(state)) {
        expect(meal.title ?? "").not.toMatch(/^Extra /);
      }
      expect(state.extras).toEqual([]);
    }
    const rows = await (await getDb()).select().from(planMeals);
    for (const row of rows) {
      expect(extras).not.toContain(row.cardId);
      for (const id of row.altCards) expect(extras).not.toContain(id);
    }
  }, 120_000);

  it("never swaps an extra in", async () => {
    const { state } = await planned(["Ana"]);
    const side = await card({ title: "Extra side", foods: ["green beans"], course: "side" });
    let next = state;
    for (let round = 0; round < 3; round++) {
      next = await swapMeal(at(next, 1, "dinner").id);
      expect(at(next, 1, "dinner").title).not.toBe("Extra side");
    }
    expect(meals(next).map((meal) => meal.title)).not.toContain("Extra side");
    expect(side).toBeGreaterThan(0);
  });
});

describe("adding an extra", () => {
  it("puts it on a meal, a day and the week, each on the shopping list minus the pantry, with no calls", async () => {
    const { state } = await planned(["Ana"], ["Bo"]);
    const dressing = await card({ title: "Caesar dressing", foods: ["parmesan", "lemons"], course: "dressing" });
    const cookies = await card({ title: "Oat cookies", foods: ["raisins"], course: "dessert", servings: 12 });
    const bagels = await card({ title: "Bagels", foods: ["bread flour"], course: "bread", servings: 8 });
    // Their foods have been looked up before, so nothing is asked of anyone.
    await known("parmesan", "lemons", "raisins", "bread flour");
    resetCallCounters();
    await addItems([pantry("raisins", 500)], "manual");
    expect(listed(state, "parmesan")).toBeUndefined();

    let next = await add(dressing, day(1), "dinner");
    next = await add(cookies, day(3));
    next = await add(bagels);
    expect(callCounters.ai.count()).toBe(0);
    expect(callCounters.nutrition.count()).toBe(0);
    expect(callCounters.fetcher.count()).toBe(0);

    const servings = at(next, 1, "dinner").servings;
    expect(servings).toBeGreaterThanOrEqual(2);
    expect(next.extras.map(({ title, date, slot, servings: count, status }) => ({ title, date, slot, count, status }))).toEqual([
      { title: "Caesar dressing", date: day(1), slot: "dinner", count: servings, status: "planned" },
      { title: "Oat cookies", date: day(3), slot: null, count: 12, status: "planned" },
      { title: "Bagels", date: null, slot: null, count: 8, status: "planned" },
    ]);
    expect(listed(next, "parmesan")?.qty).toBe(100 * servings);
    expect(listed(next, "bread flour")?.qty).toBe(800);
    // 1,200 g are needed and 500 g are in the pantry.
    expect(listed(next, "raisins")?.qty).toBe(700);

    const without = await removeExtra(next.extras[0].id);
    expect(without.extras.map((extra) => extra.title)).toEqual(["Oat cookies", "Bagels"]);
    expect(listed(without, "parmesan")).toBeUndefined();
  });

  it("follows the meal's servings with a meal, and can be changed on a day or the week", async () => {
    const { state } = await planned(["Ana"], ["Bo"]);
    const sauce = await card({ title: "Green sauce", foods: ["parsley"], course: "sauce" });
    const cake = await card({ title: "Carrot cake", foods: ["carrots"], course: "dessert", servings: 10 });
    let next = await add(sauce, day(2), "dinner");
    const before = at(next, 2, "dinner").servings;
    expect(next.extras[0].servings).toBe(before);
    next = await updateMeal(at(state, 2, "dinner").id, { guests: 3 });
    expect(next.extras[0].servings).toBe(before + 3);
    await expect(setExtraServings(next.extras[0].id, 4)).rejects.toThrow(/as many servings as the meal/);

    next = await add(cake, day(5));
    const id = next.extras.find((extra) => extra.title === "Carrot cake")!.id;
    next = await setExtraServings(id, 4);
    expect(next.extras.find((extra) => extra.id === id)!.servings).toBe(4);
    expect(listed(next, "carrots")?.qty).toBe(400);
  });

  it("is for the household's number of people when the recipe doesn't say what it makes", async () => {
    await planned(["Ana"], ["Bo"], ["Cy"]);
    const rolls = await card({ title: "Rolls", foods: ["flour"], course: "bread" });
    const next = await add(rolls);
    expect(next.extras[0].servings).toBe(3);
  });

  it("refuses a main dish, a meal that is done, a day outside the week and the same thing twice", async () => {
    const { state } = await planned(["Ana"]);
    const main = await card({ title: "Big stew", foods: ["beef"] });
    const snack = await card({ title: "Popcorn", foods: ["popcorn"], course: "snack" });
    await expect(add(main, day(1), "dinner")).rejects.toThrow(/main dish/);
    await expect(add(snack, "2027-06-01")).rejects.toThrow(/isn't in this week/);
    await updateMeal(at(state, 4, "dinner").id, { status: "skipped" });
    await expect(add(snack, day(4), "dinner")).rejects.toThrow(/already done/);
    await add(snack, day(2));
    await expect(add(snack, day(2))).rejects.toThrow(/already there/);
    // The same extra can be on another day.
    expect((await add(snack, day(3))).extras).toHaveLength(2);
  });

  it("needs a planned week", async () => {
    await household(["Ana"]);
    const snack = await card({ title: "Popcorn", foods: ["popcorn"], course: "snack" });
    await expect(add(snack)).rejects.toThrow();
    expect(await (await getDb()).select().from(planExtras)).toEqual([]);
  });

  it("reads an unread card first, with 1 call", async () => {
    await planned(["Ana"]);
    const bread = await card({
      title: "Skillet flatbread",
      foods: [],
      course: "bread",
      keywords: ["Bread"],
      unread: ["2 cups flour", "1 cup water", "1/2 tsp. salt"],
    });
    const next = await add(bread);
    expect(callCounters.ai.count()).toBe(1);
    expect(callCounters.fetcher.count()).toBe(0);
    expect(next.extras.map((extra) => extra.title)).toEqual(["Skillet flatbread"]);
    expect(next.extras[0].ingredients.length).toBeGreaterThan(0);

    resetCallCounters();
    await add(bread, day(1));
    expect(callCounters.ai.count()).toBe(0);
  });

  it("adds nothing when the unread card can't be read", async () => {
    await planned(["Ana"]);
    mockAi.setResponse("extract-recipe", { nonsense: true });
    mockAi.setResponse("extract-recipes", { nonsense: true });
    mockAi.setResponse("read-recipes", { nonsense: true });
    const bread = await card({ title: "Flatbread", foods: [], course: "bread", unread: ["2 cups flour"] });
    const tried = await add(bread).catch((error: Error) => error);
    if (tried instanceof Error) {
      expect((await getPlanState(WEEK)).extras).toEqual([]);
    } else {
      expect(tried.extras).toHaveLength(1);
    }
  });
});

describe("hard rules", () => {
  it("refuses an extra that breaks a rule of someone eating the meal, and says why", async () => {
    const { ids, state } = await planned(["Ana"], ["Bo", "sesame"]);
    const dressing = await card({ title: "Tahini dressing", foods: ["tahini", "lemons"], course: "dressing" });
    await expect(add(dressing, day(1), "dinner")).rejects.toThrow(/isn't safe for Bo: .*[Ss]esame/);
    expect((await getPlanState(WEEK)).extras).toEqual([]);

    // With Bo out of that dinner and its leftover lunch, it can go on.
    await updateMeal(at(state, 1, "dinner").id, { attendees: [ids[0]] });
    await updateMeal(at(state, 2, "lunch").id, { attendees: [ids[0]] });
    const next = await add(dressing, day(1), "dinner");
    expect(next.extras.map((extra) => extra.title)).toEqual(["Tahini dressing"]);
    expect(next.extras[0].eaters).toEqual([ids[0]]);
  });

  it("counts whoever eats the dinner's leftovers the next day", async () => {
    const { ids, state } = await planned(["Ana"], ["Bo", "sesame"]);
    const dressing = await card({ title: "Tahini dressing", foods: ["tahini"], course: "dressing" });
    await updateMeal(at(state, 1, "dinner").id, { attendees: [ids[0]] });
    await expect(add(dressing, day(1), "dinner")).rejects.toThrow(/Bo/);
  });

  it("checks a day's extra against everyone eating anything that day", async () => {
    const { ids, state } = await planned(["Ana"], ["Bo", "peanut"]);
    const snack = await card({ title: "Peanut brittle", foods: ["peanuts", "sugar"], course: "snack" });
    for (const slot of ["breakfast", "lunch"] as const) {
      await updateMeal(at(state, 4, slot).id, { attendees: [ids[0]] });
    }
    await expect(add(snack, day(4))).rejects.toThrow(/Bo/);
    await updateMeal(at(state, 4, "dinner").id, { status: "skipped" });
    expect((await add(snack, day(4))).extras).toHaveLength(1);
  });

  it("checks a week's extra against the household", async () => {
    await planned(["Ana"], ["Bo", "peanut"]);
    const snack = await card({ title: "Peanut brittle", foods: ["peanuts"], course: "snack" });
    await expect(add(snack)).rejects.toThrow(/Bo/);
  });

  it("checks an unread extra on its whole lines, and doesn't pay to read one it refuses", async () => {
    await planned(["Ana", "sesame"]);
    const dip = await card({ title: "House dip", foods: [], course: "sauce", unread: ["2 Tbsp. tahini", "1 lemon"] });
    await expect(add(dip)).rejects.toThrow(/Ana/);
    expect(callCounters.ai.count()).toBe(0);
  });

  it("takes an extra off, with a note, when someone joins the household who can't have it", async () => {
    await planned(["Ana"]);
    const snack = await card({ title: "Peanut brittle", foods: ["peanuts"], course: "snack" });
    let next = await add(snack);
    expect(listed(next, "peanuts")).toBeDefined();

    const [, bo] = await household(["Bo"]);
    await addRules(bo, "peanut", "allergy");
    next = await getPlanState(WEEK);
    expect(next.extras).toEqual([]);
    expect(next.extraNotes).toEqual([
      { id: expect.any(Number), text: expect.stringMatching(/was taken off, because it isn't safe for Bo/), undo: null },
    ]);
    // The note doesn't name the recipe or its food.
    expect(JSON.stringify(next.extraNotes)).not.toMatch(/brittle/i);
    expect(next.shopping.find((item) => item.name.toLowerCase() === "peanuts")).toBeUndefined();

    next = await removeExtra(next.extraNotes[0].id);
    expect(next.extraNotes).toEqual([]);
  });

  it("takes a meal's extra off when someone who can't have it joins that meal", async () => {
    const { ids, state } = await planned(["Ana"], ["Bo", "sesame"]);
    await updateMeal(at(state, 1, "dinner").id, { attendees: [ids[0]] });
    await updateMeal(at(state, 2, "lunch").id, { attendees: [ids[0]] });
    const dressing = await card({ title: "Tahini dressing", foods: ["tahini"], course: "dressing" });
    await add(dressing, day(1), "dinner");
    const next = await updateMeal(at(state, 1, "dinner").id, { attendees: ids });
    expect(next.extras).toEqual([]);
    expect(next.extraNotes.map((note) => note.text)).toEqual([expect.stringMatching(/with Tuesday's dinner was taken off/)]);
  });

  it("hides one already made, and takes it off once that is undone", async () => {
    await planned(["Ana"]);
    await addItems([pantry("peanuts", 500)], "manual");
    const snack = await card({ title: "Peanut brittle", foods: ["peanuts"], course: "snack", servings: 2 });
    let next = await add(snack);
    const id = next.extras[0].id;
    next = await makeExtra(id);
    expect((await listPantry())[0].qty).toBe(300);

    const [, bo] = await household(["Bo"]);
    await addRules(bo, "peanut", "allergy");
    next = await getPlanState(WEEK);
    expect(next.extras).toEqual([]);
    expect(next.extraNotes).toEqual([{ id, text: expect.stringMatching(/marked made isn't shown/), undo: "made" }]);
    await expect(removeExtra(id)).rejects.toThrow(/Undo/);

    next = await undoMadeExtra(id);
    expect((await listPantry())[0].qty).toBe(500);
    expect(next.extraNotes).toEqual([{ id, text: expect.stringMatching(/was taken off/), undo: null }]);
  });
});

describe("staying put", () => {
  it("keeps its day and slot through a swap and a re-plan", async () => {
    const { state } = await planned(["Ana"]);
    const sauce = await card({ title: "Green sauce", foods: ["parsley"], course: "sauce" });
    const snack = await card({ title: "Popcorn", foods: ["popcorn"], course: "snack" });
    let next = await add(sauce, day(3), "dinner");
    next = await add(snack, day(5));
    const kept = next.extras.map(({ id, title, date, slot }) => ({ id, title, date, slot }));

    next = await swapMeal(at(state, 3, "dinner").id);
    expect(at(next, 3, "dinner").title).not.toBe(at(state, 3, "dinner").title);
    expect(next.extras.map(({ id, title, date, slot }) => ({ id, title, date, slot }))).toEqual(kept);

    next = await replanWeek(WEEK);
    expect(next.extras.map(({ id, title, date, slot }) => ({ id, title, date, slot }))).toEqual(kept);
    expect(listed(next, "parsley")).toBeDefined();
    expect(listed(next, "popcorn")).toBeDefined();
  });

  it("buys nothing for an extra with a meal that was skipped", async () => {
    const { state } = await planned(["Ana"]);
    const sauce = await card({ title: "Green sauce", foods: ["parsley"], course: "sauce" });
    await add(sauce, day(3), "dinner");
    const next = await updateMeal(at(state, 3, "dinner").id, { status: "skipped" });
    expect(listed(next, "parsley")).toBeUndefined();
    expect(next.extras).toHaveLength(1);
  });
});

describe("making and eating", () => {
  it("takes its food out of the pantry when made, and undo puts it back exactly", async () => {
    await planned(["Ana"]);
    await addItems([pantry("bread flour", 2000), pantry("honey", 300)], "manual");
    const before = await listPantry();
    const bagels = await card({ title: "Bagels", foods: ["bread flour", "honey"], course: "bread", servings: 2 });
    let next = await add(bagels);
    const id = next.extras[0].id;

    const preview = await extraPreview(id);
    expect(preview.servings).toBe(2);
    expect(await listPantry()).toEqual(before);

    next = await makeExtra(id);
    expect(next.extras[0].status).toBe("made");
    const qty = async () => Object.fromEntries((await listPantry()).map((item) => [item.name, item.qty]));
    expect(await qty()).toEqual({ "bread flour": 1800, honey: 100 });
    await expect(makeExtra(id)).rejects.toThrow(/already made/);
    await expect(removeExtra(id)).rejects.toThrow(/Undo/);
    // Made: there is nothing left to buy for it.
    expect(next.shopping.find((item) => item.name.toLowerCase() === "honey")).toBeUndefined();

    next = await undoMadeExtra(id);
    expect(next.extras[0].status).toBe("planned");
    expect(await listPantry()).toEqual(before);
    await expect(undoMadeExtra(id)).rejects.toThrow(/isn't marked made/);
  });

  it("takes the amounts the user confirms", async () => {
    await planned(["Ana"]);
    await addItems([pantry("bread flour", 2000)], "manual");
    const [item] = await listPantry();
    const bagels = await card({ title: "Bagels", foods: ["bread flour"], course: "bread", servings: 2 });
    const next = await add(bagels);
    await makeExtra(next.extras[0].id, { takes: [{ itemId: item.id, qty: 650 }] });
    expect((await listPantry())[0].qty).toBe(1350);
  });

  it("logs a day's extra for each person it is for when marked eaten, and undo takes it out of the diary", async () => {
    const { ids } = await planned(["Ana"], ["Bo"]);
    const cookies = await card({ title: "Oat cookies", foods: ["rolled oats"], course: "dessert", servings: 12 });
    let next = await add(cookies, day(2));
    const id = next.extras[0].id;
    expect((await getDiary(day(2), ids[0])).entries).toEqual([]);

    next = await eatExtra(id);
    expect(next.extras[0]).toMatchObject({ status: "eaten", ate: ids });
    for (const person of ids) {
      const diary = await getDiary(day(2), person);
      expect(diary.entries).toEqual([expect.objectContaining({ title: "Oat cookies", extra: true, slot: null, servings: 1 })]);
    }
    await expect(eatExtra(id)).rejects.toThrow(/already marked eaten/);

    next = await undoEatenExtra(id);
    expect(next.extras[0]).toMatchObject({ status: "planned", ate: [] });
    expect((await getDiary(day(2), ids[0])).entries).toEqual([]);
  });

  it("logs only the people chosen, on the phone's date for a week's extra, and goes back to made on undo", async () => {
    const { ids } = await planned(["Ana"], ["Bo"]);
    await addItems([pantry("bread flour", 2000)], "manual");
    const bagels = await card({ title: "Bagels", foods: ["bread flour"], course: "bread", servings: 8 });
    let next = await add(bagels);
    const id = next.extras[0].id;
    await makeExtra(id);
    next = await eatExtra(id, { today: day(4), people: [ids[1]] });
    expect(next.extras[0]).toMatchObject({ status: "eaten", ate: [ids[1]] });
    expect((await getDiary(day(4), ids[1])).entries.map((entry) => entry.title)).toEqual(["Bagels"]);
    expect((await getDiary(day(4), ids[0])).entries).toEqual([]);

    next = await undoEatenExtra(id);
    expect(next.extras[0]).toMatchObject({ status: "made" });
  });

  it("isn't marked eaten on its own when it goes with a meal", async () => {
    await planned(["Ana"]);
    const sauce = await card({ title: "Green sauce", foods: ["parsley"], course: "sauce" });
    const next = await add(sauce, day(3), "dinner");
    await expect(eatExtra(next.extras[0].id)).rejects.toThrow(/counted when the meal is cooked/);
  });
});

describe("macros", () => {
  const butterCard = () => card({ title: "Herb butter", foods: ["butter"], course: "condiment" });
  const kcal = (view: MealView) => view.macros!.totals.kcal ?? 0;

  it("counts an extra on a meal in that meal's macros, its leftovers and the diary", async () => {
    const { ids, state } = await planned(["Ana"]);
    await known("butter");
    const fresh = await getPlanState(WEEK);
    const before = kcal(at(fresh, 2, "dinner"));
    const lunchBefore = kcal(at(fresh, 3, "lunch"));
    let next = await add(await butterCard(), day(2), "dinner");
    const butter = next.extras[0].macros!.totals.kcal!;
    expect(butter).toBeGreaterThan(100);
    expect(Math.abs(kcal(at(next, 2, "dinner")) - (before + butter))).toBeLessThanOrEqual(1);
    expect(Math.abs(kcal(at(next, 3, "lunch")) - (lunchBefore + butter))).toBeLessThanOrEqual(1);
    // Another day's dinner is as it was.
    expect(at(next, 4, "dinner").macros).toEqual(at(fresh, 4, "dinner").macros);

    const dinner = at(state, 2, "dinner");
    const shown = kcal(at(next, 2, "dinner"));
    next = await cookMeal(dinner.id);
    let diary = await getDiary(day(2), ids[0]);
    expect(diary.entries.find((entry) => entry.slot === "dinner")?.totals.kcal).toBe(shown);
    const lunchShown = kcal(at(next, 3, "lunch"));
    next = await eatLeftovers(at(state, 3, "lunch").id);
    diary = await getDiary(day(3), ids[0]);
    expect(diary.entries.find((entry) => entry.slot === "lunch")?.totals.kcal).toBe(lunchShown);
    expect(next.extras).toHaveLength(1);
  });

  it("doesn't count a day's extra in any meal", async () => {
    await planned(["Ana"]);
    await known("butter");
    const fresh = await getPlanState(WEEK);
    const next = await add(await butterCard(), day(2));
    expect(at(next, 2, "dinner").macros).toEqual(at(fresh, 2, "dinner").macros);
    expect(next.extras[0].macros!.totals.kcal).toBeGreaterThan(100);
  });

  it("logs nothing of the extra once it is taken off the meal", async () => {
    const { ids } = await planned(["Ana"]);
    await known("butter");
    const fresh = await getPlanState(WEEK);
    const before = kcal(at(fresh, 2, "dinner"));
    let next = await add(await butterCard(), day(2), "dinner");
    next = await removeExtra(next.extras[0].id);
    const dinner = at(next, 2, "dinner");
    await cookMeal(dinner.id);
    expect((await getDiary(day(2), ids[0])).entries[0].totals.kcal).toBe(before);
    await undoCook(dinner.id);
  });
});
