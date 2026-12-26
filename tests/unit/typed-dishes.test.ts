// Dishes typed into the plan: one AI call for a whole save, all or nothing, kept in the library,
// and planned against a hard rule only for the people and rules the user agreed to.
import { asc, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { getDb } from "@/lib/db";
import { aiCalls, apiCache, cookEvents, ingredientFoods, intakeLogs, libraryCards, mealSwaps, pantryItems, people, planMeals, plans, settings, shoppingItems } from "@/lib/db/schema";
import { addPerson, addRules, listPeople, updateSettings } from "@/lib/household/store";
import { getDiary } from "@/lib/intake/store";
import { deleteCard } from "@/lib/library/store";
import { blankRow } from "@/lib/plan/board";
import { cookMeal } from "@/lib/plan/cook";
import { dishFromCard, dishKey } from "@/lib/plan/dish";
import { generatePlan, getPlanState, listSwaps, replanWeek, swapMeal, updateMeal } from "@/lib/plan/store";
import { saveTyped } from "@/lib/plan/typed";
import type { Dish, PlanState, TypedResult } from "@/lib/plan/types";
import { typedBody } from "@/lib/plan/validation";

const week = "2032-02-02";
const TUESDAY = "2032-02-03";
const line = (name: string) => ({ name, query: name, qty: 100, grams: 100, unit: "g" as const });
const salad: Dish = {
  title: "Garden salad", ingredients: [line("radish")], extra: [], cuisine: null, cookMinutes: 10,
  partial: false, sourceType: null, sourceUrl: null, summary: "",
};
// Monday dinner feeds Tuesday lunch; Tuesday dinner and breakfast stand alone.
const DINNER = 9001, LUNCH = 9002, TUESDAY_DINNER = 9003, BREAKFAST = 9004, SUNDAY = 9009;

beforeEach(async () => {
  const db = await getDb();
  mockAi.reset();
  for (const table of [intakeLogs, cookEvents, apiCache, aiCalls, ingredientFoods, mealSwaps, shoppingItems, planMeals, plans, libraryCards, pantryItems, people, settings]) await db.delete(table);
  await addPerson("Bea");
  await updateSettings({ leftoversDefault: false });
  const [plan] = await db.insert(plans).values({ weekStart: week }).returning();
  const own = { idea: salad, source: "ai" as const, planId: plan.id };
  await db.insert(planMeals).values([
    { ...blankRow(DINNER, week, "dinner", "idea"), ...own },
    { ...blankRow(LUNCH, TUESDAY, "lunch", "leftover", DINNER), planId: plan.id },
    { ...blankRow(TUESDAY_DINNER, TUESDAY, "dinner", "idea"), ...own },
    { ...blankRow(BREAKFAST, TUESDAY, "breakfast", "idea"), ...own },
  ]);
  resetCallCounters();
});

const mealOf = (plan: PlanState, id: number) => plan.days.flatMap((day) => day.meals).find((meal) => meal.id === id)!;
const cards = async () => (await getDb()).select().from(libraryCards).orderBy(asc(libraryCards.id));
function saved(result: TypedResult): PlanState {
  if (result.status !== "saved") throw new Error(`Asked to confirm: ${JSON.stringify(result.breaks)}`);
  return result.plan;
}
function asked(result: TypedResult) {
  if (result.status !== "confirm") throw new Error("Saved without asking");
  return result.breaks;
}
/** An AI answer that leaves out whatever else was typed. */
const answer = {
  index: 0, is_food: true, title: "Noodle bowl", summary: "Noodles.", method: null, servings: 1,
  ingredients: [{ name: "noodle bowl", qty: 200, unit: "g", grams: 200, query: "noodles" }],
  cuisine: null, cook_minutes: 10, meal_types: ["dinner"], course: "main", keeps_well: true, packs_well: true, tags: [],
};
const calls = () => callCounters.ai.count();

describe("saving", () => {
  it("writes every dish in one call, on the plan and in the library, for one serving", async () => {
    const plan = saved(await saveTyped(week, [
      { meal: DINNER, text: "Lentil soup with carrots" },
      { meal: TUESDAY_DINNER, text: "Mushroom risotto" },
      { meal: BREAKFAST, text: "Banana porridge" },
    ]));
    expect(calls()).toBe(1);
    expect(mealOf(plan, DINNER)).toMatchObject({ title: "Lentil soup with carrots", source: "library", state: "ready", breaks: [] });
    // Its leftovers follow.
    expect(mealOf(plan, LUNCH)).toMatchObject({ title: "Lentil soup with carrots", kind: "leftover" });
    expect(mealOf(plan, DINNER).method).toBeTruthy();
    const kept = await cards();
    expect(kept.map((card) => card.title)).toEqual(["Lentil soup with carrots", "Mushroom risotto", "Banana porridge"]);
    // The mock's 200 g is for two servings.
    expect(kept[0]).toMatchObject({ course: "main", check: null, aiRead: true, partial: false, servings: 2, cookMinutes: 30, sourceLines: ["Lentil soup with carrots"] });
    expect(kept[0].ingredients.map(({ name, grams }) => [name, grams])).toEqual([["lentil soup", 100], ["carrots", 100]]);
    expect(kept[2].mealTypes).toContain("breakfast");
    expect(plan.shopping.map((item) => item.name)).toContain("carrots");
  });

  it("matches a painting to the dish", async () => {
    const plan = saved(await saveTyped(week, [{ meal: DINNER, text: "Baked cod" }, { meal: TUESDAY_DINNER, text: "Lentil soup" }]));
    expect(mealOf(plan, DINNER).painting[0]).toBe(10);
    expect(mealOf(plan, LUNCH).painting[0]).toBe(10);
    expect(mealOf(plan, TUESDAY_DINNER).painting[0]).toBe(8);
  });

  it("uses the library's own card for a name it already has, with no call and no copy", async () => {
    saved(await saveTyped(week, [{ meal: DINNER, text: "Mushroom risotto" }]));
    resetCallCounters();
    const plan = saved(await saveTyped(week, [{ meal: TUESDAY_DINNER, text: "  mushroom   RISOTTO " }]));
    expect(calls()).toBe(0);
    expect(mealOf(plan, TUESDAY_DINNER).title).toBe("Mushroom risotto");
    expect(await cards()).toHaveLength(1);
  });

  it("makes one card for the same dish typed twice, or typed again with its details", async () => {
    const text = "Tacos: beans, corn";
    saved(await saveTyped(week, [{ meal: DINNER, text }, { meal: TUESDAY_DINNER, text }]));
    saved(await saveTyped(week, [{ meal: BREAKFAST, text }]));
    expect(calls()).toBe(1);
    expect(await cards()).toHaveLength(1);
  });

  it("makes one card for one dish worded two ways in a save, keeping both wordings", async () => {
    saved(await saveTyped(week, [{ meal: DINNER, text: "Tacos: beans and corn" }, { meal: BREAKFAST, text: "Tacos: corn and beans" }]));
    const kept = await cards();
    expect(kept.map((card) => card.sourceLines)).toEqual([["Tacos: beans and corn", "Tacos: corn and beans"]]);
    expect(kept[0].mealTypes).toEqual(expect.arrayContaining(["dinner", "breakfast"]));
  });

  it("doesn't use a card still waiting on Check these", async () => {
    saved(await saveTyped(week, [{ meal: DINNER, text: "Mushroom risotto" }]));
    const sorting = { mealTypes: [], course: "main" as const };
    await (await getDb()).update(libraryCards).set({ check: { reason: "disagree", keywords: sorting, ai: { ...sorting, course: "side" } } });
    saved(await saveTyped(week, [{ meal: TUESDAY_DINNER, text: "Mushroom risotto" }]));
    const [first, second] = await cards();
    const [row] = await (await getDb()).select().from(planMeals).where(eq(planMeals.id, TUESDAY_DINNER));
    expect(row.cardId).toBe(second.id);
    expect(first.check).not.toBeNull();
  });

  it("adds no card when the plan can't be saved", async () => {
    const db = await getDb();
    await db.execute(sql`create function refuse_swap() returns trigger as $$ begin raise exception 'refused'; end $$ language plpgsql`);
    await db.execute(sql`create trigger refuse_swap before insert on meal_swaps for each row execute function refuse_swap()`);
    try {
      await expect(saveTyped(week, [{ meal: DINNER, text: "Good stew" }])).rejects.toThrow();
    } finally {
      await db.execute(sql`drop trigger refuse_swap on meal_swaps`);
      await db.execute(sql`drop function refuse_swap()`);
    }
    expect(await cards()).toEqual([]);
    expect(mealOf(await getPlanState(week), DINNER).title).toBe("Garden salad");
  });

  it("offers the dish again in Swap, and keeps it on the plan if its card is deleted", async () => {
    saved(await saveTyped(week, [{ meal: DINNER, text: "Mushroom risotto" }]));
    expect((await listSwaps(TUESDAY_DINNER)).eligible.map((item) => item.title)).toEqual(["Mushroom risotto"]);
    await deleteCard((await cards())[0].id);
    expect(mealOf(await getPlanState(week), DINNER).title).toBe("Mushroom risotto");
  });

  it("gives a leftover lunch its own dish and leaves the dinner alone", async () => {
    const plan = saved(await saveTyped(week, [{ meal: LUNCH, text: "Cheese toastie" }]));
    expect(mealOf(plan, LUNCH)).toMatchObject({ kind: "idea", title: "Cheese toastie" });
    expect(mealOf(plan, DINNER)).toMatchObject({ title: "Garden salad", servings: 1 });
  });

  it("saves nothing when one dish isn't food, a meal is locked or the AI fails", async () => {
    const before = await getPlanState(week);
    const good = { meal: DINNER, text: "Mushroom risotto" };
    await expect(saveTyped(week, [good, { meal: TUESDAY_DINNER, text: "asdf" }])).rejects.toThrow("“asdf”");
    await updateMeal(TUESDAY_DINNER, { locked: true });
    await expect(saveTyped(week, [good, { meal: TUESDAY_DINNER, text: "Pie" }])).rejects.toThrow("Unlock Tuesday dinner");
    await updateMeal(TUESDAY_DINNER, { locked: false });
    mockAi.setResponse("typed-dishes", { dishes: [] });
    await expect(saveTyped(week, [{ meal: DINNER, text: "Something else" }])).rejects.toThrow();
    expect(await getPlanState(week)).toEqual(before);
    expect(await cards()).toEqual([]);
  });

  it("refuses empty, oversized and repeated entries", () => {
    const body = (dishes: object[]) => typedBody.safeParse({ week, dishes }).success;
    expect(body([{ meal: 1, text: "Soup" }])).toBe(true);
    expect(body([])).toBe(false);
    expect(body([{ meal: 1, text: " 12 " }])).toBe(false);
    expect(body([{ meal: 1, text: "a".repeat(401) }])).toBe(false);
    expect(body([{ meal: 1, text: "Soup" }, { meal: 1, text: "Pie" }])).toBe(false);
  });
});

describe("a dinner that doesn't keep", () => {
  const NEXT = "2032-02-09";
  const lunchCard = async () => {
    saved(await saveTyped(week, [{ meal: BREAKFAST, text: "Lentil soup" }]));
    await (await getDb()).update(libraryCards).set({ mealTypes: ["lunch"] });
    resetCallCounters();
  };
  const sundayDinner = async () => {
    const db = await getDb();
    const [plan] = await db.select().from(plans);
    await db.insert(planMeals).values({ ...blankRow(SUNDAY, "2032-02-08", "dinner", "idea"), idea: salad, source: "ai", planId: plan.id });
  };

  it("gives the lunch after it a meal of its own, says so, and makes no second call", async () => {
    await lunchCard();
    const result = await saveTyped(week, [{ meal: DINNER, text: "Sushi" }]);
    const plan = saved(result);
    expect(calls()).toBe(1);
    expect(mealOf(plan, DINNER)).toMatchObject({ title: "Sushi", servings: 1 });
    expect(mealOf(plan, LUNCH)).toMatchObject({ kind: "idea", title: "Lentil soup" });
    expect(result).toMatchObject({ notes: ["Sushi doesn't keep overnight, so Tuesday's lunch is now Lentil soup."] });
  });

  it("leaves the lunch needing a pick when nothing on hand fits", async () => {
    const result = await saveTyped(week, [{ meal: DINNER, text: "Sushi" }]);
    expect(calls()).toBe(1);
    expect(mealOf(saved(result), LUNCH)).toMatchObject({ kind: "idea", state: "needs_pick" });
    expect(result).toMatchObject({ notes: ["Sushi doesn't keep overnight, so Tuesday's lunch needs a pick."] });
  });

  it("leaves alone a lunch typed in the same save, and leftovers of a dish that keeps", async () => {
    const both = await saveTyped(week, [{ meal: DINNER, text: "Sushi" }, { meal: LUNCH, text: "Cheese toastie" }]);
    expect(mealOf(saved(both), LUNCH).title).toBe("Cheese toastie");
    expect(both).toMatchObject({ notes: [] });
    expect(await saveTyped(week, [{ meal: TUESDAY_DINNER, text: "Lentil stew" }])).toMatchObject({ notes: [] });
  });

  it("follows Sunday's dinner into a next week already planned", async () => {
    await updateSettings({ leftoversDefault: true });
    await lunchCard();
    await sundayDinner();
    const planned = await generatePlan(NEXT);
    expect(planned.days[0].meals[1]).toMatchObject({ slot: "lunch", kind: "leftover", title: "Garden salad" });
    const result = await saveTyped(week, [{ meal: SUNDAY, text: "Sushi" }]);
    expect(result).toMatchObject({ notes: ["Sushi doesn't keep overnight, so Monday's lunch is now Lentil soup."] });
    expect((await getPlanState(NEXT)).days[0].meals[1]).toMatchObject({ kind: "idea", title: "Lentil soup" });
  });

  describe("while its lunch is skipped", () => {
    const skip = (id: number) => updateMeal(id, { status: "skipped" });
    const unskip = (id: number) => updateMeal(id, { status: "planned" });

    it("gives that lunch a meal of its own once the skip is taken back, with no AI call", async () => {
      await lunchCard();
      await skip(LUNCH);
      const result = await saveTyped(week, [{ meal: DINNER, text: "Sushi" }]);
      expect(result).toMatchObject({ notes: [] });
      expect(mealOf(saved(result), LUNCH)).toMatchObject({ status: "skipped" });
      resetCallCounters();
      const plan = await unskip(LUNCH);
      expect(calls()).toBe(0);
      expect(mealOf(plan, LUNCH)).toMatchObject({ status: "planned", kind: "idea", title: "Lentil soup" });
      expect(mealOf(plan, DINNER).servings).toBe(1);
    });

    it("leaves it needing a pick when nothing on hand fits", async () => {
      await skip(LUNCH);
      saved(await saveTyped(week, [{ meal: DINNER, text: "Sushi" }]));
      expect(mealOf(await unskip(LUNCH), LUNCH)).toMatchObject({ status: "planned", kind: "idea", state: "needs_pick" });
    });

    it("does the same when the dinner was swapped, not typed", async () => {
      saved(await saveTyped(week, [{ meal: TUESDAY_DINNER, text: "Sushi" }]));
      const [sushi] = await cards();
      await skip(LUNCH);
      expect(mealOf(await swapMeal(DINNER, dishKey(dishFromCard(sushi), sushi.id)), DINNER).title).toBe("Sushi");
      expect(mealOf(await unskip(LUNCH), LUNCH)).toMatchObject({ kind: "idea", state: "needs_pick" });
    });

    it("follows Sunday's dinner into the next week's Monday", async () => {
      await updateSettings({ leftoversDefault: true });
      await lunchCard();
      await sundayDinner();
      const monday = (await generatePlan(NEXT)).days[0].meals[1];
      await skip(monday.id);
      saved(await saveTyped(week, [{ meal: SUNDAY, text: "Sushi" }]));
      expect(mealOf(await unskip(monday.id), monday.id)).toMatchObject({ kind: "idea", title: "Lentil soup" });
    });

    it("goes back to leftovers of a dinner that keeps", async () => {
      await skip(LUNCH);
      saved(await saveTyped(week, [{ meal: DINNER, text: "Lentil stew" }]));
      expect(mealOf(await unskip(LUNCH), LUNCH)).toMatchObject({ kind: "leftover", title: "Lentil stew" });
    });
  });

  it("isn't cooked double for, or carried into, a next week planned later", async () => {
    await updateSettings({ leftoversDefault: true });
    await sundayDinner();
    expect(mealOf(await getPlanState(week), SUNDAY).servings).toBe(2);
    expect(mealOf(saved(await saveTyped(week, [{ meal: SUNDAY, text: "Sushi" }])), SUNDAY).servings).toBe(1);
    expect((await generatePlan(NEXT)).days[0].meals[1]).toMatchObject({ slot: "lunch", kind: "idea" });
  });
});

describe("a dish that breaks a hard rule", () => {
  const text = "Noodles with peanuts";
  let ben: number;
  beforeEach(async () => {
    await addPerson("Ben");
    ben = (await listPeople()).find((person) => person.name === "Ben")!.id;
    await addRules(ben, "peanut", "allergy");
    resetCallCounters();
  });
  const accept = (result: TypedResult) => asked(result).map(({ meal, person, rule }) => ({ meal, person, rule }));

  it("asks first with nothing saved, then plans it with a warning and no second call", async () => {
    const before = await getPlanState(week);
    const first = await saveTyped(week, [{ meal: DINNER, text }]);
    expect(asked(first)).toEqual([expect.objectContaining({ meal: DINNER, name: "Ben", kind: "allergy" })]);
    expect(asked(first)[0].term).toBe("peanut");
    expect(await getPlanState(week)).toEqual(before);
    expect(await cards()).toEqual([]);
    const plan = saved(await saveTyped(week, [{ meal: DINNER, text }], accept(first)));
    expect(calls()).toBe(1);
    expect(mealOf(plan, DINNER)).toMatchObject({ title: text, state: "ready", breaks: [expect.stringContaining("Ben: ")] });
    expect(mealOf(plan, LUNCH)).toMatchObject({ title: text, state: "ready", breaks: [expect.stringContaining("Ben: ")] });
  });

  it("asks about someone who isn't eating it, and keeps the warning on the meal", async () => {
    const bea = (await listPeople()).find((person) => person.name === "Bea")!.id;
    await updateMeal(DINNER, { attendees: [bea] });
    const first = await saveTyped(week, [{ meal: DINNER, text }]);
    expect(asked(first)[0]).toMatchObject({ name: "Ben" });
    const plan = saved(await saveTyped(week, [{ meal: DINNER, text }], accept(first)));
    expect(mealOf(plan, DINNER)).toMatchObject({ eaters: [bea], breaks: [expect.stringContaining("Ben: ")] });
  });

  it("asks when the AI leaves out a typed food, even if the library has the dish without it", async () => {
    saved(await saveTyped(week, [{ meal: TUESDAY_DINNER, text: "Noodle bowl" }]));
    mockAi.setResponse("typed-dishes", { dishes: [answer] });
    const typed = [{ meal: DINNER, text: "Noodle bowl, contains peanuts" }];
    const first = await saveTyped(week, typed);
    expect(asked(first)).toEqual([expect.objectContaining({ name: "Ben" })]);
    saved(await saveTyped(week, typed, accept(first)));
    // The words typed stay with the dish, as a card of its own.
    expect((await cards()).map((card) => card.sourceLines)).toEqual([["Noodle bowl"], ["Noodle bowl, contains peanuts"]]);
  });

  it.each(["Noodle bowl without peanuts", "Noodle bowl, no peanuts", "Noodle bowl, leave out the peanuts"])(
    "doesn't ask about a food left out: %s",
    async (typed) => {
      const plan = saved(await saveTyped(week, [{ meal: DINNER, text: typed }]));
      expect(mealOf(plan, DINNER)).toMatchObject({ title: "Noodle bowl", state: "ready", breaks: [] });
      const [row] = await (await getDb()).select().from(planMeals).where(eq(planMeals.id, DINNER));
      expect(row.allowed).toEqual([]);
      // Nor is the card blocked from then on.
      expect((await listSwaps(TUESDAY_DINNER)).eligible.map((item) => item.title)).toEqual(["Noodle bowl"]);
    },
  );

  it.each(["Noodle bowl, no peanuts, just peanut butter", "Noodle bowl, no peanuts but peanut sauce", "Noodle bowl, not without peanuts", "Noodle bowl, no added salt, peanuts"])(
    "still asks when the food may be there: %s",
    async (typed) => void asked(await saveTyped(week, [{ meal: DINNER, text: typed }])),
  );

  it.each([
    { title: "Peanut noodle bowl" },
    { summary: "Noodles with peanuts." },
    { method: "Top with peanuts." },
    { ingredients: [{ name: "peanuts", qty: 20, unit: "g", grams: 20, query: "peanuts" }] },
  ])("asks when the AI writes in a food that was left out: %o", async (written) => {
    mockAi.setResponse("typed-dishes", { dishes: [{ ...answer, ...written }] });
    asked(await saveTyped(week, [{ meal: DINNER, text: "Noodle bowl without peanuts" }]));
  });

  it("allows only what was agreed to: another person or rule hides it again", async () => {
    const first = await saveTyped(week, [{ meal: DINNER, text }]);
    const wrongMeal = accept(first).map((item) => ({ ...item, meal: TUESDAY_DINNER }));
    asked(await saveTyped(week, [{ meal: DINNER, text }], wrongMeal));
    saved(await saveTyped(week, [{ meal: DINNER, text }], accept(first)));
    await addPerson("Cy");
    const cy = (await listPeople()).find((person) => person.name === "Cy")!.id;
    expect(mealOf(await getPlanState(week), DINNER).state).toBe("ready");
    await addRules(cy, "peanut", "allergy");
    expect(mealOf(await getPlanState(week), DINNER)).toMatchObject({ state: "needs_pick", title: null, breaks: [] });
  });

  it("is never chosen by the app: not in Swap, a re-plan or next week's plan", async () => {
    const first = await saveTyped(week, [{ meal: DINNER, text }]);
    saved(await saveTyped(week, [{ meal: DINNER, text }], accept(first)));
    const list = await listSwaps(TUESDAY_DINNER);
    expect(list.eligible).toEqual([]);
    expect(list.excluded.map((item) => item.title)).toContain(text);
    await expect(swapMeal(TUESDAY_DINNER, `card:${(await cards())[0].id}`)).rejects.toMatchObject({ status: 409 });
    const next = await generatePlan("2032-02-09");
    const again = await replanWeek(week);
    for (const plan of [next, again]) {
      for (const meal of plan.days.flatMap((day) => day.meals)) expect(meal).toMatchObject({ breaks: [] });
      expect(plan.days.flatMap((day) => day.meals).map((meal) => meal.title)).not.toContain(text);
    }
    const [row] = await (await getDb()).select().from(planMeals).where(eq(planMeals.id, DINNER));
    expect(row.allowed).toEqual([]);
  });

  it("isn't carried into next Monday's lunch by itself", async () => {
    await updateSettings({ leftoversDefault: true });
    const db = await getDb();
    const [plan] = await db.select().from(plans);
    await db.insert(planMeals).values({ ...blankRow(SUNDAY, "2032-02-08", "dinner", "idea"), idea: salad, source: "ai", planId: plan.id });
    const first = await saveTyped(week, [{ meal: SUNDAY, text }]);
    saved(await saveTyped(week, [{ meal: SUNDAY, text }], accept(first)));
    const next = await generatePlan("2032-02-09");
    expect(next.days[0].meals.find((meal) => meal.slot === "lunch")).toMatchObject({ kind: "idea", breaks: [] });
  });

  it("is named in the diary of someone it was accepted for, once cooked", async () => {
    const first = await saveTyped(week, [{ meal: DINNER, text }]);
    saved(await saveTyped(week, [{ meal: DINNER, text }], accept(first)));
    await cookMeal(DINNER, {});
    const { entries } = await getDiary(week, ben);
    expect(entries.map((entry) => entry.title)).toEqual([text]);
  });
});
