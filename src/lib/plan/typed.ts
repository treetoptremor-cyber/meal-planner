// Dishes the user types in for meals of a week. One Save writes every card in one AI call, puts
// them on the plan together, and keeps them in the library like any other recipe.
import { normalizeText } from "@/lib/cache/normalize";
import { atomic } from "@/lib/db";
import { UserError } from "@/lib/errors";
import type { Extraction } from "@/lib/library/extract";
import { readFields } from "@/lib/library/recipe";
import { addDays } from "@/lib/pantry/amounts";
import { insertCards, prepareCards, type NewCard } from "@/lib/library/store";
import { breaksOf, dishOf, doesntKeep, leftoversEaten, outlookFor, prepsFor, mustSuit, type CardRow, type Context, type MealRow } from "./board";
import { covers, dishFromCard, dishKey } from "./dish";
import { fillLunch } from "./fill";
import { withoutLeftOut } from "./left-out";
import { putCard } from "./put";
import { inTurn, loadContext, recordSwap, refreshAround, requireBoard, save, saveReplacement } from "./store";
import { signature } from "./swap";
import { typedKey, writeTyped } from "./typed-ask";
import { SLOT_LABELS, type AllowedBreak, type Dish, type Slot, type TypedBreak, type TypedDish, type TypedResult } from "./types";
import { dayName } from "./week";

const NOTE = "Written by AI from what you typed. Its amounts are estimates.";

/** A dish for a meal: a card already in the library, or one to add once everything is settled. */
interface Written {
  dish: Dish;
  cardId: number | null;
  card: TypedCard | null;
}

/** A card fit to stand for a typed dish. One on Check these waits for the user first, as in Swap. */
const whole = (card: CardRow) => card.aiRead && card.ingredients.length > 0 && !card.partial && !card.check;

type TypedCard = NewCard & Required<Pick<NewCard, "method" | "cookMinutes" | "course" | "servings" | "note" | "sourceLines">>;

const dishOfNew = (card: TypedCard) =>
  dishFromCard({ ...card, partial: false, aiRead: true, sourceUrl: null, sourceType: "manual" });

function writtenFrom(found: Extraction, text: string, slots: Slot[], ctx: Context): Written {
  const said = withoutLeftOut(text, ctx.people.map((person) => person.name));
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
    sourceLines: [said],
  } satisfies NewCard;
  const dish = dishOfNew(card);
  // The AI can leave out a food that was typed. A card that doesn't say it either can't stand in,
  // or the food would never be checked.
  const same = [...ctx.cards.values()].find((other) => {
    if (!whole(other)) return false;
    const known = dishFromCard(other);
    return signature(known) === signature(dish) && covers(known, said);
  });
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
    const next = writtenFrom(found[index], text, slots, ctx);
    // One dish worded two ways is one card, which keeps both wordings.
    const twin = [...written.values()].find((other) => other.card && next.card && signature(other.dish) === signature(next.dish));
    if (twin) {
      twin.card!.sourceLines.push(...next.card!.sourceLines);
      twin.card!.mealTypes = [...new Set([...twin.card!.mealTypes, ...next.card!.mealTypes])];
      twin.dish = dishOfNew(twin.card!);
    }
    written.set(key, twin ?? next);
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

/** Lunches left without leftovers, because the dinner typed in doesn't keep: a meal of their own, with no AI call. */
async function refillLunches(week: string, lost: readonly { lunch: number; dinner: string; cardId: number }[]): Promise<string[]> {
  if (!lost.length) return [];
  const ctx = await loadContext();
  const notes: string[] = [];
  for (const { lunch, dinner, cardId } of lost) {
    // Sunday's leftovers are the next week's lunch.
    const here = await requireBoard(week);
    const board = here.rows.some((row) => row.id === lunch) ? here : await requireBoard(addDays(week, 7));
    const row = board.rows.find((other) => other.id === lunch)!;
    // Anything but the dinner itself again.
    const cards = new Map([...ctx.cards].filter(([id]) => id !== cardId));
    await fillLunch(row, board, { ...ctx, cards }, false);
    await save([row]);
    const { dish } = outlookFor(row, board, ctx);
    const next = dish ? `is now ${dish.title}` : "needs a pick";
    notes.push(`${dinner} doesn't keep overnight, so ${dayName(row.date)}'s lunch ${next}.`);
  }
  return notes;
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

    for (const { row } of changes) {
      if (row.kind === "leftover") Object.assign(row, { kind: "idea", leftoverOf: null });
      row.fallback = false;
    }
    const breaks = changes.flatMap(({ row, key }): TypedBreak[] => {
      const { dish } = written.get(key)!;
      return breaksOf(dish, mustSuit(row, ctx), ctx, prepsFor(row, ctx)).map(({ person, rule, term }) => ({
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
      }));
    });
    const agreed = (item: TypedBreak) =>
      accepted.some((other) => other.meal === item.meal && other.person === item.person && other.rule === item.rule);
    if (!breaks.every(agreed)) return { status: "confirm", breaks };

    // Looking up new foods goes over the network, so it is done before anything is saved.
    const added = [...new Set(written.values())].filter((entry) => entry.card);
    const cards = await prepareCards(added.map((entry) => entry.card!));

    const lost: { lunch: number; dinner: string; cardId: number }[] = [];
    await atomic(async () => {
      const ids = await insertCards(cards);
      added.forEach((entry, index) => (entry.cardId = ids[index]));
      for (const { row, key, before, own, shown } of changes) {
        const { dish, cardId } = written.get(key)!;
        if (own) row.seen = [...new Set([...row.seen, dishKey(own, row.cardId)])];
        putCard(row, { id: cardId!, dish });
        row.allowed = breaks.filter((item) => item.meal === row.id).map(({ person, rule }) => ({ person, rule }));
        row.alternates = [];
        await saveReplacement(row);
        if (doesntKeep(written.get(key)!.card ?? ctx.cards.get(cardId!))) {
          for (const lunch of [...board.rows, ...(board.nextMonday ? [board.nextMonday] : [])]) {
            if (lunch.kind !== "leftover" || lunch.leftoverOf !== row.id || lunch.status !== "planned") continue;
            const empty = { kind: "idea", leftoverOf: null, fallback: true, portion: null, cardId: null, idea: null, source: null } as const;
            await save([Object.assign(lunch, empty)]);
            lost.push({ lunch: lunch.id, dinner: dish.title, cardId: cardId! });
          }
        }
        // Leftovers given a dish of their own weren't turned down.
        if (own && shown && before.cardId !== cardId) await recordSwap(row, before, shown);
      }
    });
    const notes = await refillLunches(week, lost);
    return { status: "saved", plan: await refreshAround(week), notes };
  });
