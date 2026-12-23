import { currentUserId, isOwner, mine } from "@/lib/auth/current-user";
// The saved recipe library: adding links, listing, editing and deleting cards.
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import { getAi, type AiAdapter } from "@/lib/adapters/ai";
import { FetchError } from "@/lib/adapters/fetcher";
import { getNutrition } from "@/lib/adapters/nutrition";
import { getYouTube } from "@/lib/adapters/youtube";
import { paintingPair } from "@/lib/art";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { getDb } from "@/lib/db";
import { deletedLinks, imports, libraryCards, settings } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { getHousehold } from "@/lib/household/store";
import { searchText } from "@/lib/nutrition/choose";
import { matchFoods, storedFoods, type FoodRow } from "@/lib/nutrition/engine";
import { estimateIngredients } from "@/lib/nutrition/estimate";
import { computeMacros, lineFor } from "@/lib/nutrition/macros";
import type { MacroResult } from "@/lib/nutrition/types";
import { gramsFor } from "@/lib/pantry/amounts";
import { countedList, type PrepBook } from "@/lib/prep/book";
import { loadPrepBook } from "@/lib/prep/load";
import { extractRecipes, type Extraction } from "./extract";
import { findLinks, normalizeLink, readLink, type Link } from "./links";
import { readLinks, type ReadCard } from "./read";
import { readFields, storedContent } from "./recipe";
import {
  isExtraCourse,
  LIBRARY_LIMITS,
  type CardCheck,
  type CardDraft,
  type Course,
  type LibraryCard,
  type LibraryState,
  type LinkResult,
  type MealType,
  type StoredIngredient,
} from "./types";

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
    countedList(ingredients, preps).map((item) => lineFor(item, foods.get(keyOf(item)))),
  );
}

const foodsFor = async (ingredients: readonly StoredIngredient[], preps: PrepBook) =>
  storedFoods([...new Set(countedList(ingredients, preps).map(keyOf))], getNutrition().mode, await getDb());

/** Looks up, in one go, the foods these ingredients count as that have no match yet. */
const matchCounted = async (ingredients: readonly StoredIngredient[], preps: PrepBook) =>
  ingredients.length ? (await matchFoods(countedList(ingredients, preps))).foods : new Map<string, FoodRow>();

export interface ListedCard {
  row: CardRow;
  needsLookup: boolean;
}

/**
 * Every card, newest first, with macros brought up to date with the current food matches,
 * so a match corrected on the Foods screen reaches the cards that use it. An imported card
 * that has never been looked up is left without macros until it is planned or opened.
 */
export async function listCards(): Promise<ListedCard[]> {
  const db = await getDb();
  const rows = await db.select().from(libraryCards).orderBy(desc(libraryCards.createdAt), desc(libraryCards.id));
  const preps = await loadPrepBook(db);
  const foods = await foodsFor(
    rows.flatMap((row) => row.ingredients),
    preps,
  );
  const cards = [];
  for (const row of rows) {
    const needsLookup = countedList(row.ingredients, preps).some((item) => !foods.has(keyOf(item)));
    const waiting = row.sourceType === "import" && needsLookup && row.macrosPerServing === null;
    const macros = waiting ? null : macrosFor(row.ingredients, foods, preps);
    if (!isDeepStrictEqual(macros, row.macrosPerServing)) {
      await db.update(libraryCards).set({ macrosPerServing: macros }).where(eq(libraryCards.id, row.id));
    }
    cards.push({ row: { ...row, macrosPerServing: macros }, needsLookup });
  }
  return cards;
}

/** Whether a card has its ingredients, is waiting for the AI to read them, or has none. */
export const stateOfCard = (row: Pick<CardRow, "aiRead" | "ingredients" | "sourceLines">): LibraryCard["state"] =>
  row.aiRead || row.ingredients.length ? "read" : row.sourceLines.length ? "unread" : "blank";

