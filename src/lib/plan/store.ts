import { currentUserId, isOwner, mine } from "@/lib/auth/current-user";
// The weekly plan in the database: generating, re-planning, swapping and changing meals,
// and working out what the screen shows. Every change refreshes servings and shopping.
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import { AiError, getAi } from "@/lib/adapters/ai";
import { getNutrition } from "@/lib/adapters/nutrition";
import { normalizeIngredientName, normalizeText } from "@/lib/cache/normalize";
import { paintingPair } from "@/lib/art";
import { atomic, getDb } from "@/lib/db";
import { cookEvents, intakeLogs, mealSwaps, planMeals, plans, prepBatches, prepRecipes, shoppingItems } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { getHousehold } from "@/lib/household/store";
import { ensureRead, listCards, stateOfCard } from "@/lib/library/store";
import { matchFoods, storedFoods, type FoodRow } from "@/lib/nutrition/engine";
import { computeMacros, lineFor, portionMacros } from "@/lib/nutrition/macros";
import { addDays } from "@/lib/pantry/amounts";
import { keyAgainst } from "@/lib/pantry/basics-match";
import { listPantry } from "@/lib/pantry/store";
import { CATEGORIES } from "@/lib/pantry/types";
import { countedList } from "@/lib/prep/book";
import { loadPrepBook } from "@/lib/prep/load";
import { batchesOf, loadPlanned } from "@/lib/prep/week";
import type { Report } from "@/lib/progress";
import {
  blankRow,
  dishOf,
  eatersOf,
  findRow,
  leftoversEaten,
  outlookFor,
  portions,
  prepsFor,
  rulesFor,
  servingsOf,
  breaksOf,
  mustSuit,
  cardOf,
  doesntKeep,
  unsafeFor,
  recipeServings,
  type Board,
  type Context,
  type MealRow,
  type Outlook,
} from "./board";
import { bowlStillFits, isBowlRow } from "./bowl";
import { whyNot, whyNotFor } from "./breakfast";
import { dishFromCard, dishKey, isSafe, needsFor } from "./dish";
import { extraNeeds, extrasWith, extraView, extraDish, loadExtras, loadExtrasWith, withExtras } from "./extras";
import { fillInstead, fillLunch, fillWeek, putCard, putIdea, writeMeal } from "./fill";
import { rankSwaps } from "./swap";
import { putPrep } from "./put";
import { sectionOf } from "./foods";
import { OPTIONS_PER_SLOT } from "./ideas";
import { prepReport, weekPreps, type PrepUse } from "./preps";
import { currentServing, factorOf } from "./portion";
import { basisFor, cupKeys } from "./portion-basis";
import { planStep } from "./progress";
import { packedOn, packsWell } from "./shortlist";
import type { History } from "./taste";
import { shoppingList, type Batches, type Need } from "./shopping";
import { keysOf } from "./cover";
import { slotOrder, type BreakfastView, type Dish, type MealKind, type MealView, type PlanState, type Rating, type ShoppingView, type Slot } from "./types";
import { dayName, weekDates, weekday } from "./week";

// Changes read the week, decide, then write, so they take turns. Each account has its own
// turns, so one person's slow plan doesn't hold up anyone else.
const globalQueue = globalThis as typeof globalThis & { __mealPlannerPlanQueues?: Map<number, Promise<unknown>> };

export function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const queues = (globalQueue.__mealPlannerPlanQueues ??= new Map());
  const user = currentUserId();
  const result = (queues.get(user) ?? Promise.resolve()).then(task);
  const settled: Promise<unknown> = result
    .catch(() => {})
    .then(() => {
      if (queues.get(user) === settled) queues.delete(user);
    });
  queues.set(user, settled);
  return result;
}

async function loadHistory(): Promise<History> {
  const db = await getDb();
  const [meals, swaps] = await Promise.all([
    db
      .select({
        id: planMeals.id,
        date: planMeals.date,
        slot: planMeals.slot,
        status: planMeals.status,
        rating: planMeals.rating,
        cardId: planMeals.cardId,
        dish: planMeals.idea,
      })
      .from(planMeals)
      .where(mine(planMeals, and(eq(planMeals.kind, "idea"), isNotNull(planMeals.idea))))
      .orderBy(asc(planMeals.id)),
    db
      .select({ date: planMeals.date, cardId: mealSwaps.cardId, dish: mealSwaps.dish })
      .from(mealSwaps)
      .innerJoin(planMeals, eq(mealSwaps.planMealId, planMeals.id))
      .where(mine(planMeals))
      .orderBy(asc(mealSwaps.id)),
  ]);
  return { meals: meals.map((meal) => ({ ...meal, dish: meal.dish! })), swaps };
}

/** Remembers that the user didn't want `dish` for this meal. Prepped food says nothing about taste. */
export async function recordSwap(row: MealRow, before: { cardId: number | null; source: MealRow["source"] }, dish: Dish) {
  if (before.source === "prep") return;
  await (await getDb()).insert(mealSwaps).values({ planMealId: row.id, cardId: before.cardId, dish });
}

