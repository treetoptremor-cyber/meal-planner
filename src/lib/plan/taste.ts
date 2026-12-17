// What the household has come to like, worked out from what it has done: meals cooked and how
// they were rated, meals swapped away from, meals skipped. No AI is involved. It only ranks
// dishes and leaves out ones marked "Not again"; nothing here makes a dish allowed. With no
// history every score is zero, so planning is the same as without it.
import { normalizeText } from "@/lib/cache/normalize";
import { addDays, daysBetween } from "@/lib/pantry/amounts";
import type { Board, Context } from "./board";
import { mainProtein } from "./foods";
import type { Dish, MealStatus, Rating, Slot } from "./types";

/** A lunch, dinner or breakfast that has been on a week, with a meal of its own. */
export interface PastMeal {
  id: number;
  date: string;
  slot: Slot;
  status: MealStatus;
  rating: Rating | null;
  cardId: number | null;
  dish: Dish;
}

/** A meal that was swapped away from. */
export interface SwappedAway {
  date: string;
  cardId: number | null;
  dish: Dish;
}

export interface History {
  meals: PastMeal[];
  swaps: SwappedAway[];
}

/** How much one event says about the dish itself, and about dishes like it. */
interface Weight {
  dish: number;
  alike: number;
}

const COOKED: Record<Rating | "unrated", Weight> = {
  loved: { dish: 3, alike: 3 },
  unrated: { dish: 1, alike: 1 },
  fine: { dish: 0.5, alike: 0.5 },
  // One dish that went badly shouldn't put the household off its whole cuisine.
  never: { dish: -4, alike: -1.5 },
};
const SWAPPED: Weight = { dish: -0.6, alike: -0.3 };
// Meals are skipped for all sorts of reasons that have nothing to do with the food.
const SKIPPED: Weight = { dish: -0.15, alike: 0 };

/** Something from this long ago counts half as much as something from today. */
const HALF_LIFE_DAYS = 120;
/** Added to the count behind an average, so one or two meals don't decide what is liked. */
const DOUBT = 3;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Styles and flavors looked for in a dish's title, summary and tags. */
const STYLES: [name: string, pattern: RegExp][] = [
  ["soups", /\b(soups?|chowder|bisque|pho|ramen)\b/],
  ["stews", /\b(stews?|chili|braised?|tagine)\b/],
  ["curries", /\b(curry|curries|masala|korma|dal|dhal)\b/],
  ["bowls", /\bbowls?\b/],
  ["salads", /\b(salads?|slaw)\b/],
  ["pasta", /\b(pasta|spaghetti|penne|lasagn[ae]|linguine|fettuccine|rigatoni|gnocchi)\b/],
  ["noodles", /\b(noodles?|lo mein|pad thai|udon|soba|ramen)\b/],
  ["stir-fries", /\b(stir[- ]?fry|stir[- ]?fried|stir[- ]?fries|fried rice)\b/],
  ["tacos and wraps", /\b(tacos?|burritos?|quesadillas?|fajitas?|enchiladas?|wraps?)\b/],
  ["sandwiches", /\b(sandwich(es)?|burgers?|panini|toasts?|melts?)\b/],
  ["roasts and traybakes", /\b(roast(ed)?|tray( ?bake)?|sheet[- ]pan)\b/],
  ["bakes and casseroles", /\b(casseroles?|gratin|baked)\b/],
  ["grilled", /\b(grill(ed)?|bbq|barbecue)\b/],
  ["spicy", /\b(spicy|chipotle|harissa|sriracha|jalape[nñ]o|gochujang|cajun)\b/],
  ["creamy", /\b(creamy|alfredo)\b/],
  ["smoky", /\b(smoky|smoked)\b/],
  ["lemony", /\b(lemony?|citrus)\b/],
  ["garlicky", /\b(garlic|garlicky)\b/],
  ["cheesy", /\b(cheesy|parmesan|cheddar)\b/],
];

