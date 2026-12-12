// The saved recipe library: adding links, listing, editing and deleting cards.
import { desc, eq, inArray } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import { getAi } from "@/lib/adapters/ai";
import { FetchError } from "@/lib/adapters/fetcher";
import { getNutrition } from "@/lib/adapters/nutrition";
import { getYouTube } from "@/lib/adapters/youtube";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { getDb } from "@/lib/db";
import { libraryCards, settings } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { getHousehold } from "@/lib/household/store";
import { searchText } from "@/lib/nutrition/choose";
import { matchFoods, storedFoods, type FoodRow } from "@/lib/nutrition/engine";
import { estimateIngredients } from "@/lib/nutrition/estimate";
import { computeMacros } from "@/lib/nutrition/macros";
import type { MacroResult } from "@/lib/nutrition/types";
import { gramsFor } from "@/lib/pantry/amounts";
import { countedList, type PrepBook } from "@/lib/prep/book";
import { loadPrepBook } from "@/lib/prep/load";
import { findLinks, readLink, type Link } from "./links";
import { readLinks, type ReadCard } from "./read";
import { LIBRARY_LIMITS, type CardDraft, type LibraryState, type LinkResult, type StoredIngredient } from "./types";

export type CardRow = typeof libraryCards.$inferSelect;

const keyOf = (ingredient: { name: string }) => normalizeIngredientName(ingredient.name);

/** Per serving, from the food matches already stored. Makes no external calls. */
function macrosFor(
  ingredients: readonly StoredIngredient[],
  foods: Map<string, FoodRow>,
  preps: PrepBook,
): MacroResult | null {
  if (!ingredients.length) return null;
  return computeMacros(
    countedList(ingredients, preps).map((item) => ({
      name: item.name,
      grams: item.grams,
      per100g: foods.get(keyOf(item))?.nutrients ?? null,
    })),
  );
}

const foodsFor = async (ingredients: readonly StoredIngredient[], preps: PrepBook) =>
  storedFoods(countedList(ingredients, preps).map(keyOf), getNutrition().mode, await getDb());

/** Looks up, in one go, the foods these ingredients count as that have no match yet. */
const matchCounted = async (ingredients: readonly StoredIngredient[], preps: PrepBook) =>
  ingredients.length ? (await matchFoods(countedList(ingredients, preps))).foods : new Map<string, FoodRow>();

/**
 * Every card, newest first, with macros brought up to date with the current food matches,
 * so a match corrected on the Foods screen reaches the cards that use it.
 */
export async function listCards(): Promise<{ row: CardRow; needsLookup: boolean }[]> {
  const db = await getDb();
  const rows = await db.select().from(libraryCards).orderBy(desc(libraryCards.createdAt), desc(libraryCards.id));
  const preps = await loadPrepBook(db);
  const foods = await foodsFor(
    rows.flatMap((row) => row.ingredients),
    preps,
  );
  const cards = [];
  for (const row of rows) {
    const macros = macrosFor(row.ingredients, foods, preps);
    if (!isDeepStrictEqual(macros, row.macrosPerServing)) {
      await db.update(libraryCards).set({ macrosPerServing: macros }).where(eq(libraryCards.id, row.id));
    }
    cards.push({
      row: { ...row, macrosPerServing: macros },
      needsLookup: countedList(row.ingredients, preps).some((item) => !foods.has(keyOf(item))),
    });
  }
  return cards;
}

export async function getLibraryState(): Promise<LibraryState> {
  const [cards, { settings }] = await Promise.all([listCards(), getHousehold()]);
  return {
    cards: cards.map(({ row, needsLookup }) => ({
      id: row.id,
      title: row.title,
      summary: row.summary,
      sourceUrl: row.sourceUrl,
      sourceType: row.sourceType,
      creator: row.creator,
      // The search terms stay on the server.
      ingredients: row.ingredients.map(({ name, qty, unit, grams }) => ({ name, qty, unit, grams })),
      tags: row.tags,
      cuisine: row.cuisine,
      cookMinutes: row.cookMinutes,
      mealTypes: row.mealTypes,
      note: row.note,
      macros: row.macrosPerServing,
      partial: row.partial,
      readProblem: row.readProblem,
      needsLookup,
    })),
    units: settings.units,
    aiMock: getAi().mode === "mock",
    videoTitlesOnly: getYouTube().source === "oembed",
  };
}

