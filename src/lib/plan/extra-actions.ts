import { mine } from "@/lib/auth/current-user";
// Adding, changing, making and eating extras. Adding one makes no AI call unless its recipe
// hasn't been read yet, and FoodData Central is asked only about foods not looked up before.
import { and, eq, isNull } from "drizzle-orm";
import { getDb, type Db } from "@/lib/db";
import { intakeLogs, planExtras, plans } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { hardRulesForEaters } from "@/lib/household/rules";
import { dishMacros, eatenDish } from "@/lib/intake/meals";
import { ensureRead, stateOfCard } from "@/lib/library/store";
import { isExtraCourse } from "@/lib/library/types";
import { listPantry } from "@/lib/pantry/store";
import { settled } from "@/lib/prep/book";
import type { Board, Context } from "./board";
import { previewOf, putBack, putBackStaple, takeOut } from "./cook";
import { suggestDeductions } from "./deduct";
import { dishFromCard, isSafe, needsFor, withContents } from "./dish";
import {
  extraDish,
  extraServings,
  peopleFor,
  rulesForPlace,
  whyUnsafe,
  type ExtraRow,
  type Place,
} from "./extras";
import { lookUpNewFoods } from "./fill";
import { inTurn, loadContext, refreshAround, requireBoard } from "./store";
import type { CookEdits, Dish } from "./types";
import { weekDates } from "./week";

const gone = () => new UserError("That extra is no longer on the plan.", 404);
const noIngredients = (title: string) => new UserError(`“${title}” has no ingredients yet. Add them to the recipe first.`);

/** Puts a library extra on a meal, a day or the week, if everyone it is for can have it. */
export const addExtra = (input: { week: string; cardId: number } & Place) =>
  inTurn(async () => {
    const { week, date, slot } = input;
    const board = await requireBoard(week);
    if (date && !weekDates(week).includes(date)) throw new UserError("That day isn't in this week.");
    if (slot) {
      const meal = board.rows.find((row) => row.date === date && row.slot === slot);
      if (!meal) throw new UserError("That meal is no longer planned.", 404);
      if (meal.status !== "planned") throw new UserError("That meal is already done, so nothing can be added to it.");
    }
    const ctx = await loadContext();
    let card = ctx.cards.get(input.cardId);
    if (!card) throw new UserError("That recipe is no longer in the library.", 404);
    if (!isExtraCourse(card.course)) {
      throw new UserError(`“${card.title}” is a main dish. Extras are sides, sauces, breads, desserts and the like.`);
    }
    const place: Place = { date, slot };
    const people = peopleFor(place, board, ctx);
    const refuse = (dish: Dish) => {
      if (isSafe(dish, hardRulesForEaters(ctx.people, people), ctx.preps)) return;
      throw new UserError(`“${dish.title}” can't be added: it isn't safe for ${whyUnsafe(dish, people, ctx)}.`);
    };
    const state = stateOfCard(card);
    if (state === "blank") throw noIngredients(card.title);
    if (state === "unread") {
      // Checked on its whole lines first, so a recipe that can't be added costs nothing to refuse.
      refuse(dishFromCard(card));
      card = await ensureRead(card.id);
      // Where its keywords left the course open, reading it can show it is a main dish.
      if (!isExtraCourse(card.course)) {
        throw new UserError(`“${card.title}” turned out to be a main dish, so it goes in a meal's place, not with one.`);
      }
    }
    if (!card.ingredients.length) throw noIngredients(card.title);
    const dish = dishFromCard(card);
    refuse(dish);

    const db = await getDb();
    const [plan] = await db.select().from(plans).where(mine(plans, eq(plans.weekStart, week)));
    const already = await db
      .select({ id: planExtras.id })
      .from(planExtras)
      .where(mine(planExtras, 
        and(
          eq(planExtras.planId, plan.id),
          eq(planExtras.cardId, card.id),
          isNull(planExtras.removed),
          date ? eq(planExtras.date, date) : isNull(planExtras.date),
          slot ? eq(planExtras.slot, slot) : isNull(planExtras.slot),
        ),
      ));
    if (already.length) throw new UserError(`“${card.title}” is already there.`);
    await db.insert(planExtras).values({
      planId: plan.id,
      cardId: card.id,
      dish,
      date,
      slot,
      // With a meal it is made for the meal's servings. On its own, for what the recipe makes.
      servings: slot ? null : (card.servings ?? Math.max(1, people.length)),
    });
    await lookUpNewFoods([dish], ctx.preps);
    return refreshAround(week);
  });

