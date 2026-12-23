// Build one server-side ranking for both the sheet and commit. Exclusions deliberately
// carry no choice key, ingredients, links or other recipe details to the browser.
import { currentUserId, isOwner } from "@/lib/auth/current-user";
import { paintingPair, type PaintingPair } from "@/lib/art";
import { normalizeText } from "@/lib/cache/normalize";
import { findViolations } from "@/lib/household/match";
import { addDays } from "@/lib/pantry/amounts";
import { dishOf, doesntKeep, portions, rulesFor, type Board, type CardRow, type Context, type MealRow } from "./board";
import { bowlKey, bowlsFor } from "./bowl";
import { breakfastPreps, freeGrams, prepDish } from "./breakfast";
import { checkedTexts, dishFromCard, insideDish, isSafe } from "./dish";
import { foodsOf, pantryUse, repeats, scoreDish, shapeOf } from "./pick";
import { prepSafe, usesPrep, weekPreps, type WeekPrep } from "./preps";
import { beforeLeftovers, forLunch, packedOn, packsWell, tasteFor } from "./shortlist";
import { tasteModel } from "./taste";
import type { Dish } from "./types";
import { dayName, weekday } from "./week";

export interface SwapList {
  eligible: { key: string; title: string; minutes: number | null; reason: string; painting: PaintingPair }[];
  excluded: { title: string; reason: string }[];
  remaining: number;
}

interface Choice {
  key: string;
  card?: CardRow;
  prep?: WeekPrep;
  dish: Dish;
}

function choices(row: MealRow, board: Board, ctx: Context): Choice[] {
  const all: Choice[] = Array.from(ctx.cards.values(), (card) => ({
    key: `card:${card.id}`, card, dish: dishFromCard(card),
  }));
  if (row.slot === "breakfast") {
    for (const prep of breakfastPreps(board, ctx)) all.push({ key: `prep:${prep.id}`, dish: prepDish(prep), prep });
  }
  if (row.slot === "lunch") {
    for (const dish of bowlsFor(row, board, ctx)) all.push({ key: `bowl:${bowlKey(dish)}`, dish });
  }
  return all;
}

// Distinct recipes can share a title. Collapse copies with the same title and ingredients.
export const signature = (dish: Dish) =>
  JSON.stringify([normalizeText(dish.title), dish.ingredients.map(i => normalizeText(i.name)).sort()]);

