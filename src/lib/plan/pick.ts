// Choosing meals in code: scoring dishes, picking dinners from the library for a whole
// week at once, and reordering days. Pure functions; safety is decided by the caller,
// which only ever offers dishes that are allowed in a slot.
import { mentions } from "@/lib/household/match";
import { STARTER_TERMS } from "@/lib/household/starter-terms";
import type { Preferences } from "@/lib/household/types";
import { daysBetween } from "@/lib/pantry/amounts";
import type { MadeFrom } from "@/lib/prep/types";
import { addDays } from "@/lib/pantry/amounts";
import { keysOf } from "./cover";
import { checkedTexts } from "./dish";
import { mainProtein, matchKey } from "./foods";
import type { Dish } from "./types";

/** Foods with the earliest use-by dates must be on the table by Wednesday. */
export const URGENT_COUNT = 3;
export const URGENT_DAYS = 3;

export interface PantryUse {
  /** Food key -> days from the start of the week to its use-by date (null: no date). */
  stock: Map<string, number | null>;
  /** The food keys to use by Wednesday. */
  urgent: Set<string>;
}

export function pantryUse(
  items: readonly { name: string; kind: string; status: string; useBy: string | null; madeFrom?: MadeFrom | null }[],
  weekStart: string,
): PantryUse {
  const stock = new Map<string, number | null>();
  const urgent = new Set<string>();
  // The list arrives sorted by use-by date, earliest first.
  for (const item of items) {
    // A ferment still working this week is no use to it.
    const ready = item.madeFrom?.readyOn;
    if (item.status === "out" || (ready && ready > addDays(weekStart, 6))) continue;
    // Prepped food counts for every food it stands in for, and as one to use up.
    const keys = keysOf(item);
    for (const key of keys) if (!stock.has(key)) stock.set(key, item.useBy ? daysBetween(weekStart, item.useBy) : null);
    const early = !ready || ready < addDays(weekStart, URGENT_DAYS);
    if (item.kind === "tracked" && item.useBy && early && urgent.size < URGENT_COUNT) urgent.add(keys[0]);
  }
  return { stock, urgent };
}

export const foodsOf = (dish: Dish): Set<string> => new Set(dish.ingredients.map((item) => matchKey(item.name)));

export interface Taste {
  preferences: Preferences[];
  maxMinutes: number;
}

const DIETS: [RegExp, string][] = [
  [/\bvegan\b/i, "vegan"],
  [/\bvegetarian\b/i, "vegetarian"],
  [/\bpesc[ae]tarian\b/i, "pescatarian"],
];

const overTime = (dish: Dish, maxMinutes: number) => Math.max(0, (dish.cookMinutes ?? 0) - maxMinutes);

/** How good a dish is for one slot, apart from variety and urgent foods. */
export function scoreDish(dish: Dish, taste: Taste, pantry: PantryUse): number {
  const foods = [...foodsOf(dish)];
  const stocked = foods.filter((food) => pantry.stock.has(food));
  let score = foods.length ? (20 * stocked.length) / foods.length : 0;
  for (const food of stocked) {
    const days = pantry.stock.get(food);
    // The sooner it goes off, the more it is worth using.
    if (days !== null && days !== undefined) score += (6 * Math.max(0, 14 - Math.max(0, days))) / 14;
  }

  const texts = checkedTexts(dish);
  const cuisine = dish.cuisine?.toLowerCase() ?? "";
  for (const { cuisines, dislikes, diet } of taste.preferences) {
    if (cuisine && cuisines.some((liked) => liked.toLowerCase() === cuisine)) score += 5 / taste.preferences.length;
    if (dislikes.length && mentions(texts, dislikes.map((food) => food.toLowerCase()))) score -= 25;
    const soft = DIETS.find(([pattern]) => pattern.test(diet))?.[1];
    if (soft && !mentions(texts, STARTER_TERMS[soft], soft)) score += 8 / taste.preferences.length;
  }

  if (dish.cookMinutes === null) score -= 2;
  else if (overTime(dish, taste.maxMinutes)) score -= 20 + overTime(dish, taste.maxMinutes) / 10;
  return score;
}