export async function loadContext(): Promise<Context> {
  const [{ people, settings }, cards, pantry, preps, planned, bowls, history] = await Promise.all([
    getHousehold(),
    listCards(),
    listPantry(),
    loadPrepBook(),
    loadPlanned(),
    getDb().then((db) =>
      db
        .select({ name: prepRecipes.name, grams: prepRecipes.bowlGrams })
        .from(prepRecipes)
        .where(mine(prepRecipes, isNotNull(prepRecipes.bowlGrams))),
    ),
    loadHistory(),
  ]);
  return {
    people,
    settings,
    cards: new Map(cards.map(({ row }) => [row.id, row])),
    pantry,
    preps,
    planned,
    bowlGrams: new Map(bowls.map(({ name, grams }) => [normalizeText(name), grams!])),
    history,
  };
}

async function mealOn(date: string, slot: Slot): Promise<MealRow | null> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(planMeals)
    .where(mine(planMeals, and(eq(planMeals.date, date), eq(planMeals.slot, slot))));
  return row ?? null;
}

async function planFor(week: string) {
  const [plan] = await (await getDb()).select().from(plans).where(mine(plans, eq(plans.weekStart, week)));
  return plan ?? null;
}

const inDayOrder = (rows: MealRow[]) =>
  rows.sort((a, b) => a.date.localeCompare(b.date) || slotOrder(a.slot) - slotOrder(b.slot));

/** Null when the week has no meals planned. It may still have a shopping list, for batches. */
async function loadBoard(week: string): Promise<Board | null> {
  const plan = await planFor(week);
  if (!plan) return null;
  const rows = await (await getDb()).select().from(planMeals).where(mine(planMeals, eq(planMeals.planId, plan.id)));
  if (!rows.length) return null;
  return {
    week,
    rows: inDayOrder(rows),
    previousSunday: await mealOn(addDays(week, -1), "dinner"),
    nextMonday: await mealOn(addDays(week, 7), "lunch"),
    leftOut: plan.leftOutPreps,
  };
}

function warningsFor(ctx: Context): string[] {
  return ctx.people.flatMap((person) =>
    person.hardRules
      .filter((rule) => !rule.terms.length)
      .map(
        (rule) =>
          `${person.name}'s “${rule.label}” rule lists no foods, so meals can't be checked against it. Add foods to it first.`,
      ),
  );
}

/** The user's own breakfasts, and a warning for each that someone can't have. */
function myBreakfastsOf(ctx: Context): { views: BreakfastView[]; warnings: string[] } {
  const views = ctx.settings.myBreakfasts.flatMap((id): BreakfastView[] => {
    const card = ctx.cards.get(id);
    if (!card) return [];
    const dish = dishFromCard(card);
    const main = dish.ingredients.filter((item) => !["spices", "oils_condiments"].includes(sectionOf(item.name)));
    return [
      {
        id,
        title: dish.title,
        summary: dish.summary,
        keyIngredients: (main.length ? main : dish.ingredients).slice(0, 4).map((item) => item.name),
        breaks: whyNot(dish, ctx),
        painting: paintingPair({ ...dish, tags: card.tags, course: card.course, slot: "breakfast" }),
      },
    ];
  });
  const warnings = views.flatMap((view) => {
    const who = [...new Set(view.breaks.map((line) => line.split(":")[0]))];
    return who.length
      ? [`“${view.title}” in My breakfasts isn't safe for ${who.join(" and ")} (${view.breaks.map((line) => line.split(": ")[1] ?? line).join("; ")}), so it is only planned on mornings they aren't eating.`]
      : [];
  });
  return { views, warnings };
}

function viewOf(
  row: MealRow,
  board: Board,
  ctx: Context,
  outlook: Outlook,
  foods: Map<string, FoodRow>,
  ate: MealView["ate"],
  extras: Dish[],
  logged?: Pick<typeof intakeLogs.$inferSelect, "dish" | "macros">,
): MealView {
  const servings = servingsOf(row, board, ctx);
  const dinner = row.kind === "leftover" ? findRow(board, row.leftoverOf) : null;
  const eaters = eatersOf(row, ctx.people);
  const from = dinner ?? row;
  const card = from.cardId === null ? undefined : ctx.cards.get(from.cardId);
  const base = {
    id: row.id,
    date: row.date,
    slot: row.slot,
    kind: row.kind,
    status: row.status,
    rating: row.rating,
    // Leftovers are kept or replaced with their dinner.
    locked: dinner ? dinner.locked : row.locked,
    eaters,
    guests: row.guests,
    servings,
    checkLabels: rulesFor(row, ctx).some((rule) => rule.kind === "allergy"),
    leftoverFrom: dinner?.date ?? null,
    leftoversEaten: leftoversEaten(row, board),
    ate,
    breaks: [],
    painting: paintingPair({ slot: row.slot }),
  };
  const { dish } = outlook;
  if (!dish) {
    return {
      ...base,
      portion: null,
      state: "needs_pick",
      problem: outlook.problem,
      title: null,
      summary: "",
      method: null,
      source: null,
      sourceUrl: null,
      sourceType: null,
      keyIngredients: [],
      ingredients: [],
      macros: null,
      needsLookup: false,
      preps: [],
    };
  }
  const keyOf = (name: string) => normalizeIngredientName(name);
  // What is eaten with it counts in its macros.
  const counted = countedList(withExtras(dish, extras).ingredients, ctx.preps);
  const main = dish.ingredients.filter((item) => !["spices", "oils_condiments"].includes(sectionOf(item.name)));
  return {
    ...base,
    portion: {
      ...basisFor(row.portion?.cookedDish ?? logged?.dish ?? dish, foods, row.portion?.measured),
      measured: row.portion?.measured,
      current: currentServing(row.portion),
      canUndo: row.portion?.previous !== undefined,
    },
    state: "ready",
    problem: null,
    // Only what the user accepted can be broken here: anything else keeps the dish hidden.
    breaks: from.allowed.length
      ? breaksOf(dish, mustSuit(row, ctx), ctx, prepsFor(from, ctx)).map(({ person, rule, term }) => `${person.name}: ${rule.label} (${term})`)
      : [],
    painting: paintingPair({ ...dish, tags: card?.tags, course: card?.course, slot: row.slot }),
    title: dish.title,
    summary: dish.summary,
    // Leftovers are only warmed up.
    method: row.kind === "leftover" ? null : dish.method || null,
    source: outlook.source,
    sourceUrl: dish.sourceUrl,
    sourceType: dish.sourceType,
    keyIngredients: (main.length ? main : dish.ingredients).slice(0, 4).map((item) => item.name),
    ingredients: needsFor(dish, recipeServings(row, board, ctx)).map(({ name, qty, unit, grams }) => ({ name, qty, unit, grams })),
    macros: portionMacros(
      computeMacros(counted.map((item) => lineFor(item, foods.get(keyOf(item.name))))),
      factorOf(currentServing(row.portion)),
    ),
    needsLookup: counted.some((item) => !foods.has(keyOf(item.name))),
    preps: [],
  };
}

