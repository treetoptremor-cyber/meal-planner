import { currentUserId, mine } from "@/lib/auth/current-user";
// Saving a recipe from the user's own browser: the save button sends what the page says, and
// nothing is fetched. At most one AI call, and FoodData Central only for new ingredients.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, or } from "drizzle-orm";
import { z } from "zod";
import { AiError } from "@/lib/adapters/ai";
import { FetchError } from "@/lib/adapters/fetcher";
import { getDb } from "@/lib/db";
import { libraryCards, settings } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { DEFAULT_EQUIPMENT } from "@/lib/household/types";
import { extractRecipes } from "./extract";
import { linesFromSelection, MAX_RECIPE_BYTES, recipeFields, sourceFromFields, titleFrom } from "./fields";
import { normalizeLink, readLink, type Link } from "./links";
import { readFields, recipeContent, recipeData, unreadFields, type RecipeSource } from "./recipe";
import { deleteCard, findCard, forgetDeleted, lookUpCards, stateOfCard, type CardRow } from "./store";
import { LIBRARY_LIMITS, type SavedCard, type SaveResult } from "./types";

// ---------------------------------------------------------------------------- the save key

const freshKey = () => randomBytes(18).toString("base64url");

/** The key the save button carries, made the first time it is asked for. */
export async function getSaveKey(): Promise<string> {
  const db = await getDb();
  await db.insert(settings).values({ id: currentUserId(), equipment: DEFAULT_EQUIPMENT, saveKey: freshKey() }).onConflictDoNothing();
  const [row] = await db.select({ key: settings.saveKey }).from(settings).where(eq(settings.id, currentUserId()));
  if (row.key) return row.key;
  await db.update(settings).set({ saveKey: freshKey() }).where(eq(settings.id, currentUserId()));
  return getSaveKey();
}

/** Replaces the key. Buttons installed before this ask before they save. */
export async function newSaveKey(): Promise<string> {
  await getSaveKey();
  const key = freshKey();
  await (await getDb()).update(settings).set({ saveKey: key }).where(eq(settings.id, currentUserId()));
  return key;
}

