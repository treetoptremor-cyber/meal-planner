import { currentUserId } from "@/lib/auth/current-user";
// Who eats what in a week, how many servings that makes, and what may be shown. These are
// the rules of plan §4 phase 5, over rows held in memory.
import type { libraryCards, planMeals } from "@/lib/db/schema";
import { findViolations } from "@/lib/household/match";
import { hardRulesForEaters } from "@/lib/household/rules";
import type { HardRule, Person, Settings } from "@/lib/household/types";
import { DOESNT_KEEP, hasTag } from "@/lib/library/recipe";
import { addDays } from "@/lib/pantry/amounts";
import type { PantryItem } from "@/lib/pantry/types";
import { emptyBook, settled, type PrepBook } from "@/lib/prep/book";
import type { Planned } from "@/lib/prep/week";
import { checkedTexts, dishFromCard, insideDish, isSafe } from "./dish";
import { factorOf } from "./portion";
import type { History } from "./taste";
import type { AllowedBreak, Dish, MealKind, MealSource, Slot } from "./types";
import { dayName } from "./week";

export type MealRow = typeof planMeals.$inferSelect;
export type CardRow = typeof libraryCards.$inferSelect;

export interface Context {
  people: Person[];
  settings: Settings;
  cards: Map<number, CardRow>;
  /** Sorted by use-by date. */
  pantry: PantryItem[];
  /** What prepped food is made of, which hard rules follow. */
  preps: PrepBook;
  /** Batches planned and not yet made. */
  planned: Planned[];
  /** Grams one person gets in a lunch bowl, by template name, where the user has set them. */
  bowlGrams?: ReadonlyMap<string, number>;
  /** Past meals, ratings and swaps, which taste is learned from. */
  history?: History;
}

export interface Board {
  /** The Monday. */
  week: string;
  /** This week's meals, in day order: breakfast, lunch, dinner. A week planned before breakfasts has 14. */
  rows: MealRow[];
  /** Last week's Sunday dinner, if that week is planned. */
  previousSunday: MealRow | null;
  /** Next week's Monday lunch, if that week is planned. */
  nextMonday: MealRow | null;
  /** Batches the user chose not to plan the week around. */
  leftOut?: number[];
  /** While choosing meals: the phone's date. */
  today?: string;
  /** While choosing meals: the dinner set aside for something different, by row id. */
  explore?: number;
}

/** An empty meal not yet saved. Its negative id lets a lunch point at its dinner. */
export const blankRow = (
  id: number,
  date: string,
  slot: Slot,
  kind: MealKind,
  leftoverOf: number | null = null,
): MealRow => ({
  id,
  userId: currentUserId(),
  planId: 0,
  date,
  slot,
  kind,
  leftoverOf,
  fallback: false,
  cardId: null,
  idea: null,
  source: null,
  attendees: null,
  guests: 0,
  servings: 0,
  locked: false,
  status: "planned",
  rating: null,
  macrosPerServing: null,
  portion: null,
  alternates: [],
  seen: [],
  asks: 0,
  prepContents: [],
  altCards: [],
  lunchPicks: [],
  allowed: [],
});

const everyRow = (board: Board) =>
  [board.previousSunday, ...board.rows, board.nextMonday].filter((row): row is MealRow => row !== null);

export const findRow = (board: Board, id: number | null) => everyRow(board).find((row) => row.id === id) ?? null;

/** The people eating, from the current household. Someone removed is no longer counted. */
export function eatersOf(row: MealRow, people: readonly Person[]): number[] {
  const everyone = people.map((person) => person.id);
  if (!row.attendees) return everyone;
  const still = everyone.filter((id) => row.attendees!.includes(id));
  // A meal can't be left with nobody because the people chosen for it were removed.
  return still.length || row.guests ? still : everyone;
}

/** How many servings this meal's own eaters and guests need. */
export const portions = (row: MealRow, ctx: Context) => eatersOf(row, ctx.people).length + row.guests;