interface Found {
  extra: ExtraRow;
  week: string;
  board: Board;
  ctx: Context;
}

async function find(id: number): Promise<Found> {
  const db = await getDb();
  const [row] = await db
    .select({ extra: planExtras, week: plans.weekStart })
    .from(planExtras)
    .innerJoin(plans, eq(planExtras.planId, plans.id))
    .where(mine(planExtras, eq(planExtras.id, id)));
  if (!row) throw gone();
  return { ...row, board: await requireBoard(row.week), ctx: await loadContext() };
}

/** The extra, if it is on the plan and safe for who it is for now. */
async function findShown(id: number): Promise<Found> {
  const found = await find(id);
  const { extra, board, ctx } = found;
  if (extra.removed !== null) throw gone();
  if (!isSafe(extraDish(extra, ctx), rulesForPlace(extra, board, ctx), ctx.preps)) throw gone();
  return found;
}

/** Reads the extra again inside a transaction, so two requests can't both act on it. */
async function lockExtra(tx: Db, id: number): Promise<ExtraRow> {
  const [row] = await tx.select().from(planExtras).where(mine(planExtras, eq(planExtras.id, id))).for("update");
  if (!row || row.removed !== null) throw gone();
  return row;
}

export const setExtraServings = (id: number, servings: number) =>
  inTurn(async () => {
    const { extra, week } = await findShown(id);
    if (extra.slot) throw new UserError("An extra with a meal is made for as many servings as the meal.");
    if (extra.status !== "planned") throw new UserError("That extra is already made. Undo it first to change the servings.");
    await (await getDb()).update(planExtras).set({ servings }).where(mine(planExtras, eq(planExtras.id, id)));
    return refreshAround(week);
  });

/** Takes an extra off the plan, or clears the note about one that was taken off. */
export const removeExtra = (id: number) =>
  inTurn(async () => {
    const { extra, week } = await find(id);
    if (extra.removed === null && extra.status === "made") {
      throw new UserError("That extra is marked made. Undo that first, so its food goes back in the pantry.");
    }
    if (extra.removed === null && extra.status === "eaten") throw new UserError("That extra is marked eaten. Undo that first.");
    await (await getDb()).delete(planExtras).where(mine(planExtras, eq(planExtras.id, id)));
    return refreshAround(week);
  });

async function makeable(id: number) {
  const found = await findShown(id);
  const { extra, board, ctx } = found;
  if (extra.status !== "planned") throw new UserError("That extra is already made or eaten.");
  const dish = extraDish(extra, ctx);
  const servings = extraServings(extra, board, ctx);
  const date = extra.date ?? undefined;
  return { ...found, dish, servings, needs: needsFor(dish, servings), date, rules: rulesForPlace(extra, board, ctx) };
}

/** What making an extra would take from the pantry. Changes nothing. */
export const extraPreview = (id: number) =>
  inTurn(async () => {
    const { dish, servings, needs, rules, date } = await makeable(id);
    const pantry = await listPantry();
    return previewOf(dish.title, servings, pantry, suggestDeductions(needs, pantry, false, date), rules, date);
  });