/** Brings the stored shopping list in line with `needs`, keeping each food's row. */
async function syncShopping(planId: number, needs: Need[], ctx: Context, batches: Batches): Promise<ShoppingView[]> {
  const db = await getDb();
  const entries = shoppingList(needs, ctx.pantry, batches);
  const existing = await db.select().from(shoppingItems).where(mine(shoppingItems, eq(shoppingItems.planId, planId)));
  // Ticked lines are history: they stay as they were, and more of that food is a new line.
  const byKey = new Map(existing.filter((row) => !row.checked).map((row) => [row.key, row]));
  const rows = existing.filter((row) => row.checked);
  // Disclosures describe this calculation, never a stale, checked-off purchase.
  const details = new Map<string, Pick<ShoppingView, "dryWeight" | "uncertain">>();
  for (const { dryWeight, uncertain, ...entry } of entries) {
    if (dryWeight || uncertain) details.set(entry.key, { dryWeight, uncertain });
    const old = byKey.get(entry.key);
    byKey.delete(entry.key);
    if (!old) {
      const [saved] = await db
        .insert(shoppingItems)
        .values({ planId, ...entry })
        .returning();
      rows.push(saved);
    } else {
      const next = { ...old, ...entry };
      if (!isDeepStrictEqual(old, next)) await db.update(shoppingItems).set(entry).where(mine(shoppingItems, eq(shoppingItems.id, old.id)));
      rows.push(next);
    }
  }
  for (const old of byKey.values()) await db.delete(shoppingItems).where(mine(shoppingItems, eq(shoppingItems.id, old.id)));
  return rows
    .sort(
      (a, b) =>
        CATEGORIES.indexOf(a.section) - CATEGORIES.indexOf(b.section) || a.name.localeCompare(b.name) || a.id - b.id,
    )
    .map(({ id, key, name, qty, unit, section, checked }) => ({ id, name, qty, unit, section, checked, ...(!checked && details.get(key)) }));
}