/** The lunches made from this dinner's leftovers. */
const lunchesFrom = (dinner: MealRow, board: Board) =>
  everyRow(board).filter((row) => row.kind === "leftover" && row.leftoverOf === dinner.id);

/** A meal whose leftovers someone has eaten was made, whether or not it was marked cooked. */
export const leftoversEaten = (dinner: MealRow, board: Board) =>
  lunchesFrom(dinner, board).some((lunch) => lunch.status === "eaten");

/** True for a Sunday dinner whose next Monday isn't planned yet but is expected to use it. */
export const awaitsNextWeek = (row: MealRow, board: Board, ctx: Context) =>
  row.slot === "dinner" && row.date === addDays(board.week, 6) && !board.nextMonday && ctx.settings.leftoversDefault;

/** Food that has been made. What it was made under no longer changes. */
export const isMade = (status: string) => ["cooked", "made", "eaten"].includes(status);

/**
 * Everyone a meal must be safe for: the whole household, whoever is eating it, because a household
 * shares every member's restrictions. A meal already made is only checked for those who ate it.
 */
export const mustSuit = (row: MealRow, ctx: Context): number[] =>
  isMade(row.status) ? eatersOf(row, ctx.people) : ctx.people.map((person) => person.id);

export const rulesFor = (row: MealRow, ctx: Context): HardRule[] => hardRulesForEaters(ctx.people, mustSuit(row, ctx));

/** The card of a dish that is poor as leftovers. */
export const doesntKeep = (card: Pick<CardRow, "tags"> | null | undefined) => !!card && hasTag(card.tags, DOESNT_KEEP);

export const cardOf = (row: MealRow, ctx: Context) => (row.cardId === null ? undefined : ctx.cards.get(row.cardId));

/** Servings to cook. A dinner that has been cooked keeps what it was cooked with. */
export function servingsOf(row: MealRow, board: Board, ctx: Context): number {
  if (row.status !== "planned") return row.servings;
  if (row.slot !== "dinner") return portions(row, ctx);
  // A skipped lunch is not cooked for.
  const leftovers = lunchesFrom(row, board)
    .filter((lunch) => lunch.status !== "skipped")
    .reduce((sum, lunch) => sum + portions(lunch, ctx), 0);
  return portions(row, ctx) + leftovers + (awaitsNextWeek(row, board, ctx) && !doesntKeep(cardOf(row, ctx)) ? ctx.people.length : 0);
}

/**
 * The meal's own dish: the library card as it is now, else the copy kept with the plan. Once
 * cooked, it also says what was inside the prepped food that went into it.
 */
export function dishOf(row: MealRow, ctx: Context): Dish | null {
  const card = row.cardId === null ? undefined : ctx.cards.get(row.cardId);
  const dish = row.portion?.cookedDish ?? (card ? dishFromCard(card) : row.idea);
  return dish && row.prepContents.length ? { ...dish, extra: [...dish.extra, ...row.prepContents] } : dish;
}

/** Which prepped food counts for a meal: for one already cooked, no longer what is in stock. */
export const prepsFor = (row: MealRow, ctx: Context): PrepBook =>
  row.status === "cooked" ? settled(ctx.preps) : ctx.preps;

export type Outlook =
  | { dish: Dish; source: MealSource; problem: null }
  | { dish: null; source: null; problem: string };

const hidden = (problem: string): Outlook => ({ dish: null, source: null, problem });

/** Why a dish is hidden: for whom, and whether only because of prepped food it would use. */
function whyHidden(dish: Dish, who: string, ids: readonly number[], ctx: Context): string {
  const onItsOwn = isSafe(dish, hardRulesForEaters(ctx.people, ids), emptyBook());
  return onItsOwn ? `would use prepped food that isn't safe for ${who}` : `isn't safe for ${who}`;
}