export function rankSwaps(row: MealRow, board: Board, ctx: Context) {
  const rules = rulesFor(row, ctx);
  const taste = tasteFor(row, ctx);
  const learned = tasteModel(board, ctx);
  const leftovers = beforeLeftovers(row, board, ctx);
  const packed = row.slot === "lunch" ? packedOn(row.date, ctx) : leftovers && packedOn(addDays(row.date, 1), ctx);
  const free = row.slot === "breakfast" ? freeGrams(board, ctx, new Set([row])) : new Map<number, number>();
  const preps = weekPreps(board.week, ctx).filter(p =>
    !board.leftOut?.includes(p.id) && (!p.from || p.from <= row.date) && (!p.until || p.until >= row.date));
  const pantry = pantryUse(ctx.pantry.filter(item =>
    (!item.useBy || item.useBy >= row.date) && (!item.madeFrom?.readyOn || item.madeFrom.readyOn <= row.date)), row.date);
  const others = board.rows.flatMap(other => {
    if (other.id === row.id || other.kind !== "idea" || other.status === "skipped") return [];
    const dish = dishOf(other, ctx);
    return dish ? [{ title: normalizeText(dish.title), shape: shapeOf(dish), sig: signature(dish), cardId: other.cardId, date: other.date }] : [];
  });
  /** The days this week that already have this recipe, in order. */
  const plannedOn = ({ card, dish }: Choice) => {
    const sig = signature(dish);
    const dates = others.filter(o => o.sig === sig || (card && o.cardId === card.id)).map(o => o.date);
    return [...new Set(dates)].sort().map(dayName);
  };
  const stored = row.slot === "lunch" ? row.lunchPicks.map(p => p.pick) : row.altCards;

  function exclusion({ card, dish, prep }: Choice): string | null {
    if (card && !card.aiRead) return card.sourceLines.length ? "Recipe not read yet" : "Blank recipe card";
    // Only the owner can sort the shared library, so nobody else is sent to do it.
    if (card?.check) return isOwner(currentUserId()) ? "Needs review · Check these" : "Not sorted yet";
    if (card && card.course !== "main") return "An extra, not a main";
    if (!dish.ingredients.length || dish.partial) return "Incomplete ingredients";
    if (!isSafe(dish, rules, ctx.preps) || (prep && !prepSafe(prep, rules, ctx))) {
      const [hit] = findViolations([...checkedTexts(dish), ...insideDish(dish, ctx.preps), ...(prep?.texts ?? [])], rules);
      if (!hit) return "Prep conflicts with household rules";
      const { rule, term } = hit;
      if (rule.kind === "allergy") return `Contains ${rule.label.toLowerCase()} · Household allergy`;
      return `Contains ${term} · ${rule.kind === "diet" ? rule.label : "Household rule"}`;
    }
    if (card) {
      const mine = row.slot === "breakfast" && ctx.settings.myBreakfasts.includes(card.id);
      if (!mine && !(row.slot === "lunch" ? forLunch(card) : card.mealTypes.includes(row.slot))) {
        return `Not a ${row.slot} recipe`;
      }
      if (leftovers && doesntKeep(card)) return "Doesn’t keep for tomorrow’s lunch";
      const verdict = row.slot === "lunch" ? row.lunchPicks.find(p => p.pick === card.id)?.packs : undefined;
      if (packed && !(verdict ?? packsWell(card))) return "Doesn’t pack well · Packed lunch";
      if (learned.rejected(dish, card.id) && !mine) return "Rated “Not again”";
    }
    if (prep) {
      if (prep.from && prep.from > row.date) return `Not ready until ${prep.from}`;
      if (prep.until && prep.until < row.date) return `Use by ${prep.until}`;
      if ((free.get(prep.id) ?? 0) + 1e-6 < (prep.portionGrams ?? 0) * portions(row, ctx)) return "Not enough portions";
    }
    // Typed breakfasts have no duration field. They are the household’s own reviewed choices.
    if (dish.cookMinutes === null) return row.slot === "breakfast" && card?.sourceType === "manual"
      && ctx.settings.myBreakfasts.includes(card.id) ? null : "Cooking time unknown";
    if (dish.cookMinutes > taste.maxMinutes) {
      return `${dish.cookMinutes} min · ${weekday(row.date) >= 5 ? "Weekend" : "Weekday"} limit ${taste.maxMinutes} min`;
    }
    return null;
  }

  const current = dishOf(row, ctx);
  const currentSig = current ? signature(current) : null;
  const ranked = choices(row, board, ctx).filter(({ card }) => !card || card.id !== row.cardId).map(choice => {
    const { card, dish } = choice;
    const pick = row.seen.includes(choice.key) ? -1 : stored.findIndex(id => id === (card?.id ?? "bowl"));
    const used = preps.filter(p => usesPrep(dish, p));
    const foods = [...foodsOf(dish)];
    const stocked = foods.filter(food => pantry.stock.has(food));
    const coverage = stocked.length / Math.max(1, foods.length);
    const liked = scoreDish(dish, taste, { stock: new Map(), urgent: new Set() }) + learned.liking(dish, card?.id ?? null);
    const shape = shapeOf(dish);
    const title = normalizeText(dish.title);
    const variety = others.reduce((sum, o) => sum + (o.title === title ? 10 : repeats(shape, o.shape)), 0)
      + (row.slot === "breakfast" ? 0 : learned.restPenalty(dish, card?.id ?? null, row.date));
    const days = plannedOn(choice);
    const reason = days.length ? `Also on ${days.length > 2 ? `${days.length} other days` : days.join(" and ")}`
      : used.length ? `Uses ${used[0].name}` : stocked.length ? `Uses your ${stocked[0]}`
      : packed ? "Packs well" : liked > 0 ? "Fits your preferences" : pick >= 0 ? "Picked for this week"
      : !variety ? "Adds variety this week" : `Fits your ${taste.maxMinutes} min limit`;
    return { ...choice, pick: pick < 0 ? Number.MAX_SAFE_INTEGER : pick, planned: days.length ? 1 : 0, used: used.length,
      coverage, liked, variety, reason, excluded: exclusion(choice) };
  }).sort((a,b) =>
    a.pick - b.pick || a.planned - b.planned || b.used - a.used || b.coverage - a.coverage || b.liked - a.liked || a.variety - b.variety ||
    (a.dish.cookMinutes ?? Infinity) - (b.dish.cookMinutes ?? Infinity) ||
    a.dish.title.localeCompare(b.dish.title, "en") || (a.card?.id ?? 0) - (b.card?.id ?? 0) || a.key.localeCompare(b.key));

  const list: SwapList = { eligible: [], excluded: [], remaining: 0 };
  const eligible = new Map<string, Choice>();
  // One row for each set of copies: the first that can be chosen, if any can.
  const shown = new Map<string, (typeof ranked)[number]>();
  for (const option of ranked) {
    const sig = signature(option.dish);
    const held = shown.get(sig);
    if (!held || (held.excluded && !option.excluded)) shown.set(sig, option);
  }
  for (const option of ranked) {
    const { card, dish, key, reason, excluded } = option;
    const sig = signature(dish);
    if (sig === currentSig || shown.get(sig) !== option) continue;
    if (excluded) {
      if (list.excluded.length < 10) list.excluded.push({ title: dish.title, reason: excluded });
      else list.remaining++;
    } else {
      eligible.set(key, option);
      const painting = paintingPair({ ...dish, tags: card?.tags, course: card?.course, slot: row.slot });
      list.eligible.push({ key, title: dish.title, minutes: dish.cookMinutes, reason, painting });
    }
  }
  return { list, eligible };
}