/** The week as the screen shows it. Also saves the servings, macros and shopping it works out. */
async function stateOf(week: string): Promise<PlanState> {
  const ctx = await loadContext();
  const board = await loadBoard(week);
  const breakfastsSet = myBreakfastsOf(ctx);
  const base: PlanState = {
    week,
    planned: false,
    days: [],
    shopping: [],
    people: ctx.people.map(({ id, name }) => ({ id, name })),
    units: ctx.settings.units,
    warnings: [...warningsFor(ctx), ...breakfastsSet.warnings],
    aiMock: getAi().mode === "mock",
    canType: isOwner(currentUserId()),
    note: null,
    extras: [],
    extraNotes: [],
    preps: [],
    myBreakfasts: breakfastsSet.views,
    noBreakfasts: false,
  };
  const db = await getDb();
  const batches = batchesOf(week, ctx.planned);
  if (!board) {
    // Batches can be shopped for before the week's meals are planned.
    if (batches.needs.length) await db.insert(plans).values({ weekStart: week }).onConflictDoNothing();
    const plan = await planFor(week);
    if (!plan) return base;
    // Only what the batches take: other staples that are low wait for a planned week.
    const keyFor = keyAgainst(ctx.pantry);
    const wanted = new Set(batches.needs.map((need) => keyFor(need.name)));
    const pantry = ctx.pantry.filter(
      (item) => keysOf(item).some((key) => wanted.has(key)) || (!item.madeFrom && wanted.has(keyFor(item.name))),
    );
    return { ...base, shopping: await syncShopping(plan.id, [], { ...ctx, pantry }, batches) };
  }

  const plan = (await planFor(week))!;
  const extras = await loadExtras([plan.id], board, ctx, true);
  // Monday's lunch can be last Sunday's dinner, with what was made to go with it.
  const before = board.previousSunday ? (await loadExtras([board.previousSunday.planId], board, ctx)).active : [];
  const around = [...extras.active, ...before];
  const outlooks = new Map(board.rows.map((row) => [row, outlookFor(row, board, ctx)]));
  const foods = await storedFoods(
    [...[...outlooks.values()].flatMap(({ dish }) => (dish ? [dish] : [])), ...around.map((extra) => extraDish(extra, ctx))].flatMap(
      (dish) => [...cupKeys(dish), ...countedList(dish.ingredients, ctx.preps).map((item) => normalizeIngredientName(item.name))],
    ),
    getNutrition().mode,
    db,
  );
  const logged = await db
    .select({
      mealId: intakeLogs.planMealId, personId: intakeLogs.personId, servings: intakeLogs.servings,
      dish: intakeLogs.dish, macros: intakeLogs.macros,
    })
    .from(intakeLogs)
    .where(mine(intakeLogs, 
      inArray(
        intakeLogs.planMealId,
        board.rows.map((row) => row.id),
      ),
    ))
    .orderBy(asc(intakeLogs.personId));
  const views: MealView[] = [];
  for (const row of board.rows) {
    const outlook = outlooks.get(row)!;
    const entries = logged.filter((entry) => entry.mealId === row.id);
    const ate = entries.map(({ personId, servings }) => ({ personId, servings }));
    const view = viewOf(row, board, ctx, outlook, foods, ate, extrasWith(row, board, ctx, around), entries[0]);
    // Corrections are based on the food actually logged (including preps and extras).
    if (row.portion?.correction !== undefined && entries[0] && view.macros) {
      view.macros.totals = entries[0].macros.totals;
    }
    views.push(view);
    if (row.servings !== view.servings || !isDeepStrictEqual(row.macrosPerServing, view.macros)) {
      await db.update(planMeals).set({ servings: view.servings, macrosPerServing: view.macros }).where(mine(planMeals, eq(planMeals.id, row.id)));
    }
  }

  const needs = [...needsOf(board, ctx), ...extraNeeds(extras.active, board, ctx)];
  const report = prepReport(board, ctx, needs, await cookedPreps(board));
  for (const view of views) {
    if (view.state === "ready" && view.status !== "skipped") view.preps = report.byMeal.get(view.id) ?? [];
  }
  const eaten = extras.active.length
    ? await db
        .select({ extraId: intakeLogs.planExtraId, personId: intakeLogs.personId })
        .from(intakeLogs)
        .where(mine(intakeLogs, 
          inArray(
            intakeLogs.planExtraId,
            extras.active.map((extra) => extra.id),
          ),
        ))
        .orderBy(asc(intakeLogs.personId))
    : [];

  return {
    ...base,
    planned: true,
    note: plan.note,
    extras: extras.active.map((extra) =>
      extraView(
        extra,
        board,
        ctx,
        foods,
        eaten.filter((entry) => entry.extraId === extra.id).map((entry) => entry.personId),
      ),
    ),
    extraNotes: extras.notes,
    noBreakfasts: !board.rows.some((row) => row.slot === "breakfast"),
    days: weekDates(week).map((date) => ({ date, meals: views.filter((view) => view.date === date) })),
    shopping: await syncShopping(plan.id, needs, ctx, batches),
    preps: report.preps,
  };
}

/** The prepped food that cooked meals of this week took. */
async function cookedPreps(board: Board): Promise<PrepUse[]> {
  const events = await (await getDb())
    .select()
    .from(cookEvents)
    .where(mine(cookEvents, 
      and(
        isNull(cookEvents.undoneAt),
        inArray(
          cookEvents.planMealId,
          board.rows.map((row) => row.id),
        ),
      ),
    ));
  return events.flatMap((event) =>
    event.deductions.items.flatMap(({ before }) =>
      before.madeFrom ? [{ prepId: before.madeFrom.batchId, name: before.name, mealId: event.planMealId }] : [],
    ),
  );
}

/** What the meals still to be cooked need. Leftovers were bought for their dinner. */
const needsOf = (board: Board, ctx: Context): Need[] =>
  board.rows.flatMap((row) => {
    if (row.kind !== "idea" || row.status !== "planned") return [];
    const { dish } = outlookFor(row, board, ctx);
    if (!dish) return [];
    return needsFor(dish, recipeServings(row, board, ctx)).map((need) => ({ ...need, date: row.date, ref: row.id }));
  });

/** What this week's meals still need, and whether it has meals at all. Changes nothing. */
export async function weekNeeds(week: string, ctx: Context): Promise<{ planned: boolean; needs: Need[] }> {
  const board = await loadBoard(week);
  if (!board) return { planned: false, needs: [] };
  const { active } = await loadExtras([(await planFor(week))!.id], board, ctx);
  return { planned: true, needs: [...needsOf(board, ctx), ...extraNeeds(active, board, ctx)] };
}

/** A change can reach into the weeks either side: Sunday's dinner feeds Monday's lunch. */
export async function refreshAround(week: string): Promise<PlanState> {
  for (const other of [addDays(week, -7), addDays(week, 7)]) if (await planFor(other)) await stateOf(other);
  return stateOf(week);
}

export const getPlanState = (week: string) => inTurn(() => stateOf(week));

const columns = ({ id: _id, ...row }: MealRow) => {
  void _id;
  return row;
};

export async function save(rows: MealRow[]): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    for (const row of rows) await tx.update(planMeals).set(columns(row)).where(mine(planMeals, eq(planMeals.id, row.id)));
  });
}

/** A swap also replaces the recipe of any linked lunch, even across a week boundary. */
export async function saveReplacement(row: MealRow) {
  await (await getDb()).transaction(async (tx) => {
    await tx.update(planMeals).set(columns(row)).where(mine(planMeals, eq(planMeals.id, row.id)));
    if (row.slot === "dinner") {
      await tx.update(planMeals).set({ portion: null }).where(mine(planMeals, eq(planMeals.leftoverOf, row.id)));
    }
  });
}