function viewOf({ row, needsLookup }: ListedCard): LibraryCard {
  const state = stateOfCard(row);
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    sourceUrl: row.sourceUrl,
    sourceType: row.sourceType,
    creator: row.creator,
    // The search terms stay on the server.
    ingredients: row.ingredients.map(({ name, qty, unit, grams, line }) => ({ name, qty, unit, grams, ...(line ? { line } : {}) })),
    tags: row.tags,
    cuisine: row.cuisine,
    cookMinutes: row.cookMinutes,
    mealTypes: row.mealTypes,
    note: row.note,
    macros: row.macrosPerServing,
    partial: row.partial,
    readProblem: row.readProblem,
    needsLookup,
    painting: paintingPair(row),
    course: row.course,
    servings: row.servings,
    check: row.check,
    saved: row.saved,
    state,
    lines: state === "unread" ? row.sourceLines : [],
  };
}

/** Past this many cards, the list carries only what search and the closed card need. */
const FULL_CARDS = 300;

const slim = (card: LibraryCard): LibraryCard => ({
  ...card,
  summary: card.summary.slice(0, 120),
  tags: card.tags.slice(0, 12),
  ingredients: [],
  // The start of the ingredients, and the tags that didn't fit above: every tag stays searchable.
  terms: [
    (card.state === "unread" ? card.lines : card.ingredients.map((item) => item.name)).join(", ").slice(0, 240),
    ...card.tags.slice(12),
  ]
    .filter(Boolean)
    .join(", "),
  macros: null,
  lines: [],
  slim: true,
});

export async function getLibraryState(): Promise<LibraryState> {
  const db = await getDb();
  const [cards, { settings }, reading] = await Promise.all([
    listCards(),
    getHousehold(),
    db.select({ id: imports.id }).from(imports).where(mine(imports, eq(imports.batchStatus, "running"))).limit(1),
  ]);
  return {
    reading: reading.length > 0,
    // A library of thousands must still fit in one response, so older cards come slim.
    cards: cards.map((card, index) => (index < FULL_CARDS ? viewOf(card) : slim(viewOf(card)))),
    units: settings.units,
    aiMock: getAi().mode === "mock",
    videoTitlesOnly: getYouTube().source === "oembed",
    canEdit: isOwner(currentUserId()),
  };
}

/** One card in full, as the library screen shows it. */
export async function getCard(id: number): Promise<LibraryCard> {
  const row = await findCard(id);
  const preps = await loadPrepBook();
  const foods = await foodsFor(row.ingredients, preps);
  const needsLookup = countedList(row.ingredients, preps).some((item) => !foods.has(keyOf(item)));
  const waiting = row.sourceType === "import" && needsLookup && row.macrosPerServing === null;
  return viewOf({ row: { ...row, macrosPerServing: waiting ? null : macrosFor(row.ingredients, foods, preps) }, needsLookup });
}

/** The normalized spelling of a stored link, or null if it can't be read as one. */
export function keyOfLink(url: string): string | null {
  try {
    return normalizeLink(url);
  } catch {
    return null;
  }
}