/**
 * Saves one card per link: at most one AI call, and FoodData Central only for
 * ingredients not matched before. A link already in the library costs nothing.
 */
export async function addLinks(text: string): Promise<LinkResult[]> {
  const words = findLinks(text);
  if (!words.length) throw new UserError("Paste a link to a recipe or video.");
  if (words.length > LIBRARY_LIMITS.linksAtOnce) {
    throw new UserError(`Add up to ${LIBRARY_LIMITS.linksAtOnce} links at a time.`);
  }

  const results: LinkResult[] = words.map((link) => ({ link, status: "added" }));
  const links = new Map<string, { link: Link; index: number }>();
  /** Words that spell the same link as an earlier one: [this one, the earlier one]. */
  const repeats: [number, number][] = [];
  words.forEach((word, index) => {
    try {
      const link = readLink(word);
      const first = links.get(link.url);
      if (first) {
        results[index].status = "already";
        repeats.push([index, first.index]);
      } else {
        links.set(link.url, { link, index });
      }
    } catch (error) {
      if (!(error instanceof FetchError)) throw error;
      results[index] = { link: word, status: "rejected", message: error.message };
    }
  });

  const db = await getDb();
  if (links.size) {
    const saved = await db
      .select({ url: libraryCards.sourceUrl })
      .from(libraryCards)
      .where(inArray(libraryCards.sourceUrl, [...links.keys()]));
    for (const { url } of saved) {
      results[links.get(url!)!.index].status = "already";
      links.delete(url!);
    }
  }
  if (!links.size) return results;

  const todo = [...links.values()];
  const read = await readLinks(todo.map(({ link }) => link));
  const cards: { card: ReadCard; link: Link; index: number }[] = [];
  read.forEach((result, position) => {
    const { link, index } = todo[position];
    if ("rejected" in result) {
      results[index] = { link: words[index], status: "rejected", message: result.rejected };
    } else {
      cards.push({ card: result.card, link, index });
      if (result.card.readProblem) {
        results[index] = { link: words[index], status: "unread", message: result.card.readProblem };
      }
    }
  });

  // All the new ingredients together, so food details come in as few requests as possible.
  // A lookup that fails leaves the card with a button to try again.
  const preps = await loadPrepBook(db);
  const foods = await matchCounted(
    cards.flatMap(({ card }) => card.ingredients),
    preps,
  );

  // Last first, so the list (newest first) shows them in the order they were pasted.
  for (const { card, link, index } of cards.toReversed()) {
    const inserted = await db
      .insert(libraryCards)
      .values({ ...card, sourceUrl: link.url, sourceType: link.kind, macrosPerServing: macrosFor(card.ingredients, foods, preps) })
      .onConflictDoNothing({ target: libraryCards.sourceUrl })
      .returning({ id: libraryCards.id });
    // Saved by another request in the meantime.
    if (!inserted.length) results[index] = { link: words[index], status: "already" };
  }
  // A repeat of a refused link was refused too, not "already in your library".
  for (const [repeat, first] of repeats) {
    if (results[first].status === "rejected") results[repeat] = { ...results[first], link: words[repeat] };
  }
  return results;
}

/** A card the user wrote or typed in, with no link. */
export interface NewCard {
  title: string;
  summary: string;
  cuisine: string | null;
  mealTypes: CardRow["mealTypes"];
  tags: string[];
  /** For one serving. */
  ingredients: StoredIngredient[];
}

/**
 * Saves cards made by hand: no AI call, and FoodData Central only for ingredients not matched
 * before, all together. Returns the new ids in order.
 */
export async function createCards(cards: readonly NewCard[]): Promise<number[]> {
  if (!cards.length) return [];
  const db = await getDb();
  const preps = await loadPrepBook(db);
  const foods = await matchCounted(
    cards.flatMap((card) => card.ingredients),
    preps,
  );
  const ids: number[] = [];
  for (const card of cards) {
    const [saved] = await db
      .insert(libraryCards)
      .values({
        ...card,
        sourceUrl: null,
        sourceType: "manual",
        creator: null,
        cookMinutes: null,
        note: "",
        sourceLines: [],
        partial: false,
        readProblem: null,
        macrosPerServing: macrosFor(card.ingredients, foods, preps),
      })
      .returning({ id: libraryCards.id });
    ids.push(saved.id);
  }
  return ids;
}

