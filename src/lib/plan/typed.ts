// Dishes the user types in for meals of a week. One Save writes every card in one AI call, puts
// them on the plan together, and keeps them in the library like any other recipe.
import { normalizeText } from "@/lib/cache/normalize";
import { atomic } from "@/lib/db";
import { UserError } from "@/lib/errors";
import type { Extraction } from "@/lib/library/extract";
import { readFields } from "@/lib/library/recipe";
import { createCards, type NewCard } from "@/lib/library/store";
import { breaksOf, dishOf, eatersOf, leftoversEaten, outlookFor, prepsFor, requiredEaters, type CardRow, type Context, type MealRow } from "./board";
import { dishFromCard, dishKey } from "./dish";
import { putCard } from "./put";
import { inTurn, loadContext, recordSwap, refreshAround, requireBoard, saveReplacement } from "./store";
import { signature } from "./swap";
import { typedKey, writeTyped } from "./typed-ask";
import { SLOT_LABELS, type AllowedBreak, type Dish, type Slot, type TypedBreak, type TypedDish, type TypedResult } from "./types";
import { dayName } from "./week";

const NOTE = "Written by AI from what you typed. Its amounts are estimates.";

/** A dish for a meal: a card already in the library, or one to add once everything is settled. */
interface Written {
  dish: Dish;
  cardId: number | null;
  card: NewCard | null;
}

const whole = (card: CardRow) => card.aiRead && card.ingredients.length > 0 && !card.partial;

function writtenFrom(found: Extraction, text: string, slots: Slot[], ctx: Context): Written {
  const fields = readFields(found, { cuisine: [], category: [], keywords: [], times: {}, structured: false });
  const card = {
    title: found.title,
    summary: fields.summary,
    method: fields.method,
    cuisine: fields.cuisine,
    cookMinutes: fields.cookMinutes,
    // The meals it was typed in for count, whatever the AI thinks it suits.
    mealTypes: [...new Set([...slots, ...found.mealTypes])],
    tags: fields.tags,
    course: fields.course,
    servings: fields.servings,
    ingredients: fields.ingredients,
    note: NOTE,
    // Hard rules see what was typed as well as what was written from it.
    sourceLines: [text],
  } satisfies NewCard;
  const dish = dishFromCard({ ...card, partial: false, aiRead: true, sourceUrl: null, sourceType: "manual" });
  const same = [...ctx.cards.values()].find((other) => whole(other) && signature(dishFromCard(other)) === signature(dish));
  return same ? { dish: dishFromCard(same), cardId: same.id, card: null } : { dish, cardId: null, card };
}

/** What each typed text stands for. A name already in the library is that card, with no AI call. */
async function writeAll(wanted: Map<string, { text: string; slots: Slot[] }>, ctx: Context): Promise<Map<string, Written>> {
  const written = new Map<string, Written>();
  for (const [key, { text }] of wanted) {
    const card = [...ctx.cards.values()].find((other) => whole(other) && normalizeText(other.title) === normalizeText(text));
    if (card) written.set(key, { dish: dishFromCard(card), cardId: card.id, card: null });
  }
  const rest = [...wanted].filter(([key]) => !written.has(key));
  const found = await writeTyped(rest.map(([, { text }]) => text));
  rest.forEach(([key, { text, slots }], index) => {
    if (!found[index].isRecipe) {
      throw new UserError(`Couldn't find a dish in “${text}”. Try something like “mushroom risotto”. Nothing was saved.`);
    }
    written.set(key, writtenFrom(found[index], text, slots, ctx));
  });
  return written;
}

function requireOpen(row: MealRow | undefined, eaten: (row: MealRow) => boolean): MealRow {
  if (!row) throw new UserError("One of those meals is no longer planned. Nothing was saved.", 404);
  const name = `${dayName(row.date)} ${SLOT_LABELS[row.slot].toLowerCase()}`;
  if (row.status !== "planned") throw new UserError(`${name} is already done, so it can't be changed. Nothing was saved.`);
  if (row.kind === "idea" && row.locked) throw new UserError(`Unlock ${name} to change it. Nothing was saved.`);
  if (eaten(row)) throw new UserError(`${name}'s leftovers have been eaten, so it can't be changed. Nothing was saved.`);
  return row;
}

/**
 * Puts typed dishes on this week's plan: all of them or none. `accepted` holds the broken rules
 * the user has seen and agreed to; any other one is sent back to be asked about, with nothing saved.
 */
export const saveTyped = (week: string, typed: readonly TypedDish[], accepted: readonly (AllowedBreak & { meal: number })[] = []) =>
  inTurn(async (): Promise<TypedResult> => {
    const board = await requireBoard(week);
    const ctx = await loadContext();
    const changes = typed.map(({ meal, text }) => {
      const row = requireOpen(board.rows.find((other) => other.id === meal), (own) => leftoversEaten(own, board));
      return {
        row,
        text: text.trim(),
        key: typedKey(text),
        before: { cardId: row.cardId, source: row.source },
        own: row.kind === "idea" ? dishOf(row, ctx) : null,
        shown: outlookFor(row, board, ctx).dish,
      };
    });

    const wanted = new Map<string, { text: string; slots: Slot[] }>();
    for (const { key, text, row } of changes) {
      const entry = wanted.get(key) ?? { text, slots: [] };
      if (!entry.slots.includes(row.slot)) entry.slots.push(row.slot);
      wanted.set(key, entry);
    }
    const written = await writeAll(wanted, ctx);

    // A lunch given its own dish no longer eats the dinner before, which can settle a rule, so
    // every meal changes before any is checked.
    for (const { row } of changes) {
      if (row.kind === "leftover") Object.assign(row, { kind: "idea", leftoverOf: null });
      row.fallback = false;
    }
    const breaks = changes.flatMap(({ row, key }): TypedBreak[] => {
      const { dish } = written.get(key)!;
      const eating = eatersOf(row, ctx.people);
      return breaksOf(dish, requiredEaters(row, board, ctx), ctx, prepsFor(row, ctx)).map(({ person, rule, term }) => ({
        meal: row.id,
        date: row.date,
        slot: row.slot,
        title: dish.title,
        person: person.id,
        name: person.name,
        rule: rule.key,
        label: rule.label,
        kind: rule.kind,
        term,
        leftovers: !eating.includes(person.id),
      }));
    });
    const agreed = (item: TypedBreak) =>
      accepted.some((other) => other.meal === item.meal && other.person === item.person && other.rule === item.rule);
    if (!breaks.every(agreed)) return { status: "confirm", breaks };

    // Looking up new foods goes over the network, so the cards are made before the plan is touched.
    const added = [...written.values()].filter((entry) => entry.card);
    const ids = await createCards(added.map((entry) => entry.card!));
    added.forEach((entry, index) => (entry.cardId = ids[index]));

    const plan = await atomic(async () => {
      for (const { row, key, before, own, shown } of changes) {
        const { dish, cardId } = written.get(key)!;
        if (own) row.seen = [...new Set([...row.seen, dishKey(own, row.cardId)])];
        putCard(row, { id: cardId!, dish });
        row.allowed = breaks.filter((item) => item.meal === row.id).map(({ person, rule }) => ({ person, rule }));
        row.alternates = [];
        await saveReplacement(row);
        // Leftovers given a dish of their own weren't turned down.
        if (own && shown && before.cardId !== cardId) await recordSwap(row, before, shown);
      }
      return refreshAround(week);
    });
    return { status: "saved", plan };
  });