/** Marks an extra made and takes the confirmed amounts out of the pantry. */
export const makeExtra = (id: number, edits: CookEdits = {}) =>
  inTurn(async () => {
    const { week, dish, servings, needs, date, ctx } = await makeable(id);
    const suggested = suggestDeductions(needs, await listPantry(), false, date).takes;
    const takes = edits.takes ?? [...suggested].map(([itemId, qty]) => ({ itemId, qty }));
    await (await getDb()).transaction(async (tx) => {
      if ((await lockExtra(tx, id)).status !== "planned") throw new UserError("That extra is already made or eaten.");
      const { deductions, contents } = await takeOut(tx, takes, edits.staples ?? []);
      // What went into it stays with it, so it is still checked once that food is used up.
      const made = withContents(dish, ctx.preps);
      await tx
        .update(planExtras)
        .set({
          status: "made",
          deductions,
          undoneAt: null,
          servings,
          dish: { ...made, extra: [...new Set([...made.extra, ...contents])] },
        })
        .where(mine(planExtras, eq(planExtras.id, id)));
    });
    return refreshAround(week);
  });

/** Takes back "made": the pantry is restored and the extra is planned again. */
export const undoMadeExtra = (id: number) =>
  inTurn(async () => {
    const { week } = await find(id);
    await (await getDb()).transaction(async (tx) => {
      const extra = await lockExtra(tx, id);
      if (extra.status !== "made") throw new UserError("That extra isn't marked made.");
      const { items = [], staples = [] } = extra.deductions ?? {};
      for (const item of items) await putBack(tx, item);
      for (const staple of staples) await putBackStaple(tx, staple);
      await tx
        .update(planExtras)
        .set({ status: "planned", deductions: null, undoneAt: new Date(), ...(extra.slot && { servings: null }) })
        .where(mine(planExtras, eq(planExtras.id, id)));
    });
    return refreshAround(week);
  });

/**
 * Marks a day's or the week's extra eaten and logs one serving for each person who had it. An
 * extra with a meal is logged with the meal instead.
 */
export const eatExtra = (id: number, input: { today?: string; people?: number[] } = {}) =>
  inTurn(async () => {
    const { week, extra, board, ctx } = await findShown(id);
    if (extra.slot) throw new UserError("An extra with a meal is counted when the meal is cooked or eaten.");
    if (extra.status === "eaten") throw new UserError("That extra is already marked eaten.");
    const ids = [...new Set(input.people ?? peopleFor(extra, board, ctx))];
    const dish = eatenDish(extraDish(extra, ctx), extra.status === "made" ? settled(ctx.preps) : ctx.preps);
    for (const personId of ids) {
      const person = ctx.people.find((item) => item.id === personId);
      if (!person) throw new UserError("Someone chosen is no longer in the household.", 404);
      if (!isSafe(dish, person.hardRules, settled(ctx.preps))) {
        throw new UserError(`This doesn't fit ${person.name}'s rules, so it isn't logged for them.`);
      }
    }
    const macros = await dishMacros(dish);
    await (await getDb()).transaction(async (tx) => {
      if ((await lockExtra(tx, id)).status === "eaten") throw new UserError("That extra is already marked eaten.");
      await tx.update(planExtras).set({ status: "eaten", dish }).where(mine(planExtras, eq(planExtras.id, id)));
      if (ids.length) {
        await tx.insert(intakeLogs).values(
          ids.map((personId) => ({
            personId,
            date: extra.date ?? input.today ?? week,
            planExtraId: id,
            text: dish.title,
            servings: 1,
            macros,
            isEstimate: false,
            dish,
          })),
        );
      }
    });
    return refreshAround(week);
  });

export const undoEatenExtra = (id: number) =>
  inTurn(async () => {
    const { week } = await find(id);
    await (await getDb()).transaction(async (tx) => {
      const extra = await lockExtra(tx, id);
      if (extra.status !== "eaten") throw new UserError("That extra isn't marked eaten.");
      await tx.delete(intakeLogs).where(mine(intakeLogs, eq(intakeLogs.planExtraId, id)));
      await tx
        .update(planExtras)
        .set({ status: extra.deductions ? "made" : "planned" })
        .where(mine(planExtras, eq(planExtras.id, id)));
    });
    return refreshAround(week);
  });