function keyMatches(given: string | null | undefined, stored: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(stored);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------- what came in

export const saveBody = z.strictObject({
  /** The save key, if the button sent one. */
  k: z.string().max(500).nullish(),
  /** What the button read from the page. */
  d: z.unknown(),
  /** The user tapped Save on the confirmation. */
  confirmed: z.boolean().optional(),
});

const sent = recipeFields.extend({ text: z.string().nullish() });

interface Incoming {
  link: Link;
  key: string;
  source: RecipeSource;
}

function read(data: unknown): Incoming {
  if (Buffer.byteLength(JSON.stringify(data ?? null), "utf8") > MAX_RECIPE_BYTES) {
    throw new UserError("That's more than one recipe's worth. Select just the ingredient list and try again.", 413);
  }
  const parsed = sent.safeParse(data);
  if (!parsed.success || !parsed.data.url) throw new UserError("That doesn't look like something from the save button.");
  let link: Link;
  try {
    link = readLink(parsed.data.url);
  } catch (error) {
    if (!(error instanceof FetchError)) throw error;
    throw new UserError("That page's address can't be saved.");
  }
  const source = sourceFromFields(parsed.data);
  if (!source.lines.length && parsed.data.text) {
    source.lines = linesFromSelection(parsed.data.text);
    source.dropped = false;
  }
  if (!source.title) source.title = titleFrom(parsed.data.title) || new URL(link.url).hostname.replace(/^www\./, "");
  return { link, key: normalizeLink(link.url), source };
}

// ---------------------------------------------------------------------------- saving

const brief = (row: CardRow): SavedCard => ({
  id: row.id,
  title: row.title,
  ingredients: row.ingredients.length || row.sourceLines.length,
  mealTypes: row.mealTypes,
  course: row.course,
  state: stateOfCard(row),
  check: row.check !== null,
  problem: row.readProblem,
});

/** The card's values from the one AI call, or, if that fails, its lines waiting to be read. */
async function valuesFor(source: RecipeSource) {
  try {
    const [found] = await extractRecipes([recipeContent(source)]);
    if (!found.isRecipe || !found.ingredients.length) {
      return { ...unreadFields(source), readProblem: "Couldn't find ingredients in this recipe's lines." };
    }
    return {
      ...unreadFields(source),
      ...readFields(found, { ...source, structured: true }),
      aiRead: true,
      readProblem: null,
      recipeData: recipeData(source),
    };
  } catch (error) {
    // Over the rate limit too: the recipe is kept, and Read again works later.
    if (!(error instanceof AiError)) throw error;
    return { ...unreadFields(source), readProblem: error.message };
  }
}

const sameRecipe = (link: Link, key: string) => or(eq(libraryCards.normalizedLink, key), eq(libraryCards.sourceUrl, link.url));

/** Saves what the save button sent, unless it first has something to ask or to say. */
export async function saveRecipe(body: z.infer<typeof saveBody>): Promise<SaveResult> {
  const { link, key, source } = read(body.d);
  if (!body.confirmed && !keyMatches(body.k, await getSaveKey())) {
    return { status: "confirm", title: source.title, url: link.url };
  }

  const db = await getDb();
  const [existing] = await db.select().from(libraryCards).where(mine(libraryCards, sameRecipe(link, key)));
  if (existing && stateOfCard(existing) !== "blank") return { status: "already", url: link.url, card: brief(existing) };
  if (!source.lines.length) return { status: "nothing", url: link.url, title: source.title };

  const values = await valuesFor(source);
  let id: number;
  let result: SaveResult;
  if (existing) {
    // A blank card, such as a link the site blocked: it is filled in rather than doubled.
    const [filled] = await db
      .update(libraryCards)
      .set({
        ...values,
        // What the user wrote on the blank card stays.
        ...(existing.edited ? { title: existing.title, creator: existing.creator } : {}),
        saved: true,
        macrosPerServing: null,
      })
      .where(mine(libraryCards, and(eq(libraryCards.id, existing.id), eq(libraryCards.aiRead, false))))
      .returning();
    if (!filled) return { status: "already", url: link.url, card: brief(await findCard(existing.id)) };
    id = filled.id;
    result = {
      status: "filled",
      url: link.url,
      card: brief(filled),
      blank: { title: existing.title, creator: existing.creator, problem: existing.readProblem },
    };
  } else {
    const [created] = await db
      .insert(libraryCards)
      .values({ ...values, sourceUrl: link.url, normalizedLink: key, sourceType: link.kind, saved: true })
      .onConflictDoNothing()
      .returning();
    if (!created) {
      const [other] = await db.select().from(libraryCards).where(mine(libraryCards, sameRecipe(link, key)));
      return { status: "already", url: link.url, card: brief(other) };
    }
    id = created.id;
    result = { status: "saved", url: link.url, card: brief(created) };
  }
  await forgetDeleted([key]);
  // A lookup that fails leaves the card with its own button to try again.
  if (values.aiRead) await lookUpCards([id]).catch((error: unknown) => console.error("Nutrition lookup failed:", error));
  return result;
}

// ---------------------------------------------------------------------------- undo

export const undoBody = z.strictObject({
  id: z.number().int().positive().max(2_147_483_647),
  /** For a blank card that was filled in: what it was before. */
  blank: z
    .strictObject({
      title: z.string().trim().min(1).max(LIBRARY_LIMITS.title),
      creator: z.string().max(LIBRARY_LIMITS.creator).nullable(),
      problem: z.string().max(500).nullable(),
    })
    .optional(),
});

/** Takes a save back: a new card goes, and a filled-in card is blank again. */
export async function undoSave({ id, blank }: z.infer<typeof undoBody>): Promise<{ undone: true }> {
  const row = await findCard(id);
  if (!row.saved) throw new UserError("That card didn't come from the save button. Delete it from the library instead.");
  if (!blank) {
    await deleteCard(id, { remember: false });
  } else {
    await (await getDb())
      .update(libraryCards)
      .set({
        title: blank.title,
        creator: blank.creator,
        readProblem: blank.problem,
        summary: "",
        ingredients: [],
        tags: [],
        cuisine: null,
        cookMinutes: null,
        mealTypes: [],
        sourceLines: [],
        partial: false,
        keywords: [],
        category: [],
        course: "main",
        check: null,
        servings: null,
        recipeData: null,
        aiRead: false,
        saved: false,
        macrosPerServing: null,
      })
      .where(mine(libraryCards, eq(libraryCards.id, id)));
  }
  return { undone: true };
}