/** The links are wanted again, so an import may no longer skip them as deleted. */
export async function forgetDeleted(keys: readonly string[]): Promise<void> {
  if (keys.length) await (await getDb()).delete(deletedLinks).where(inArray(deletedLinks.normalizedLink, [...keys]));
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
  /** By normalized link, so two spellings of one recipe are one link. */
  const links = new Map<string, { link: Link; index: number }>();
  /** Words that spell the same link as an earlier one: [this one, the earlier one]. */
  const repeats: [number, number][] = [];
  words.forEach((word, index) => {
    try {
      const link = readLink(word);
      const key = normalizeLink(link.url);
      const first = links.get(key);
      if (first) {
        results[index].status = "already";
        repeats.push([index, first.index]);
      } else {
        links.set(key, { link, index });
      }
    } catch (error) {
      if (!(error instanceof FetchError)) throw error;
      results[index] = { link: word, status: "rejected", message: error.message };
    }
  });

  const db = await getDb();
  if (links.size) {
    const saved = await db
      .select({ url: libraryCards.sourceUrl, key: libraryCards.normalizedLink })
      .from(libraryCards)
      .where(or(
          inArray(libraryCards.sourceUrl, [...links.values()].map(({ link }) => link.url)),
          inArray(libraryCards.normalizedLink, [...links.keys()]),
        ));
    for (const { url, key } of saved) {
      for (const [candidate, { link, index }] of links) {
        if (candidate === key || link.url === url) {
          results[index].status = "already";
          links.delete(candidate);
        }
      }
    }
  }
  if (!links.size) return results;

  const todo = [...links].map(([key, { link, index }]) => ({ key, link, index }));
  const read = await readLinks(todo.map(({ link }) => link));
  const cards: { card: ReadCard; key: string; link: Link; index: number }[] = [];
  read.forEach((result, position) => {
    const { key, link, index } = todo[position];
    if ("rejected" in result) {
      results[index] = { link: words[index], status: "rejected", message: result.rejected };
    } else {
      cards.push({ card: result.card, key, link, index });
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
  for (const { card, key, link, index } of cards.toReversed()) {
    const inserted = await db
      .insert(libraryCards)
      .values({
        ...card,
        sourceUrl: link.url,
        normalizedLink: key,
        sourceType: link.kind,
        macrosPerServing: macrosFor(card.ingredients, foods, preps),
      })
      .onConflictDoNothing()
      .returning({ id: libraryCards.id });
    // Saved by another request in the meantime.
    if (!inserted.length) results[index] = { link: words[index], status: "already" };
  }
  // Pasting a link the user once deleted means they want it again.
  await forgetDeleted(cards.map(({ key }) => key));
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
  method?: string;
  cookMinutes?: number | null;
  course?: Course;
  /** How many servings the whole recipe makes. */
  servings?: number;
  note?: string;
  /** The user's own words, which hard rules are checked against too. */
  sourceLines?: string[];
}

/**
 * Rows for cards made by hand, not yet saved: no AI call, and FoodData Central only for
 * ingredients not matched before, all together. Being the slow part, it stays out of transactions.
 */
export async function prepareCards(cards: readonly NewCard[]): Promise<(typeof libraryCards.$inferInsert)[]> {
  if (!cards.length) return [];
  const db = await getDb();
  const preps = await loadPrepBook(db);
  const foods = await matchCounted(
    cards.flatMap((card) => card.ingredients),
    preps,
  );
  return cards.map((card) => ({
    cookMinutes: null,
    note: "",
    sourceLines: [],
    ...card,
    sourceUrl: null,
    sourceType: "manual" as const,
    creator: null,
    partial: false,
    readProblem: null,
    edited: true,
    macrosPerServing: macrosFor(card.ingredients, foods, preps),
  }));
}

/** Saves prepared cards, all or none. Returns the new ids in order. */
export async function insertCards(rows: (typeof libraryCards.$inferInsert)[]): Promise<number[]> {
  if (!rows.length) return [];
  const saved = await (await getDb()).insert(libraryCards).values(rows).returning({ id: libraryCards.id });
  return saved.map(({ id }) => id);
}

export const createCards = async (cards: readonly NewCard[]) => insertCards(await prepareCards(cards));

export async function findCard(id: number): Promise<CardRow> {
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

/** Whether a card with these values can leave the Check these list: an extra, or a main with a meal. */
const sorted = (course: Course, mealTypes: readonly MealType[]) =>
  isExtraCourse(course) || mealTypes.some((type) => type === "breakfast" || type === "lunch" || type === "dinner");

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
      // An ingredient the user kept keeps the recipe's own line for it.
      ...(same[0]?.line ? { line: same[0].line } : {}),
      // A weight arrives only if the user typed one. It stays theirs while the unit does.
      ...((item.grams !== null || (before?.weighed && before.unit === unit)) && { weighed: true }),
    };
  });
  const ingredients = await fillGrams(edited, newNames);
  const preps = await loadPrepBook();
  const foods = await matchCounted(ingredients, preps);

  const names = (list: StoredIngredient[]) => [...new Set(list.map(keyOf))].sort();
  // A changed list is the user's own: the page's wording no longer describes it.
  const rewritten = !isDeepStrictEqual(names(row.ingredients), names(ingredients));
  const course = draft.course ?? row.course;
  // Choosing the meal or the course is the answer to "Check these".
  const picked = course !== row.course || !isDeepStrictEqual(draft.mealTypes, row.mealTypes);
  const check: CardCheck | null = row.check && picked && sorted(course, draft.mealTypes) ? null : row.check;
  await (await getDb())
    .update(libraryCards)
    .set({
      ...draft,
      course,
      check,
      ingredients,
      edited: true,
      aiRead: ingredients.length ? true : row.aiRead,
      macrosPerServing: macrosFor(ingredients, foods, preps),
      sourceLines: rewritten ? [] : row.sourceLines,
      partial: rewritten ? false : row.partial,
      readProblem: null,
    })
    .where(eq(libraryCards.id, id));
}