/** The household without the rules the user accepted breaking for one meal. Everyone else's still count. */
export const peopleAllowing = (people: readonly Person[], allowed: readonly AllowedBreak[]): readonly Person[] =>
  allowed.length
    ? people.map((person) => ({
        ...person,
        hardRules: person.hardRules.filter(
          (rule) => !allowed.some((entry) => entry.person === person.id && entry.rule === rule.key),
        ),
      }))
    : people;

/** Every rule of these people that the dish breaks, each with the word that broke it. */
export const breaksOf = (dish: Dish, ids: readonly number[], ctx: Context, preps: PrepBook) => {
  const texts = [...checkedTexts(dish), ...insideDish(dish, preps)];
  return ctx.people
    .filter((person) => ids.includes(person.id))
    .flatMap((person) => findViolations(texts, person.hardRules).map(({ rule, term }) => ({ person, rule, term })));
};

/** "Ana and Bo": those among `ids` whose own rules the dish breaks. */
export function unsafeFor(
  dish: Dish,
  ids: readonly number[],
  ctx: Context,
  preps: PrepBook,
  allowed: readonly AllowedBreak[] = [],
): string | null {
  const people = peopleAllowing(ctx.people, allowed);
  if (isSafe(dish, hardRulesForEaters(people, ids), preps)) return null;
  const names = people
    .filter((person) => ids.includes(person.id) && !isSafe(dish, person.hardRules, preps))
    .map((person) => person.name);
  return names.join(" and ") || "everyone in the household";
}

/**
 * What may be shown for a meal. This is the gate every meal passes on its way to the screen:
 * a dish that breaks a rule of someone it is for never leaves the server (plan §3.2), even
 * if it was fine when it was planned. The one exception is a dish the user typed in and chose
 * to plan anyway: exactly the rules they accepted, for the people they accepted them for.
 */
export function outlookFor(row: MealRow, board: Board, ctx: Context): Outlook {
  if (row.kind === "leftover") {
    const dinner = findRow(board, row.leftoverOf);
    if (!dinner) return hidden("There's no dinner to take leftovers from. Switch this lunch to its own idea.");
    if (dinner.status === "skipped") return hidden("That dinner was skipped. Switch this lunch to its own idea.");
    const from = outlookFor(dinner, board, ctx);
    if (!from.dish) return hidden(`Waiting for a pick for ${dayName(dinner.date)} dinner.`);
    const dish = row.portion?.cookedDish ?? from.dish;
    const who = unsafeFor(dish, mustSuit(row, ctx), ctx, prepsFor(dinner, ctx), dinner.allowed);
    if (who) {
      const why = whyHidden(dish, who, mustSuit(row, ctx), ctx);
      return hidden(`${dayName(dinner.date)}'s dinner ${why}. Switch this lunch to its own idea.`);
    }
    return { ...from, dish };
  }
  const dish = dishOf(row, ctx);
  if (!dish) return hidden("Needs a pick.");
  const eaters = mustSuit(row, ctx);
  const who = unsafeFor(dish, eaters, ctx, prepsFor(row, ctx), row.allowed);
  if (who) return hidden(`Needs a pick. The planned meal ${whyHidden(dish, who, eaters, ctx)}.`);
  return { dish, source: row.source ?? "ai", problem: null };
}

/** How many base servings the ingredients must cover. Reserved lunches use the dinner's
 * scale unless a separate portion has been specified for that lunch. */
export function recipeServings(row: MealRow, board: Board, ctx: Context): number {
  if (row.portion?.cookedServings !== undefined) return row.portion.cookedServings;
  const scale = factorOf(row.portion?.planned);
  let total = servingsOf(row, board, ctx) * scale;
  if (row.slot === "dinner" && row.status === "planned") {
    for (const lunch of lunchesFrom(row, board)) {
      if (lunch.status !== "skipped" && lunch.portion?.planned) {
        total += portions(lunch, ctx) * (factorOf(lunch.portion.planned) - scale);
      }
    }
  }
  return total;
}