export interface Shape {
  protein: string | null;
  cuisine: string | null;
}

export const shapeOf = (dish: Dish): Shape => ({
  protein: mainProtein(dish.ingredients),
  cuisine: dish.cuisine?.trim().toLowerCase() || null,
});

/** How many of main protein and cuisine two dinners in a row share. */
export const repeats = (a: Shape | null, b: Shape | null) =>
  a && b ? Number(a.protein !== null && a.protein === b.protein) + Number(a.cuisine !== null && a.cuisine === b.cuisine) : 0;

export interface Candidate {
  id: number;
  dish: Dish;
}

export interface DinnerSlot {
  /** 0 for Monday. */
  day: number;
  /** Library dishes allowed here, each with its score for this day. */
  options: {
    candidate: Candidate;
    score: number;
    /** The preps waiting for a meal that this dish would use on this day, by number. */
    covers?: number[];
  }[];
}

const BEAM = 120;

interface State {
  picks: (number | null)[];
  used: Set<number>;
  covered: Set<string>;
  earlyGap: boolean;
  repeats: number;
  score: number;
  filled: number;
  last: Shape | null;
  /** Preps used so far. */
  preps: Set<number>;
}

/**
 * Picks library dinners for the open days, looking at the week as a whole. In order of
 * importance: get as many preps as the cards can used while they can be eaten, fill as many
 * days as possible from the library, get the urgent foods used by
 * Wednesday (a day left for the AI can still use them), avoid back-to-back repeats, then score.
 * Returns one card id (or null) per slot.
 */
export function pickDinners(
  slots: readonly DinnerSlot[],
  /** Dinners already decided, by day; day -1 is last week's Sunday. */
  fixed: Map<number, Dish>,
  pantry: PantryUse,
  taken: ReadonlySet<number>,
  /** How many preps are waiting for a meal. */
  preps = 0,
): (number | null)[] {
  const bySlot = new Map(slots.map((slot, index) => [slot.day, index]));
  const shapes = new Map<number, Shape>();
  const uses = new Map<number, string[]>();
  for (const slot of slots) {
    for (const { candidate } of slot.options) {
      if (shapes.has(candidate.id)) continue;
      shapes.set(candidate.id, shapeOf(candidate.dish));
      uses.set(candidate.id, [...foodsOf(candidate.dish)].filter((food) => pantry.urgent.has(food)));
    }
  }
  const fixedShape = (day: number) => {
    const dish = fixed.get(day);
    return dish ? shapeOf(dish) : null;
  };
  const alreadyCovered = new Set(
    [...fixed].filter(([day]) => day >= 0 && day < URGENT_DAYS).flatMap(([, dish]) => [...foodsOf(dish)]),
  );
  const available = new Set(shapes.keys());
  for (const id of taken) available.delete(id);

  let states: State[] = [
    {
      picks: slots.map(() => null),
      used: new Set(taken),
      covered: new Set([...pantry.urgent].filter((food) => alreadyCovered.has(food))),
      earlyGap: false,
      repeats: 0,
      score: 0,
      filled: 0,
      last: fixedShape(-1),
      preps: new Set(),
    },
  ];

  /** The preps a card uses, or one on a later day still could. */
  const prepValue = (state: State, day: number) => {
    let total = 0;
    for (let prep = 0; prep < preps; prep++) {
      const stillCan = slots.some(
        (slot) =>
          slot.day > day &&
          slot.options.some((option) => option.covers?.includes(prep) && !state.used.has(option.candidate.id)),
      );
      if (state.preps.has(prep) || stillCan) total += 1;
    }
    return total;
  };

  for (let day = 0; day < 7; day++) {
    const index = bySlot.get(day);
    if (index === undefined) {
      const shape = fixedShape(day);
      states = states.map((state) => ({ ...state, repeats: state.repeats + repeats(state.last, shape), last: shape }));
      continue;
    }
    const slotsLeft = slots.filter((slot) => slot.day > day).length;
    const next: State[] = [];
    for (const state of states) {
      next.push({ ...state, earlyGap: state.earlyGap || day < URGENT_DAYS, last: null });
      for (const { candidate, score, covers } of slots[index].options) {
        if (state.used.has(candidate.id)) continue;
        const shape = shapes.get(candidate.id)!;
        const picks = [...state.picks];
        picks[index] = candidate.id;
        next.push({
          picks,
          used: new Set(state.used).add(candidate.id),
          covered: day < URGENT_DAYS ? new Set([...state.covered, ...uses.get(candidate.id)!]) : state.covered,
          earlyGap: state.earlyGap,
          repeats: state.repeats + repeats(state.last, shape),
          score: state.score + score,
          filled: state.filled + 1,
          last: shape,
          preps: covers?.length ? new Set([...state.preps, ...covers]) : state.preps,
        });
      }
    }
    const value = (state: State) => {
      // The most days this choice could still fill, so early gaps aren't dropped too soon.
      const left = available.size - state.filled;
      const reachable = state.filled + Math.min(slotsLeft, left);
      const covered = state.earlyGap ? pantry.urgent.size : state.covered.size;
      return prepValue(state, day) * 1e9 + reachable * 1e8 + covered * 1e6 - state.repeats * 1e4 + state.score;
    };
    states = next
      .map((state) => ({ state, value: value(state) }))
      .sort((a, b) => b.value - a.value)
      .slice(0, BEAM)
      .map((entry) => entry.state);
  }
  return states[0].picks;
}

