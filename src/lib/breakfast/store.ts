// My breakfasts: the library cards the household rotates through at breakfast, plus typing new
// ones in. Choosing and saving make no AI call; typing them in makes one (see `ask.ts`).
import { paintingPair } from "@/lib/art";
import { getAi } from "@/lib/adapters/ai";
import { currentUserId, isOwner } from "@/lib/auth/current-user";
import { updateSettings } from "@/lib/household/store";
import { UserError } from "@/lib/errors";
import { readsLikeSteps } from "@/lib/intake/quick";
import { createCards, ensureRead, stateOfCard } from "@/lib/library/store";
import { LIBRARY_LIMITS } from "@/lib/library/types";
import { gramsFor } from "@/lib/pantry/amounts";
import { dishFromCard } from "@/lib/plan/dish";
import { whyNot } from "@/lib/plan/breakfast";
import { sectionOf } from "@/lib/plan/foods";
import { inTurn, loadContext } from "@/lib/plan/store";
import type { BreakfastView } from "@/lib/plan/types";
import { searchText } from "@/lib/nutrition/choose";
import { askBreakfasts } from "./ask";
import { BREAKFAST_LIMITS, type BreakfastChoice, type BreakfastDraft } from "./types";

export interface BreakfastsState {
  /** In the order they were added. */
  mine: BreakfastView[];
  /** Every card with ingredients, to search. */
  library: BreakfastChoice[];
  /** True while no AI key is set, so typed breakfasts are read by a simple placeholder. */
  aiMock: boolean;
  /** Typed breakfasts become shared library cards, so only the owner types them in for now. */
  canType: boolean;
}

const keyFoods = (dish: ReturnType<typeof dishFromCard>) => {
  const main = dish.ingredients.filter((item) => !["spices", "oils_condiments"].includes(sectionOf(item.name)));
  return (main.length ? main : dish.ingredients).slice(0, 4).map((item) => item.name);
};

async function stateOf(): Promise<BreakfastsState> {
  const ctx = await loadContext();
  const choice = (id: number): BreakfastChoice | null => {
    const card = ctx.cards.get(id);
    // A recipe still waiting to be read can be chosen too: it is read when it is added.
    if (!card || (!card.ingredients.length && stateOfCard(card) !== "unread")) return null;
    const dish = dishFromCard(card);
    return {
      id,
      title: dish.title,
      summary: dish.summary,
      keyIngredients: keyFoods(dish),
      breakfast: card.mealTypes.includes("breakfast"),
      mine: ctx.settings.myBreakfasts.includes(id),
      breaks: whyNot(dish, ctx),
      painting: paintingPair({ ...dish, tags: card.tags, course: card.course, slot: "breakfast" }),
    };
  };
  const mine = ctx.settings.myBreakfasts.flatMap((id) => choice(id) ?? []);
  const library = [...ctx.cards.keys()]
    .sort((a, b) => b - a)
    .flatMap((id) => choice(id) ?? []);
  return {
    mine: mine.map(({ id, title, summary, keyIngredients, breaks, painting }) => ({ id, title, summary, keyIngredients, breaks, painting })),
    library,
    aiMock: getAi().mode === "mock",
    canType: isOwner(currentUserId()),
  };
}

export const getBreakfasts = () => inTurn(stateOf);

const MOST = 30;

/** Adds cards to, or takes them out of, My breakfasts. Any card with ingredients can be added. */
export const changeMine = (change: { add?: number[]; remove?: number[] }) =>
  inTurn(async () => {
    const ctx = await loadContext();
    const removed = new Set(change.remove ?? []);
    for (const id of change.add ?? []) {
      let card = ctx.cards.get(id);
      if (!card) throw new UserError("That card is no longer in the library.", 404);
      // Adding a recipe to the plan by hand reads it first, if the AI hasn't yet.
      if (stateOfCard(card) === "unread") card = await ensureRead(id);
      if (!card.ingredients.length) throw new UserError(`“${card.title}” has no ingredients yet. Add them to the card first.`);
    }
    const next = [...ctx.settings.myBreakfasts.filter((id) => !removed.has(id) && ctx.cards.has(id))];
    for (const id of change.add ?? []) if (!next.includes(id) && !removed.has(id)) next.push(id);
    if (next.length > MOST) throw new UserError(`My breakfasts can hold up to ${MOST}. Take one off first.`);
    await updateSettings({ myBreakfasts: next });
    return stateOf();
  });

/** One AI call for everything typed (none if the same words were read before). Saves nothing. */
export async function readTyped(text: string): Promise<{ drafts: BreakfastDraft[] }> {
  if (!text.trim()) throw new UserError("Type the breakfasts you eat, one to a line.");
  if (readsLikeSteps(text)) throw new UserError("That reads like cooking steps. Type just the breakfast, such as “oatmeal with banana”.");
  const drafts = await askBreakfasts(text);
  if (!drafts.length) throw new UserError("Couldn't find a breakfast in that. Try something like “eggs on toast”.");
  const ctx = await loadContext();
  return { drafts: drafts.map((draft) => ({ ...draft, breaks: whyNot(asDish(draft), ctx) })) };
}

const asDish = (draft: Pick<BreakfastDraft, "title" | "cuisine" | "ingredients">) => ({
  title: draft.title,
  summary: "",
  cuisine: draft.cuisine,
  cookMinutes: null,
  ingredients: draft.ingredients,
  extra: ["breakfast"],
  partial: false,
  sourceUrl: null,
  sourceType: "manual" as const,
});

const sentence = (draft: Pick<BreakfastDraft, "ingredients">) => {
  const names = draft.ingredients.slice(0, 4).map((item) => item.name);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return `A breakfast of ${list}.`.slice(0, LIBRARY_LIMITS.summary);
};

/**
 * Saves the reviewed breakfasts as manual library cards tagged breakfast, and (unless told not
 * to) adds them to My breakfasts. Makes no AI call; FoodData Central only for new ingredients.
 */
export const saveTyped = (drafts: Omit<BreakfastDraft, "breaks">[], addToMine: boolean) =>
  inTurn(async () => {
    if (!drafts.length) throw new UserError("There's nothing to save.");
    for (const draft of drafts) {
      if (!draft.ingredients.length) throw new UserError(`${draft.title || "A breakfast"} needs at least one ingredient.`);
    }
    if (drafts.length > BREAKFAST_LIMITS.drafts) throw new UserError(`Save up to ${BREAKFAST_LIMITS.drafts} at a time.`);
    const ids = await createCards(
      drafts.map((draft) => ({
        title: draft.title,
        summary: sentence(draft),
        cuisine: draft.cuisine,
        mealTypes: ["breakfast"],
        tags: ["breakfast"],
        ingredients: draft.ingredients.map((item) => {
          const unit = item.qty === null ? null : (item.unit ?? "item");
          return {
            name: item.name,
            qty: item.qty,
            unit,
            grams: gramsFor({ qty: item.qty, unit }, undefined, item.grams),
            query: searchText(item.query) || searchText(item.name) || item.name,
          };
        }),
      })),
    );
    if (addToMine) {
      const { settings: now } = await loadContext();
      const next = [...now.myBreakfasts, ...ids.filter((id) => !now.myBreakfasts.includes(id))];
      if (next.length > MOST) throw new UserError(`My breakfasts can hold up to ${MOST}. The cards are saved in your library.`);
      await updateSettings({ myBreakfasts: next });
    }
    return { ids, state: await stateOf() };
  });