const draft = blankRow;

export interface GenerateOptions {
  /** Which preps to plan around. Left out: every one this week has. */
  preps?: { use: { id: number; day?: string }[]; skip: number[] };
  today?: string;
}

/**
 * The chosen batches not made yet move onto this week, on their day. Changed in `ctx` here,
 * and saved with the plan.
 */
function bringForward(week: string, ctx: Context, use: NonNullable<GenerateOptions["preps"]>["use"]) {
  const inWeek = (day: string | undefined) => !!day && day >= week && day <= addDays(week, 6);
  return use.flatMap(({ id, day }) => {
    const batch = ctx.planned.find((item) => item.id === id);
    if (!batch) return [];
    const prepDate = inWeek(day) ? day! : inWeek(batch.prepDate) ? batch.prepDate : week;
    Object.assign(batch, { week, prepDate });
    return [{ id, prepDate }];
  });
}

/** Plans a week that isn't planned yet; a planned week is returned as it is. */
export const generatePlan = (week: string, report: Report = () => {}, options: GenerateOptions = {}) =>
  inTurn(async () => {
    if (await loadBoard(week)) return stateOf(week);
    const ctx = await loadContext();
    if (!ctx.people.length) throw new UserError("Add the people you cook for first.");
    const moved = bringForward(week, ctx, options.preps?.use ?? []);
    // With no choice made, frozen food waits: it keeps, and would otherwise shape every week.
    const leftOut = [
      ...new Set(options.preps?.skip ?? weekPreps(week, ctx).flatMap((prep) => (prep.frozen ? [prep.id] : []))),
    ];
    const leftovers = ctx.settings.leftoversDefault;
    const previousSunday = await mealOn(addDays(week, -1), "dinner");
    const nextMonday = await mealOn(addDays(week, 7), "lunch");

    // Three meals a day, each with its own draft number so a lunch can point at its dinner.
    const rows = weekDates(week).flatMap((date, day) => {
      const breakfast = draft(-(3 * day + 1), date, "breakfast", "idea");
      const lunchId = -(3 * day + 2);
      const dinner = draft(lunchId - 1, date, "dinner", "idea");
      // Monday's lunch comes from last Sunday, unless there was no such dinner.
      // Nor is one planned despite someone's rules carried on by itself, or one that doesn't keep.
      const carried = !!previousSunday && previousSunday.status !== "skipped" && !previousSunday.allowed.length;
      const sunday = carried && !doesntKeep(cardOf(previousSunday, ctx)) ? previousSunday : null;
      const from = day ? -(3 * day) : (sunday?.id ?? null);
      const lunch =
        leftovers && from !== null
          ? draft(lunchId, date, "lunch", "leftover", from)
          : { ...draft(lunchId, date, "lunch", "idea"), fallback: leftovers && day === 0 };
      return [breakfast, lunch, dinner];
    });
    // If next week was planned first, its Monday lunch can now be this Sunday's leftovers.
    const sundayDinner = rows.find((row) => row.slot === "dinner" && row.date === addDays(week, 6))!;
    const adopted =
      leftovers && nextMonday && nextMonday.fallback && nextMonday.status === "planned" && !nextMonday.locked
        ? { ...nextMonday, kind: "leftover" as const, leftoverOf: sundayDinner.id, fallback: false }
        : null;
    const board: Board = {
      week,
      rows,
      previousSunday,
      nextMonday: adopted ?? nextMonday,
      leftOut,
      today: options.today,
    };

    const { note } = await fillWeek(
      rows.filter((row) => row.kind === "idea"),
      board,
      ctx,
      { report },
    );
    planStep.saving(report);

    await (await getDb()).transaction(async (tx) => {
      await tx.insert(plans).values({ weekStart: week }).onConflictDoNothing();
      // The week may have a row already, for a batch's shopping. Meals in it mean it is planned.
      const [plan] = await tx.select().from(plans).where(mine(plans, eq(plans.weekStart, week))).for("update");
      const [taken] = await tx.select({ id: planMeals.id }).from(planMeals).where(mine(planMeals, eq(planMeals.planId, plan.id))).limit(1);
      if (taken) return;
      await tx.update(plans).set({ leftOutPreps: leftOut, note }).where(mine(plans, eq(plans.id, plan.id)));
      for (const { id, prepDate } of moved) {
        await tx.update(prepBatches).set({ weekStart: week, prepDate }).where(mine(prepBatches, eq(prepBatches.id, id)));
      }
      const ids = new Map<number, number>();
      const real = (id: number | null) => (id === null ? null : (ids.get(id) ?? id));
      // Dinners first, so lunches can point at them.
      for (const row of [...rows].sort((a, b) => Number(a.slot === "lunch") - Number(b.slot === "lunch"))) {
        const [saved] = await tx
          .insert(planMeals)
          .values({ ...columns(row), planId: plan.id, leftoverOf: real(row.leftoverOf) })
          .returning({ id: planMeals.id });
        ids.set(row.id, saved.id);
      }
      if (adopted) {
        await tx
          .update(planMeals)
          .set({ portion: null, kind: "leftover", leftoverOf: real(adopted.leftoverOf), fallback: false })
          .where(mine(planMeals, eq(planMeals.id, adopted.id)));
      }
    });
    return refreshAround(week);
  });

export async function requireBoard(week: string): Promise<Board> {
  const board = await loadBoard(week);
  if (!board) throw new UserError("That week isn't planned yet.", 404);
  return board;
}