export interface Placement {
  /** 0 for Monday. */
  day: number;
  dish: Dish | null;
  maxMinutes: number;
  /** False for locked or cooked dinners. */
  movable: boolean;
}

/**
 * Pairs of days worth swapping so urgent foods come early and nothing repeats back to back.
 * `allowed(from, to)` says whether the dish now at `from` may be served at `to`.
 * Returns the swaps to make, in order.
 */
export function reorderDays(
  week: Placement[],
  previous: Dish | null,
  urgent: ReadonlySet<string>,
  allowed: (from: number, to: number) => boolean,
  /** More to weigh, such as preps used in time. */
  extra: (dishes: (Dish | null)[]) => number = () => 0,
): [number, number][] {
  // `order[day]` is the index of the dish now served that day.
  const order = week.map((_, index) => index);
  const value = () => {
    const dishes = week.map((_, index) => week[order[index]].dish);
    const early = new Set(dishes.slice(0, URGENT_DAYS).flatMap((dish) => (dish ? [...foodsOf(dish)] : [])));
    let total = [...urgent].filter((food) => early.has(food)).length * 1000 + extra(dishes);
    dishes.forEach((dish, day) => {
      const before = day ? dishes[day - 1] : previous;
      total -= repeats(before ? shapeOf(before) : null, dish ? shapeOf(dish) : null) * 100;
      if (dish) total -= overTime(dish, week[day].maxMinutes) / 10;
    });
    return total;
  };

  const swaps: [number, number][] = [];
  let best = value();
  for (let round = 0; round < week.length * 2; round++) {
    let found: [number, number] | null = null;
    for (let a = 0; a < week.length; a++) {
      for (let b = a + 1; b < week.length; b++) {
        if (!week[a].movable || !week[b].movable) continue;
        if (!allowed(order[a], b) || !allowed(order[b], a)) continue;
        [order[a], order[b]] = [order[b], order[a]];
        const next = value();
        if (next > best + 0.001) {
          best = next;
          found = [a, b];
        }
        [order[a], order[b]] = [order[b], order[a]];
      }
    }
    if (!found) break;
    const [a, b] = found;
    [order[a], order[b]] = [order[b], order[a]];
    swaps.push(found);
  }
  return swaps;
}