async function findCard(id: number): Promise<CardRow> {
  const [row] = await (await getDb()).select().from(libraryCards).where(eq(libraryCards.id, id));
  if (!row) throw new UserError("That card is no longer in the library.", 404);
  return row;
}

/** Asks the AI for the weights that are missing, in one call. */
async function fillGrams(ingredients: StoredIngredient[], newNames: Set<string>): Promise<StoredIngredient[]> {
  const missing = ingredients.filter((item) => item.qty !== null && item.grams === null);
  if (!missing.length) return ingredients;
  const estimates = await estimateIngredients(missing.map(({ name, qty, unit }) => ({ name, qty, unit })));
  return ingredients.map((item) => {
    const estimate = estimates[missing.indexOf(item)];
    if (!estimate) return item;
    return {
      ...item,
      grams: estimate.grams,
      query: newNames.has(keyOf(item)) ? searchText(estimate.query) || item.query : item.query,
    };
  });
}

/** Saves the user's edits. Only amounts with no known weight need the AI. */
export async function updateCard(id: number, draft: CardDraft): Promise<void> {
  const row = await findCard(id);
  const newNames = new Set<string>();
  const edited = draft.ingredients.map((item): StoredIngredient => {
    const unit = item.qty === null ? null : (item.unit ?? "item");
    const same = row.ingredients.filter((old) => keyOf(old) === keyOf(item));
    const before = same.find((old) => old.unit === unit && old.qty === item.qty) ?? same.find((old) => old.unit === unit);
    if (!same.length) newNames.add(keyOf(item));
    return {
      name: item.name,
      qty: item.qty,
      unit,
      grams: gramsFor({ qty: item.qty, unit }, before, item.grams ?? undefined),
      query: same[0]?.query ?? (searchText(item.name) || item.name),
    };
  });
  const ingredients = await fillGrams(edited, newNames);
  const preps = await loadPrepBook();
  const foods = await matchCounted(ingredients, preps);

  const names = (list: StoredIngredient[]) => [...new Set(list.map(keyOf))].sort();
  // A changed list is the user's own: the page's wording no longer describes it.
  const rewritten = !isDeepStrictEqual(names(row.ingredients), names(ingredients));
  await (await getDb())
    .update(libraryCards)
    .set({
      ...draft,
      ingredients,
      macrosPerServing: macrosFor(ingredients, foods, preps),
      sourceLines: rewritten ? [] : row.sourceLines,
      partial: rewritten ? false : row.partial,
      readProblem: null,
    })
    .where(eq(libraryCards.id, id));
}

export async function deleteCard(id: number): Promise<void> {
  await findCard(id);
  const db = await getDb();
  await db.delete(libraryCards).where(eq(libraryCards.id, id));
  // A deleted card is no longer one of My breakfasts.
  const [row] = await db.select({ mine: settings.myBreakfasts }).from(settings).where(eq(settings.id, 1));
  if (row?.mine.includes(id)) {
    await db.update(settings).set({ myBreakfasts: row.mine.filter((other) => other !== id) }).where(eq(settings.id, 1));
  }
}

/** Another try at a link that couldn't be read. A card the user has saved is left alone. */
export async function readCardAgain(id: number): Promise<void> {
  const row = await findCard(id);
  if (!row.readProblem || !row.sourceUrl) throw new UserError("This card has already been filled in.");
  const [result] = await readLinks([readLink(row.sourceUrl)]);
  if ("rejected" in result) throw new UserError(result.rejected);
  const { card } = result;
  const preps = await loadPrepBook();
  const foods = await matchCounted(card.ingredients, preps);
  await (await getDb())
    .update(libraryCards)
    .set(
      card.readProblem
        ? { readProblem: card.readProblem }
        : { ...card, macrosPerServing: macrosFor(card.ingredients, foods, preps) },
    )
    .where(eq(libraryCards.id, id));
}

/** Looks up the card's ingredients that have no food match recorded yet. */
export async function lookUpCard(id: number): Promise<void> {
  const row = await findCard(id);
  const { failed } = await matchFoods(countedList(row.ingredients, await loadPrepBook()));
  if (failed.size) throw new UserError("Couldn't reach FoodData Central. Please try again.", 502);
}