/** New meals for every slot that is not locked. Who is eating and leftovers stay as set. */
export const replanWeek = (week: string, report: Report = () => {}, today?: string) =>
  inTurn(async () => {
    const board = { ...(await requireBoard(week)), today };
    const ctx = await loadContext();
    // A week planned before breakfasts gets its mornings now, apart from the meals it already has.
    const plan = (await planFor(week))!;
    const added = weekDates(week)
      .filter((date) => !board.rows.some((row) => row.slot === "breakfast" && row.date === date))
      .map((date, index) => ({ ...draft(-(100 + index), date, "breakfast", "idea"), planId: plan.id }));
    board.rows = inDayOrder([...board.rows, ...added]);
    const open = board.rows.filter(
      (row) => row.kind === "idea" && row.status === "planned" && !row.locked && !leftoversEaten(row, board),
    );
    const recentCards = new Set(open.flatMap((row) => (row.cardId === null ? [] : [row.cardId])));
    const avoid = open.flatMap((row) => (row.source === "ai" && row.idea ? [row.idea.title] : []));
    // A lunch on leftovers may still remember an idea of its own; that goes too.
    const resting = board.rows.filter((row) => row.kind === "leftover" && row.status === "planned" && !row.locked);
    for (const row of [...open, ...resting]) {
      Object.assign(row, { portion: null, cardId: null, idea: null, source: null, alternates: [], seen: [], altCards: [], allowed: [] });
    }
    const { note } = open.length ? await fillWeek(open, board, ctx, { recentCards, avoid, report }) : { note: plan.note };
    planStep.saving(report);
    await save([...open, ...resting].filter((row) => !added.includes(row)));
    const db = await getDb();
    for (const row of added) await db.insert(planMeals).values(columns(row));
    if (note !== plan.note) await db.update(plans).set({ note }).where(mine(plans, eq(plans.id, plan.id)));
    return refreshAround(week);
  });

export async function findMeal(id: number): Promise<{ week: string; board: Board; row: MealRow }> {
  const db = await getDb();
  const [found] = await db
    .select({ week: plans.weekStart })
    .from(planMeals)
    .innerJoin(plans, eq(planMeals.planId, plans.id))
    .where(mine(planMeals, eq(planMeals.id, id)));
  if (!found) throw new UserError("That meal is no longer planned.", 404);
  const board = await requireBoard(found.week);
  return { week: found.week, board, row: findRow(board, id)! };
}

export const requirePlanned = (row: MealRow) => {
  if (row.status !== "planned") throw new UserError("That meal is already done, so it can't be changed.");
};

const NO_SAFE_IDEA = "No safe new idea came back. Try again.";

/** One new meal from the AI for this slot. The ask is counted first, so asking again is a new question. */
async function writeFor(row: MealRow, board: Board, ctx: Context, avoid: string[]) {
  row.asks += 1;
  await (await getDb()).update(planMeals).set({ asks: row.asks }).where(mine(planMeals, eq(planMeals.id, row.id)));
  const seen = row.seen.flatMap((key) => (key.startsWith("ai:") ? [key.slice(3)] : []));
  // Rounds 1 and 2 are used by planning.
  const found = await writeMeal(row, board, ctx, { avoid: [...new Set([...seen, ...avoid])], round: row.asks + 2 });
  if (!found.dish) throw new UserError(NO_SAFE_IDEA, 502);
  putIdea(row, found.dish);
  // Breakfast options come in threes; a lunch or dinner is one meal.
  row.alternates = row.slot === "breakfast" ? found.spares.slice(0, OPTIONS_PER_SLOT - 1) : [];
}

async function swapTarget(id: number, fromLunch: boolean) {
  const origin = await findMeal(id);
  requirePlanned(origin.row);
  if (fromLunch && (origin.row.kind !== "leftover" || !origin.row.leftoverOf)) {
    throw new UserError("This lunch no longer uses leftovers.", 409);
  }
  const target = fromLunch ? await findMeal(origin.row.leftoverOf!) : origin;
  return { ...target, week: origin.week };
}

async function swapChoices(id: number, fromLunch: boolean) {
  const { week, row, board } = await swapTarget(id, fromLunch);
  requirePlanned(row);
  if (row.kind !== "idea") throw new UserError("Swap the dinner these leftovers come from.");
  if (row.locked) throw new UserError("Unlock this meal to swap it.");
  if (leftoversEaten(row, board)) throw new UserError("Its leftovers have been eaten, so this meal can't be swapped.");
  const ctx = await loadContext();
  return { week, row, board, ctx, ...rankSwaps(row, board, ctx) };
}

export const listSwaps = (id: number, fromLunch = false) =>
  inTurn(async () => (await swapChoices(id, fromLunch)).list);

/** A key identifies exactly one selection, never an index in a possibly changed list. */
export const swapMeal = (id: number, choice?: string, fromLunch = false) =>
  inTurn(() => atomic(async () => {
    const { week, row, board, ctx, eligible } = await swapChoices(id, fromLunch);
    const picked = choice === undefined ? eligible.values().next().value : eligible.get(choice);
    if (!picked) {
      if (choice !== undefined) throw new UserError("That recipe no longer fits. Choose another meal.", 409);
      throw new UserError("No safe recipe fits this meal. Tap Something new for a new idea.");
    }
    const current = dishOf(row, ctx);
    const shown = outlookFor(row, board, ctx).dish;
    const before = { cardId: row.cardId, source: row.source };
    if (current) row.seen = [...new Set([...row.seen, dishKey(current, row.cardId)])];
    const { card, dish } = picked;
    // Both replacement actions rely on refreshAround's stored nutrition only.
    // Missing matches stay visible until the user requests Look up nutrition.
    if (card) putCard(row, { id: card.id, dish });
    else putPrep(row, dish);
    row.alternates = [];
    await saveReplacement(row);
    if (shown) await recordSwap(row, before, shown);
    return refreshAround(week);
  }));