function stylesOf(dish: Dish, tags: readonly string[]): string[] {
  const text = [dish.title, dish.summary, ...tags].join(" \n ").toLowerCase();
  return STYLES.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

type Kind = "cuisine" | "protein" | "style";

/** How far each kind of likeness can move a dish's score. */
const PULL: Record<Kind, { per: number; most: number }> = {
  cuisine: { per: 4, most: 6 },
  protein: { per: 2.5, most: 4 },
  style: { per: 2.5, most: 4 },
};
/** The same for the dish itself. */
const DISH_PULL = { per: 2.5, least: -10, most: 8 };

/**
 * Taken off a lunch or dinner that is, or was, on the plan this many days away. Within the first
 * two it is also left off a week's shortlist while there is enough else to choose from.
 */
const REST: { within: number; penalty: number }[] = [
  { within: 7, penalty: 40 },
  { within: 14, penalty: 25 },
  { within: 21, penalty: 12 },
];
const RESTING_DAYS = 14;

/** Cooked or rated meals before a week sets one dinner aside for something different. */
export const EXPLORE_AFTER = 6;
/** For a dish never planned before, in the slot for something different. */
const NOVEL_BONUS = 15;

const titleKey = (title: string) => `title:${normalizeText(title)}`;
const keysOf = (dish: Dish, cardId: number | null) => [
  ...(cardId === null ? [] : [`card:${cardId}`]),
  titleKey(dish.title),
];

interface DishRecord {
  title: string;
  score: number;
  cooked: number;
  /** The latest rating it was given, and when. */
  rating: Rating | null;
  ratedOn: string;
  ratedId: number;
  /** The days outside this week it is on the plan as a lunch or dinner, not skipped. */
  planned: string[];
}

/** What the AI is told about the household's taste. */
export interface TasteSummary {
  enjoys?: string[];
  less_keen_on?: string[];
}

export class TasteModel {
  private dishes = new Map<string, DishRecord>();
  private alike = new Map<string, { sum: number; count: number }>();
  /** Cooked or rated meals on record. */
  private cooked = 0;

  constructor(
    history: History,
    private week: string,
    private cards: Context["cards"],
  ) {
    const end = addDays(week, 6);
    for (const meal of history.meals) {
      const weight = meal.status === "cooked" ? COOKED[meal.rating ?? "unrated"] : meal.status === "skipped" ? SKIPPED : null;
      if (meal.status === "cooked") this.cooked += 1;
      const records = this.recordsFor(meal.dish, meal.cardId);
      for (const record of records) {
        const outside = meal.date < week || meal.date > end;
        if (outside && meal.slot !== "breakfast" && meal.status !== "skipped") record.planned.push(meal.date);
        if (meal.status === "cooked") record.cooked += 1;
        const newer = meal.date > record.ratedOn || (meal.date === record.ratedOn && meal.id > record.ratedId);
        if (meal.status === "cooked" && meal.rating && newer) {
          Object.assign(record, { rating: meal.rating, ratedOn: meal.date, ratedId: meal.id });
        }
      }
      if (weight) this.count(meal.dish, meal.cardId, meal.date, weight);
    }
    for (const swap of history.swaps) this.count(swap.dish, swap.cardId, swap.date, SWAPPED);
  }

  private recordsFor(dish: Dish, cardId: number | null): DishRecord[] {
    return keysOf(dish, cardId).map((key) => {
      let record = this.dishes.get(key);
      if (!record) {
        record = { title: dish.title, score: 0, cooked: 0, rating: null, ratedOn: "", ratedId: 0, planned: [] };
        this.dishes.set(key, record);
      }
      return record;
    });
  }

  private find(dish: Dish, cardId: number | null): DishRecord | undefined {
    for (const key of keysOf(dish, cardId)) {
      const record = this.dishes.get(key);
      if (record) return record;
    }
    return undefined;
  }

  private features(dish: Dish, cardId: number | null): [Kind, string][] {
    const cuisine = dish.cuisine?.trim();
    const protein = mainProtein(dish.ingredients);
    const tags = (cardId === null ? undefined : this.cards.get(cardId)?.tags) ?? [];
    return [
      ...(cuisine ? [["cuisine", cuisine] as [Kind, string]] : []),
      ...(protein ? [["protein", protein] as [Kind, string]] : []),
      ...stylesOf(dish, tags).map((style): [Kind, string] => ["style", style]),
    ];
  }

  private count(dish: Dish, cardId: number | null, date: string, weight: Weight): void {
    const fade = 0.5 ** (Math.max(0, daysBetween(date, this.week)) / HALF_LIFE_DAYS);
    for (const record of this.recordsFor(dish, cardId)) record.score += weight.dish * fade;
    if (!weight.alike) return;
    for (const [kind, value] of this.features(dish, cardId)) {
      const key = `${kind}:${value.toLowerCase()}`;
      const found = this.alike.get(key) ?? { sum: 0, count: 0 };
      this.alike.set(key, { sum: found.sum + weight.alike * fade, count: found.count + fade });
    }
  }

  private pullOf(kind: Kind, value: string): number {
    const found = this.alike.get(`${kind}:${value.toLowerCase()}`);
    if (!found) return 0;
    const { per, most } = PULL[kind];
    return clamp((found.sum / (found.count + DOUBT)) * per, -most, most);
  }

  /** How much better or worse than otherwise this dish should rank, for what has been learned. */
  liking(dish: Dish, cardId: number | null): number {
    if (!this.dishes.size) return 0;
    const own = this.find(dish, cardId);
    let total = own ? clamp(own.score * DISH_PULL.per, DISH_PULL.least, DISH_PULL.most) : 0;
    const styles: number[] = [];
    for (const [kind, value] of this.features(dish, cardId)) {
      if (kind === "style") styles.push(this.pullOf(kind, value));
      else total += this.pullOf(kind, value);
    }
    if (styles.length) total += styles.reduce((sum, value) => sum + value, 0) / styles.length;
    return total;
  }

  /** True when the last word on this dish was "Not again". */
  rejected(dish: Dish, cardId: number | null): boolean {
    return this.find(dish, cardId)?.rating === "never";
  }

  /** The titles of dishes marked "Not again", for the AI not to write. */
  rejectedTitles(): string[] {
    return [...this.dishes].flatMap(([key, record]) =>
      key.startsWith("title:") && record.rating === "never" ? [record.title] : [],
    );
  }

  /** How many days from `date` the nearest other week's lunch or dinner of this dish is. */
  private daysAway(dish: Dish, cardId: number | null, date: string): number {
    const dates = this.find(dish, cardId)?.planned ?? [];
    return Math.min(Infinity, ...dates.map((other) => Math.abs(daysBetween(other, date))));
  }

  /** What to take off a lunch or dinner on `date` for having had the dish lately. */
  restPenalty(dish: Dish, cardId: number | null, date: string): number {
    const days = this.daysAway(dish, cardId, date);
    return REST.find((step) => days <= step.within)?.penalty ?? 0;
  }

  resting(dish: Dish, cardId: number | null, date: string): boolean {
    return this.daysAway(dish, cardId, date) <= RESTING_DAYS;
  }

  /** True once there is enough history for "something different" to mean anything. */
  get canExplore(): boolean {
    return this.cooked >= EXPLORE_AFTER;
  }

  novelty(dish: Dish, cardId: number | null): number {
    return this.find(dish, cardId) ? 0 : NOVEL_BONUS;
  }

  /** A few words on a saved recipe's history, for the AI. */
  note(dish: Dish, cardId: number | null, date: string): string | null {
    const record = this.find(dish, cardId);
    if (!record) return null;
    const days = this.daysAway(dish, cardId, date);
    const words = [
      record.rating === "loved" ? "loved" : record.cooked >= 3 ? "cooked often" : null,
      days <= 7 ? "had within a week" : days <= 21 ? "had within three weeks" : null,
    ].filter(Boolean);
    return words.length ? words.join(", ") : null;
  }

  /** The clearest likes and dislikes, in words. Null until something stands out. */
  summary(): TasteSummary | null {
    const ranked = [...this.alike]
      .map(([key, { sum, count }]) => ({ name: key.slice(key.indexOf(":") + 1), average: sum / (count + DOUBT) }))
      .sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));
    const enjoys = ranked.filter((entry) => entry.average >= 0.4).map((entry) => entry.name);
    const less = ranked
      .filter((entry) => entry.average <= -0.2)
      .reverse()
      .map((entry) => entry.name);
    if (!enjoys.length && !less.length) return null;
    return {
      ...(enjoys.length > 0 && { enjoys: [...new Set(enjoys)].slice(0, 6) }),
      ...(less.length > 0 && { less_keen_on: [...new Set(less)].slice(0, 4) }),
    };
  }
}

const models = new WeakMap<History, Map<string, TasteModel>>();
const NO_HISTORY: History = { meals: [], swaps: [] };

/** The household's taste as it bears on this week. */
export function tasteModel(board: Pick<Board, "week">, ctx: Context): TasteModel {
  const history = ctx.history ?? NO_HISTORY;
  let weeks = models.get(history);
  if (!weeks) {
    weeks = new Map();
    models.set(history, weeks);
  }
  let model = weeks.get(board.week);
  if (!model) {
    model = new TasteModel(history, board.week, ctx.cards);
    weeks.set(board.week, model);
  }
  return model;
}
