// A lunch of its own (plan §4 phase 11): the AI's stored picks for it, then a prep bowl, then a
// quick library recipe. Only when none of those fits is the AI asked to write one.
import type { CardRow } from "./board";
import type { Board, Context, MealRow } from "./board";
import { bowlKey, bowlsFor } from "./bowl";
import { dishFromCard, dishKey } from "./dish";
import { putCard, putPrep } from "./put";
import { decided, forLunch, forThisLunch, packedOn, packsWell, rankFor, type Fits } from "./shortlist";
import type { Dish, LunchPick } from "./types";

export type LunchChoice =
  | { pick: "bowl"; dish: Dish; packs: true }
  | { pick: number; dish: Dish; packs: boolean };

const PICKS_KEPT = 3;

/** Library cards other meals of this week have. Dinners count more against a card than lunches. */
function usedCards(row: MealRow, board: Board, ctx: Context) {
  const dinners = new Set<number>();
  const lunches = new Set<number>();
  for (const meal of decided(board, ctx, new Set([row]))) {
    if (meal.row.cardId === null) continue;
    (meal.row.slot === "dinner" ? dinners : lunches).add(meal.row.cardId);
  }
  return { dinners, lunches };
}

/**
 * Everything that could be this lunch without asking the AI, best first. `picks` are the stored
 * ranked picks, which come first; after them come a bowl and then quick cards by score, ones
 * the week doesn't have yet before ones it does. On a packed day a card has to pack well.
 * With `bowlFirst`, a bowl the picks say nothing about comes before them: preps made or added
 * to the week after it was planned were never on offer when the picks were made.
 */
export function lunchChoices(
  row: MealRow,
  board: Board,
  ctx: Context,
  fits: Fits,
  picks: readonly LunchPick[] = row.lunchPicks,
  cards: readonly CardRow[] = [...ctx.cards.values()].filter((card) => forThisLunch(card, row)),
  { bowlFirst = false }: { bowlFirst?: boolean } = {},
): LunchChoice[] {
  const packed = packedOn(row.date, ctx);
  const used = usedCards(row, board, ctx);
  const bowls = bowlsFor(row, board, ctx);
  const choices: LunchChoice[] = [];
  const add = (choice: LunchChoice) => {
    const same = (other: LunchChoice) =>
      choice.pick === "bowl" ? other.pick === "bowl" && bowlKey(other.dish) === bowlKey(choice.dish) : other.pick === choice.pick;
    if (!choices.some(same)) choices.push(choice);
  };
  const card = (id: number, packs: boolean) => {
    const found = ctx.cards.get(id);
    if (found && fits(found, row) && (!packed || packs)) add({ pick: id, dish: dishFromCard(found), packs });
  };

  if (bowlFirst && bowls[0] && !picks.some((pick) => pick.pick === "bowl")) add({ pick: "bowl", dish: bowls[0], packs: true });
  for (const pick of picks) {
    if (pick.pick === "bowl") {
      if (bowls[0]) add({ pick: "bowl", dish: bowls[0], packs: true });
    } else if (!used.dinners.has(pick.pick) && !used.lunches.has(pick.pick)) {
      card(pick.pick, pick.packs);
    }
  }
  for (const dish of bowls) add({ pick: "bowl", dish, packs: true });
  const ranked = rankFor(row, cards, board, ctx, fits);
  // What a stored pick says about packing stands; a tag only speaks for cards with no pick.
  const verdicts = new Map(picks.flatMap((pick) => (pick.pick === "bowl" ? [] : [[pick.pick, pick.packs] as const])));
  // Quick recipes first. A card already on the week is a last resort, and one that is a dinner
  // the very last.
  const rank = (card: CardRow) => (used.dinners.has(card.id) ? 4 : used.lunches.has(card.id) ? 2 : 0) + (forLunch(card) ? 0 : 1);
  for (const entry of [...ranked].sort((a, b) => rank(a.card) - rank(b.card))) {
    card(entry.card.id, verdicts.get(entry.card.id) ?? packsWell(entry.card));
  }
  // A stored pick that was skipped only for being on the week already can still be used.
  for (const pick of picks) if (pick.pick !== "bowl") card(pick.pick, pick.packs);
  return choices;
}

/** How a choice is told apart from what a slot has already shown. */
export const choiceKey = (choice: LunchChoice) => dishKey(choice.dish, choice.pick === "bowl" ? null : choice.pick);

export function placeLunch(row: MealRow, choice: LunchChoice): void {
  if (choice.pick === "bowl") putPrep(row, choice.dish);
  else putCard(row, { id: choice.pick, dish: choice.dish });
}

/**
 * The picks to keep with a lunch, for whenever it is or becomes a meal of its own: the AI's
 * choices that stand up, then code's, three in all.
 */
export function picksFor(
  row: MealRow,
  board: Board,
  ctx: Context,
  fits: Fits,
  answered: readonly LunchPick[],
  cards: readonly CardRow[],
): LunchPick[] {
  const picks: LunchPick[] = [];
  const add = (pick: LunchPick) => {
    if (picks.length < PICKS_KEPT && !picks.some((other) => other.pick === pick.pick)) picks.push(pick);
  };
  const listed = new Set(cards.map((card) => card.id));
  for (const pick of answered) {
    if (pick.pick === "bowl") {
      if (bowlsFor(row, board, ctx).length) add({ pick: "bowl", packs: true });
    } else {
      const card = ctx.cards.get(pick.pick);
      if (card && listed.has(card.id) && fits(card, row)) add({ pick: pick.pick, packs: pick.packs });
    }
  }
  if (bowlsFor(row, board, ctx).length) add({ pick: "bowl", packs: true });
  for (const { card } of rankFor(row, cards, board, ctx, fits)) add({ pick: card.id, packs: packsWell(card) });
  return picks;
}