/** A new meal the AI writes for this slot, whatever is there: one call for one meal. */
export const somethingNew = (id: number, fromLunch = false) =>
  inTurn(async () => {
    const { week, board, row } = await swapTarget(id, fromLunch);
    requirePlanned(row);
    if (row.kind === "idea" && row.locked) throw new UserError("Unlock this meal to change it.");
    if (leftoversEaten(row, board)) throw new UserError("Its leftovers have been eaten, so this meal can't be changed.");
    const ctx = await loadContext();
    const shown = outlookFor(row, board, ctx).dish;
    const own = row.kind === "idea" ? dishOf(row, ctx) : null;
    const before = { cardId: row.cardId, source: row.source };
    if (own) row.seen = [...new Set([...row.seen, dishKey(own, row.cardId)])];
    if (row.kind === "leftover") {
      // A lunch on leftovers becomes a meal of its own.
      Object.assign(row, { kind: "idea", leftoverOf: null, cardId: null, idea: null, source: null });
    }
    row.fallback = false;
    await writeFor(row, board, ctx, shown ? [shown.title] : []);
    await saveReplacement(row);
    // Leftovers given a meal of their own weren't turned down.
    if (own && shown) await recordSwap(row, before, shown);
    return refreshAround(week);
  });

/**
 * Sunday's dinner feeds next week's Monday lunch. Skipped, that lunch gets an idea of its
 * own; not skipped after all, it goes back to leftovers.
 */
async function followSunday(week: string, sunday: MealRow, board: Board, ctx: Context): Promise<void> {
  const monday = board.nextMonday;
  if (!monday || monday.status !== "planned") return;

  if (sunday.status !== "skipped") {
    if (!monday.fallback || monday.kind !== "idea" || monday.locked || !ctx.settings.leftoversDefault) return;
    const dish = dishOf(sunday, ctx);
    const linked: MealRow = { ...monday, portion: null, kind: "leftover", leftoverOf: sunday.id, fallback: false };
    const keeps = !doesntKeep(cardOf(sunday, ctx));
    if (dish && keeps && isSafe(dish, rulesFor(linked, ctx), prepsFor(sunday, ctx))) await save([linked]);
    return;
  }

  if (monday.kind !== "leftover" || monday.leftoverOf !== sunday.id) return;
  await save([{ ...monday, portion: null, kind: "idea", leftoverOf: null, fallback: true }]);
  const next = await requireBoard(addDays(week, 7));
  const lunch = findRow(next, monday.id)!;
  const own = dishOf(lunch, ctx);
  if (own && isSafe(own, rulesFor(lunch, ctx), ctx.preps)) return;
  try {
    await fillLunch(lunch, next, ctx);
    await save([lunch]);
  } catch (error) {
    // The skip stands; the lunch shows "Needs a pick" until one is found.
    if (!(error instanceof AiError)) throw error;
  }
}

/**
 * On a packed day a remembered recipe comes back only if it packs well: by the pick stored for
 * it, or by its tag where there is none. Bowls always pack, and a written lunch was asked to.
 */
function travels(row: MealRow, ctx: Context): boolean {
  if (row.cardId === null || !packedOn(row.date, ctx)) return true;
  const pick = row.lunchPicks.find((item) => item.pick === row.cardId);
  return pick ? pick.packs : packsWell(ctx.cards.get(row.cardId));
}

export interface MealPatch {
  /** Skip a meal, or take that back. Cooking has its own request. */
  status?: "planned" | "skipped";
  /** How a cooked meal went. Null takes the answer back. */
  rating?: Rating | null;
  locked?: boolean;
  kind?: MealKind;
  /** A breakfast: set the morning to this library card. */
  cardId?: number;
  /** Null for everyone. */
  attendees?: number[] | null;
  guests?: number;
}