/** Settles a card on the Check these list with one of its two answers. */
export async function resolveCheck(id: number, use: "keywords" | "ai"): Promise<void> {
  const row = await findCard(id);
  if (!row.check) throw new UserError("That card isn't on the Check these list any more.");
  const chosen = row.check[use];
  const other = row.check[use === "keywords" ? "ai" : "keywords"];
  const course = chosen.course ?? other.course ?? row.course;
  const mealTypes = chosen.mealTypes.length ? chosen.mealTypes : other.mealTypes.length ? other.mealTypes : row.mealTypes;
  if (!sorted(course, mealTypes)) throw new UserError("Choose which meal it's for first: tap Edit.");
  await (await getDb())
    .update(libraryCards)
    .set({ course, mealTypes, check: null, edited: true })
    .where(eq(libraryCards.id, id));
}

export async function deleteCard(id: number, options: { remember?: boolean } = {}): Promise<void> {
  const card = await findCard(id);
  const db = await getDb();
  await db.delete(libraryCards).where(eq(libraryCards.id, id));
  // A deleted recipe stays deleted when its file is imported again.
  const key = card.normalizedLink ?? (card.sourceUrl ? keyOfLink(card.sourceUrl) : null);
  if (key && options.remember !== false) {
    await db.insert(deletedLinks).values({ normalizedLink: key }).onConflictDoNothing();
  }
  // The library is shared, so a deleted card is no longer one of anyone's breakfasts.
  const rows = await db
    .select({ id: settings.id, mine: settings.myBreakfasts })
    .from(settings)
    .where(sql`${settings.myBreakfasts} @> ${JSON.stringify([id])}::jsonb`);
  for (const row of rows) {
    await db
      .update(settings)
      .set({ myBreakfasts: row.mine.filter((other) => other !== id) })
      .where(eq(settings.id, row.id));
  }
}

/** What an AI answer does to a card that was waiting for it. A card the user edited keeps its edits. */
export function readUpdate(row: CardRow, found: Extraction): Partial<typeof libraryCards.$inferInsert> {
  if (!found.isRecipe || !found.ingredients.length) return { readProblem: "Couldn't find ingredients in this recipe's lines." };
  const data = row.recipeData;
  const fields = readFields(found, {
    yield: data?.servings,
    cuisine: data?.cuisine ?? [],
    category: row.category,
    keywords: row.keywords,
    times: data?.times ?? {},
    structured: true,
  });
  const read = { aiRead: true, readProblem: null, ingredients: fields.ingredients };
  if (!row.edited) return { ...fields, ...read };
  return {
    ...read,
    summary: row.summary || fields.summary,
    method: row.method || fields.method,
    servings: row.servings ?? fields.servings,
    cookMinutes: row.cookMinutes ?? fields.cookMinutes,
    cuisine: row.cuisine ?? fields.cuisine,
    mealTypes: row.mealTypes.length ? row.mealTypes : fields.mealTypes,
    check: row.check ?? (sorted(row.course, row.mealTypes) ? null : fields.check),
  };
}