export const updateMeal = (id: number, patch: MealPatch) =>
  inTurn(async () => {
    const { week, board, row } = await findMeal(id);
    const ctx = await loadContext();
    const changed = new Set<MealRow>();

    const skipping = patch.status !== undefined && patch.status !== row.status;
    if (skipping) {
      if (row.status !== "planned" && row.status !== "skipped") {
        throw new UserError("That meal is already done. Undo it first.");
      }
      if (patch.status === "skipped" && leftoversEaten(row, board)) {
        throw new UserError("Its leftovers have been eaten, so this meal can't be marked skipped.");
      }
      row.status = patch.status!;
      changed.add(row);
      // While a lunch was skipped, its dinner may have become one that doesn't keep.
      if (row.status === "planned" && row.kind === "leftover") {
        const dinner = findRow(board, row.leftoverOf);
        if (dinner && doesntKeep(cardOf(dinner, ctx))) await fillInstead(row, dinner.cardId, board, ctx);
      }
    }

    if (patch.rating !== undefined) {
      if (row.status !== "cooked") throw new UserError("Mark this meal cooked before saying how it was.");
      row.rating = patch.rating;
      changed.add(row);
    }

    if (patch.attendees !== undefined || patch.guests !== undefined) {
      requirePlanned(row);
      const everyone = ctx.people.map((person) => person.id);
      const chosen = patch.attendees === undefined ? eatersOf(row, ctx.people) : (patch.attendees ?? everyone);
      if (chosen.some((person) => !everyone.includes(person))) {
        throw new UserError("Someone chosen is no longer in the household.", 404);
      }
      const guests = patch.guests ?? row.guests;
      if (!chosen.length && !guests) throw new UserError("Choose at least one person or guest.");
      row.guests = guests;
      row.attendees = everyone.every((person) => chosen.includes(person)) ? null : [...new Set(chosen)];
      changed.add(row);
    }

    if (patch.kind !== undefined && patch.kind !== row.kind) {
      requirePlanned(row);
      if (row.slot !== "lunch") throw new UserError("Only a lunch can switch to leftovers.");
      row.fallback = false;
      row.portion = null;
      changed.add(row);
      if (patch.kind === "idea") {
        row.kind = "idea";
        row.leftoverOf = null;
        // Its earlier idea comes back, if it had one that still suits.
        const own = dishOf(row, ctx);
        const suits =
          !!own &&
          isSafe(own, rulesFor(row, ctx), ctx.preps) &&
          (isBowlRow(row) ? bowlStillFits(row, board, ctx) : travels(row, ctx));
        if (!suits) await fillLunch(row, board, ctx);
      } else {
        const date = addDays(row.date, -1);
        const dinner =
          weekday(row.date) === 0 ? board.previousSunday : board.rows.find((item) => item.slot === "dinner" && item.date === date);
        if (!dinner || dinner.status === "skipped") {
          throw new UserError("There's no dinner the night before to take leftovers from.");
        }
        // A dinner already cooked can't make any more.
        if (dinner.status !== "planned" && dinner.servings - portions(dinner, ctx) < portions(row, ctx)) {
          throw new UserError(`${dayName(date)}'s dinner didn't make enough for this lunch.`);
        }
        const dish = dishOf(dinner, ctx);
        if (doesntKeep(cardOf(dinner, ctx))) {
          throw new UserError(`${dayName(date)}'s dinner doesn't keep overnight. Swap the dinner first to have it for lunch.`);
        }
        if (dish && unsafeFor(dish, mustSuit(row, ctx), ctx, prepsFor(dinner, ctx), dinner.allowed)) {
          throw new UserError(`${dayName(date)}'s dinner isn't safe for everyone in the household.`);
        }
        row.kind = "leftover";
        row.leftoverOf = dinner.id;
      }
    }

    if (patch.cardId !== undefined) {
      if (row.slot !== "breakfast") throw new UserError("Only a breakfast can be set from the library here.");
      requirePlanned(row);
      if (row.locked) throw new UserError("Unlock this meal to change it.");
      let card = ctx.cards.get(patch.cardId);
      if (!card) throw new UserError("That card is no longer in the library.", 404);
      const rules = rulesFor(row, ctx);
      const refuseUnsafe = (dish: Dish) => {
        if (isSafe(dish, rules, prepsFor(row, ctx))) return;
        const why = whyNotFor(dish, row, ctx);
        throw new UserError(`“${dish.title}” isn't safe for ${why.length ? why.join("; ") : "everyone in the household"}, so it can't go here.`);
      };
      if (stateOfCard(card) === "unread") {
        // Checked on its whole lines first, so a recipe that can't go here costs nothing to refuse.
        refuseUnsafe(dishFromCard(card));
        card = await ensureRead(patch.cardId);
      }
      if (!card.ingredients.length) throw new UserError("That card has no ingredients yet. Add them first.");
      const dish = dishFromCard(card);
      refuseUnsafe(dish);
      putCard(row, { id: card.id, dish });
      row.alternates = [];
      row.seen = [];
      changed.add(row);
    }

    if (patch.locked !== undefined) {
      // Locking leftovers locks the dinner they come from.
      const target = row.kind === "leftover" ? (findRow(board, row.leftoverOf) ?? row) : row;
      target.locked = patch.locked;
      changed.add(target);
    }

    await save([...changed]);
    if (skipping && row.slot === "dinner" && weekday(row.date) === 6) await followSunday(week, row, board, ctx);
    return refreshAround(week);
  });

/** Plans the week around a prep, or stops doing so. Meals change only on a re-plan or swap. */
export const setWeekPrep = (week: string, id: number, use: boolean) =>
  inTurn(async () => {
    await requireBoard(week);
    const plan = (await planFor(week))!;
    const others = plan.leftOutPreps.filter((other) => other !== id);
    await (await getDb())
      .update(plans)
      .set({ leftOutPreps: use ? others : [...others, id] })
      .where(mine(plans, eq(plans.id, plan.id)));
    return stateOf(week);
  });

/** Looks up this meal's ingredients that have no food match recorded yet. */
export const lookUpMeal = (id: number) =>
  inTurn(async () => {
    const { week, board, row } = await findMeal(id);
    const ctx = await loadContext();
    const { dish } = outlookFor(row, board, ctx);
    if (dish) {
      const eaten = withExtras(dish, await loadExtrasWith(row, board, ctx));
      const { failed } = await matchFoods(countedList(eaten.ingredients, ctx.preps));
      if (failed.size) throw new UserError("Couldn't reach FoodData Central. Please try again.", 502);
    }
    return refreshAround(week);
  });