/**
 * Reads cards that have their ingredient lines and no ingredients yet, from those lines: one
 * AI call for all of them, none for any read before, and no page is fetched.
 */
export async function readStoredCards(rows: readonly CardRow[], ai: AiAdapter = getAi()): Promise<void> {
  const waiting = rows.filter((row) => stateOfCard(row) === "unread");
  if (!waiting.length) return;
  const found = await extractRecipes(waiting.map(storedContent), ai);
  const db = await getDb();
  for (const [index, row] of waiting.entries()) {
    await db
      .update(libraryCards)
      .set(readUpdate(row, found[index]))
      // Only if it is still waiting: it may have been read or filled in meanwhile.
      .where(and(eq(libraryCards.id, row.id), eq(libraryCards.aiRead, false)));
  }
}

/** Looks up the foods of these cards that have no match recorded yet. A failure is left for later. */
export async function lookUpCards(ids: readonly number[]): Promise<void> {
  if (!ids.length) return;
  const db = await getDb();
  const rows = await db.select().from(libraryCards).where(inArray(libraryCards.id, [...ids]));
  const preps = await loadPrepBook(db);
  const foods = await matchCounted(
    rows.flatMap((row) => row.ingredients),
    preps,
  );
  for (const row of rows) {
    if (!row.ingredients.length) continue;
    const macros = macrosFor(row.ingredients, foods, preps);
    await db.update(libraryCards).set({ macrosPerServing: macros }).where(eq(libraryCards.id, row.id));
  }
}

/**
 * The card, read first if it is still waiting for the AI: one call for that card. Used when a
 * card is added to a plan by hand.
 */
export async function ensureRead(id: number): Promise<CardRow> {
  let row = await findCard(id);
  if (stateOfCard(row) !== "unread") return row;
  await readStoredCards([row]);
  row = await findCard(id);
  if (stateOfCard(row) === "unread") throw new UserError(row.readProblem ?? "That recipe couldn't be read yet. Try again.");
  await lookUpCards([id]);
  return findCard(id);
}

/**
 * Another try at a card that couldn't be read: from its stored ingredient lines if it has
 * them, otherwise from its link. A card the user has filled in is left alone.
 */
export async function readCardAgain(id: number): Promise<void> {
  const row = await findCard(id);
  if (stateOfCard(row) === "unread") {
    await readStoredCards([row]);
    await lookUpCards([id]);
    return;
  }
  if (!row.readProblem || !row.sourceUrl) throw new UserError("This card has already been filled in.");
  // Nothing is ever fetched for a line of an imported file.
  if (row.sourceType === "import") throw new UserError("Open the recipe and use the save button, or import a file that has its ingredients.");
  const [result] = await readLinks([readLink(row.sourceUrl)]);
  if ("rejected" in result) throw new UserError(result.rejected);
  const { card } = result;
  const preps = await loadPrepBook();
  const foods = await matchCounted(card.ingredients, preps);
  await (await getDb())
    .update(libraryCards)
    .set(
      card.readProblem && !card.sourceLines.length
        ? { readProblem: card.readProblem }
        : { ...card, macrosPerServing: macrosFor(card.ingredients, foods, preps) },
    )
    .where(eq(libraryCards.id, id));
}

/** Looks up the card's ingredients that have no food match recorded yet. */
export async function lookUpCard(id: number): Promise<void> {
  const row = await findCard(id);
  const preps = await loadPrepBook();
  const { failed, foods } = await matchFoods(countedList(row.ingredients, preps));
  if (row.ingredients.length) {
    await (await getDb())
      .update(libraryCards)
      .set({ macrosPerServing: macrosFor(row.ingredients, foods, preps) })
      .where(eq(libraryCards.id, id));
  }
  if (failed.size) throw new UserError("Couldn't reach FoodData Central. Please try again.", 502);
}
