// Batch prep: templates, planned batches, making them and undoing that. Makes no AI calls;
// FoodData Central only for foods not looked up before.
import { asc, count, desc, eq } from "drizzle-orm";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { getDb, type Db } from "@/lib/db";
import { pantryItems, prepBatches, prepRecipes, prepSeed } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { findViolations } from "@/lib/household/match";
import type { Person } from "@/lib/household/types";
import { matchFoods } from "@/lib/nutrition/engine";
import { addDays } from "@/lib/pantry/amounts";
import { listPantry } from "@/lib/pantry/store";
import { PANTRY_LIMITS, type PantryItem } from "@/lib/pantry/types";
import type { Context } from "@/lib/plan/board";
import { changed, previewOf, putBack, putBackStaple, takeOut } from "@/lib/plan/cook";
import { dryGrams, formOfItem, formOfNeed, keysOf } from "@/lib/plan/cover";
import { suggestDeductions } from "@/lib/plan/deduct";
import { formOf, matchKey } from "@/lib/plan/foods";
import { shoppingList, type Need } from "@/lib/plan/shopping";
import { inTurn, loadContext, weekNeeds } from "@/lib/plan/store";
import type { CookEdits } from "@/lib/plan/types";
import { buildBook, countedList, insideOf, textsOf, type PrepBook } from "./book";
import { recipeOf, type BatchRow, type TemplateRow } from "./load";
import {
  coverKeys,
  expectedYield,
  fillGrams,
  mainLine,
  outputName,
  ratioOf,
  rowFor,
  scaled,
  starterRecipe,
  stockKindOf,
  warningFor,
  figuresFor,
} from "./recipe";
import { STARTERS } from "./table";
import {
  hasMainInput,
  PREP_KINDS,
  PREP_LIMITS,
  type BatchView,
  type MadeFrom,
  type MadePreview,
  type PrepRecipe,
  type PrepState,
  type Storage,
  type TemplateDraft,
  type TemplateView,
} from "./types";
import { categoryFor, needsOfBatch } from "./week";

const MADE_SHOWN = 15;

/** Adds the starter templates the first time. Deleted ones stay deleted. */
async function seed(): Promise<void> {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const [first] = await tx.insert(prepSeed).values({ id: 1 }).onConflictDoNothing().returning();
    if (first) await tx.insert(prepRecipes).values(STARTERS.map((item) => ({ ...starterRecipe(item), starter: true })));
  });
}

/** A grain or legume still dry, which nothing prepped can have gone into. */
const isDry = (name: string) => (!!rowFor("grain", name) || !!rowFor("legume", name)) && formOf(name) === "dry";

/** The recipe's own words, and what is inside any prepped food among its inputs. */
function contentsOf(recipe: PrepRecipe, preps: PrepBook): string[] {
  const names = recipe.inputs.map((input) => input.name);
  const inside = insideOf(
    textsOf(recipe),
    names.filter((name) => !isDry(name)),
    preps,
  );
  return [...new Set([...textsOf(recipe), ...inside])];
}

/** "Breaks Sam's Sesame rule (tahini)." */
function breaksFor(texts: readonly string[], people: readonly Person[]): string[] {
  return people.flatMap((person) =>
    findViolations(texts, person.hardRules).map(
      ({ rule, term }) => `Breaks ${person.name}'s ${rule.label} rule (${term}).`,
    ),
  );
}

/** What this week's meals need of what the recipe makes, and what is made already. */
function neededFor(recipe: PrepRecipe, needs: readonly Need[], pantry: readonly PantryItem[]): TemplateView["needed"] {
  const stockKind = stockKindOf(recipe);
  const keys = new Set(coverKeys({ ...recipe, stockKind, names: [recipe.name, outputName(recipe)] }));
  const wanted = needs.filter((need) => keys.has(matchKey(need.name)));
  const ratio = ratioOf(recipe);
  /** In the weight the batch yields: cooked, for grains and legumes. */
  const asMade = (grams: number, form: ReturnType<typeof formOf>) =>
    ratio ? dryGrams(grams, form, ratio) * ratio : grams;
  const grams = wanted.reduce((sum, need) => sum + (need.grams === null ? 0 : asMade(need.grams, formOfNeed(need))), 0);
  if (grams <= 0) return null;

  const have = pantry
    .filter((item) => item.kind === "tracked" && keysOf(item).some((key) => keys.has(key)))
    .filter((item) => !ratio || formOfItem(item) !== "dry")
    .reduce((sum, item) => sum + (item.grams ?? 0), 0);
  const short = grams - have;
  const quarters = Math.ceil((short / recipe.yieldGrams) * 4 - 1e-9) / 4;
  const scale = short <= 0 ? 0 : Math.min(PREP_LIMITS.maxScale, Math.max(PREP_LIMITS.minScale, quarters));
  return { grams: Math.round(grams), haveGrams: Math.round(have), scale };
}

function templateView(row: TemplateRow, ctx: Context, needs: readonly Need[]): TemplateView {
  const recipe = recipeOf(row);
  return {
    ...recipe,
    id: row.id,
    starter: row.starter,
    breaks: breaksFor(contentsOf(recipe, ctx.preps), ctx.people),
    warning: warningFor(recipe.inputs),
    needed: neededFor(recipe, needs, ctx.pantry),
  };
}

/** The inputs of one batch that the pantry doesn't have, or not enough of. */
function missingFor(recipe: PrepRecipe, pantry: readonly PantryItem[]) {
  const keys = new Set(recipe.inputs.map((input) => matchKey(input.name)));
  return shoppingList([], pantry, { needs: needsOfBatch(recipe), coming: [] })
    .filter((entry) => keys.has(entry.key))
    .map(({ name, qty, unit }) => ({ name, qty, unit }));
}

function batchView(row: BatchRow, ctx: Context): BatchView {
  const recipe = scaled(row.recipe, row.scale);
  const texts = row.madeFrom ? [row.madeFrom.recipeName, ...row.names, ...row.madeFrom.contents] : contentsOf(recipe, ctx.preps);
  return {
    id: row.id,
    recipe,
    scale: row.scale,
    status: row.status,
    week: row.weekStart,
    storage: row.storage,
    madeOn: row.madeAt,
    missing: row.status === "planned" ? missingFor(recipe, ctx.pantry) : [],
    breaks: breaksFor(texts, ctx.people),
    warning: warningFor(recipe.inputs),
  };
}

async function stateOf(week: string): Promise<PrepState> {
  await seed();
  const db = await getDb();
  const ctx = await loadContext();
  const { planned, needs } = await weekNeeds(week, ctx);
  const [templates, waiting, made] = await Promise.all([
    db.select().from(prepRecipes).orderBy(asc(prepRecipes.id)),
    db.select().from(prepBatches).where(eq(prepBatches.status, "planned")).orderBy(asc(prepBatches.id)),
    db
      .select()
      .from(prepBatches)
      .where(eq(prepBatches.status, "made"))
      .orderBy(desc(prepBatches.madeAt), desc(prepBatches.id))
      .limit(MADE_SHOWN),
  ]);
  return {
    week,
    weekPlanned: planned,
    templates: templates
      .toSorted((a, b) => PREP_KINDS.indexOf(a.kind) - PREP_KINDS.indexOf(b.kind) || a.id - b.id)
      .map((row) => templateView(row, ctx, needs)),
    batches: [...waiting, ...made].map((row) => batchView(row, ctx)),
    units: ctx.settings.units,
  };
}

export const getPrepState = (week: string) => inTurn(() => stateOf(week));

/**
 * Looks up the foods this recipe will be counted as, for the ones not matched before. A lookup
 * that fails leaves a button on the meal to try again.
 */
async function lookUp(recipe: PrepRecipe): Promise<void> {
  const book = buildBook({ stocked: [], made: [], templates: [], planned: [{ recipe, names: [] }] });
  const name = outputName(recipe);
  const items = countedList([{ name, grams: recipe.yieldGrams, query: name }], book);
  await matchFoods(items);
}

// Templates.

const gone = () => new UserError("That template is no longer there.", 404);

async function findTemplate(id: number): Promise<TemplateRow> {
  await seed();
  const [row] = await (await getDb()).select().from(prepRecipes).where(eq(prepRecipes.id, id));
  if (!row) throw gone();
  return row;
}

/** The recipe to save: weights filled in, and its figures marked if they are only defaults. */
export function complete(draft: TemplateDraft): PrepRecipe {
  const mainInput = draft.mainInput.toLowerCase();
  const { name, kind, inputs, minutes, fridgeDays, freezerDays, note } = draft;
  // Named one by one, so that nothing else (an id, say) can be written to the row.
  const fields = { name, kind, inputs, minutes, fridgeDays, freezerDays, note };
  const filled = fillGrams({ ...fields, mainInput, yieldGrams: draft.yieldGrams ?? 1, guess: false });
  // A dressing or sauce needn't be built around anything: a main ingredient taken out is dropped.
  if (!hasMainInput(filled.kind) && !mainLine(filled)) filled.mainInput = "";
  if (hasMainInput(filled.kind)) {
    if (!mainInput) throw new UserError("Choose what it is made from.");
    if (!mainLine(filled)) throw new UserError(`Keep ${mainInput} among the inputs, with its amount.`);
  }
  const recipe = { ...filled, yieldGrams: draft.yieldGrams ?? expectedYield(filled) };
  const figures = figuresFor(recipe.kind, recipe.mainInput);
  const defaults =
    recipe.minutes === figures.minutes &&
    recipe.fridgeDays === figures.fridgeDays &&
    recipe.freezerDays === figures.freezerDays &&
    recipe.yieldGrams === expectedYield(recipe);
  return { ...recipe, guess: defaults && !rowFor(recipe.kind, recipe.mainInput) };
}

/** The weight the yield follows: the main ingredient's, or else everything's. */
const basis = (recipe: PrepRecipe) =>
  (hasMainInput(recipe.kind) ? mainLine(recipe)?.grams : null) ??
  recipe.inputs.reduce((sum, input) => sum + (input.grams ?? 0), 0);

/** A yield left alone keeps pace with the amounts, whatever figure it was set to. */
function revised(old: PrepRecipe, draft: TemplateDraft): PrepRecipe {
  const next = complete(draft);
  const before = basis(old);
  if (draft.yieldGrams !== null || next.mainInput !== old.mainInput || before <= 0) return next;
  const yieldGrams = Math.min(PREP_LIMITS.maxYield, Math.max(1, Math.round((old.yieldGrams * basis(next)) / before)));
  return { ...next, yieldGrams, guess: old.guess };
}

async function roomForTemplate(db: Db): Promise<void> {
  const [{ total }] = await db.select({ total: count() }).from(prepRecipes);
  if (total >= PREP_LIMITS.templates) {
    throw new UserError(`You have ${PREP_LIMITS.templates} templates, which is the most. Delete one first.`);
  }
}

export const createTemplate = (week: string, draft: TemplateDraft) =>
  inTurn(async () => {
    await seed();
    const db = await getDb();
    await roomForTemplate(db);
    await db.insert(prepRecipes).values(complete(draft));
    return stateOf(week);
  });

export const updateTemplate = (week: string, id: number, draft: TemplateDraft) =>
  inTurn(async () => {
    const old = recipeOf(await findTemplate(id));
    await (await getDb())
      .update(prepRecipes)
      .set({ ...revised(old, draft), starter: false })
      .where(eq(prepRecipes.id, id));
    return stateOf(week);
  });

export const copyTemplate = (week: string, id: number) =>
  inTurn(async () => {
    const row = await findTemplate(id);
    const db = await getDb();
    await roomForTemplate(db);
    const name = `${row.name.slice(0, PREP_LIMITS.name - 5)} copy`;
    await db.insert(prepRecipes).values({ ...recipeOf(row), name });
    return stateOf(week);
  });

export const deleteTemplate = (week: string, id: number) =>
  inTurn(async () => {
    await findTemplate(id);
    await (await getDb()).delete(prepRecipes).where(eq(prepRecipes.id, id));
    return stateOf(week);
  });

// Batches.

const noBatch = () => new UserError("That batch is no longer there.", 404);

async function findPlanned(id: number): Promise<BatchRow> {
  const [row] = await (await getDb()).select().from(prepBatches).where(eq(prepBatches.id, id));
  if (!row) throw noBatch();
  if (row.status !== "planned") throw new UserError("That batch is already made.");
  return row;
}

export const planBatch = (week: string, recipeId: number, scale: number) =>
  inTurn(async () => {
    const template = await findTemplate(recipeId);
    const db = await getDb();
    const [{ total }] = await db.select({ total: count() }).from(prepBatches).where(eq(prepBatches.status, "planned"));
    if (total >= PREP_LIMITS.plannedBatches) {
      throw new UserError(`${PREP_LIMITS.plannedBatches} batches are planned already. Make or remove one first.`);
    }
    const recipe = recipeOf(template);
    await db.insert(prepBatches).values({ recipeId, recipe, scale, weekStart: week });
    await lookUp(recipe);
    return stateOf(week);
  });

export const scaleBatch = (week: string, id: number, scale: number) =>
  inTurn(async () => {
    await findPlanned(id);
    await (await getDb()).update(prepBatches).set({ scale }).where(eq(prepBatches.id, id));
    return stateOf(week);
  });

export const removeBatch = (week: string, id: number) =>
  inTurn(async () => {
    await findPlanned(id);
    await (await getDb()).delete(prepBatches).where(eq(prepBatches.id, id));
    return stateOf(week);
  });

/** What making the batch would take from the pantry. Changes nothing. */
export const makePreview = (id: number): Promise<MadePreview> =>
  inTurn(async () => {
    const batch = await findPlanned(id);
    const recipe = scaled(batch.recipe, batch.scale);
    const pantry = await listPantry();
    const suggestion = suggestDeductions(needsOfBatch(recipe), pantry, true);
    return {
      ...previewOf(recipe.name, 1, pantry, suggestion),
      yieldGrams: recipe.yieldGrams,
      fridgeDays: recipe.fridgeDays,
      freezerDays: recipe.freezerDays,
      warning: warningFor(recipe.inputs),
    };
  });

export interface Made extends CookEdits {
  storage: Storage;
  /** What it came to, if weighed. */
  yieldGrams?: number;
  /** The phone's date, which the use-by date counts from. */
  today: string;
}

/** Takes the inputs out of the pantry and puts the result in, with what it was made from. */
export const makeBatch = (week: string, id: number, made: Made) =>
  inTurn(async () => {
    const batch = await findPlanned(id);
    const recipe = scaled(batch.recipe, batch.scale);
    const days = made.storage === "freezer" ? recipe.freezerDays : recipe.fridgeDays;
    if (days === null) throw new UserError("This one isn't for the freezer.");

    const db = await getDb();
    const { preps } = await loadContext();
    const suggestion = suggestDeductions(needsOfBatch(recipe), await listPantry(), true);
    const takes = made.takes ?? [...suggestion.takes].map(([itemId, qty]) => ({ itemId, qty }));
    const grams = made.yieldGrams ?? recipe.yieldGrams;
    const name = outputName(recipe).slice(0, PANTRY_LIMITS.nameLength);

    await db.transaction(async (tx) => {
      const [now] = await tx.select().from(prepBatches).where(eq(prepBatches.id, id)).for("update");
      if (!now || now.status !== "planned") throw changed();
      const { deductions, contents } = await takeOut(tx, takes, made.staples ?? []);
      const madeFrom: MadeFrom = {
        batchId: id,
        recipeName: recipe.name,
        kind: recipe.kind,
        mainInput: recipe.mainInput,
        stockKind: stockKindOf(recipe),
        ratio: ratioOf(recipe),
        // Everything that went in, or may have: what the recipe lists and what was taken.
        contents: [
          ...new Set([
            ...contentsOf(recipe, preps),
            ...deductions.items.map((item) => item.before.name),
            ...suggestion.staples.map((item) => item.name),
            ...contents,
          ]),
        ],
        inputs: recipe.inputs,
        yieldGrams: grams,
      };
      const added = { qty: grams, unit: "g" as const, grams };
      const [item] = await tx
        .insert(pantryItems)
        .values({
          name,
          normalizedName: normalizeIngredientName(name),
          category: categoryFor(recipe.kind, made.storage),
          kind: "tracked",
          ...added,
          status: "in",
          useBy: addDays(made.today, days),
          source: "prep",
          madeFrom,
        })
        .returning();
      await tx
        .update(prepBatches)
        .set({
          status: "made",
          storage: made.storage,
          madeAt: made.today,
          pantryItemId: item.id,
          madeFrom,
          deductions: { ...deductions, added },
          names: [...new Set([...batch.names, name])],
          undoneAt: null,
        })
        .where(eq(prepBatches.id, id));
    });
    await lookUp(recipe);
    return stateOf(week);
  });

/** Takes back "made": the result leaves the pantry and the inputs go back exactly. */
export const undoBatch = (week: string, id: number) =>
  inTurn(async () => {
    const db = await getDb();
    await db.transaction(async (tx) => {
      const [batch] = await tx.select().from(prepBatches).where(eq(prepBatches.id, id)).for("update");
      if (!batch) throw noBatch();
      if (batch.status !== "made" || !batch.deductions) throw new UserError("That batch isn't marked made.");
      const [item] = batch.pantryItemId
        ? await tx.select().from(pantryItems).where(eq(pantryItems.id, batch.pantryItemId)).for("update")
        : [];
      const { added } = batch.deductions;
      // Putting the inputs back for food already eaten would count it twice.
      if (!item || item.qty !== added.qty || item.unit !== added.unit || item.grams !== added.grams) {
        throw new UserError(
          "Some of it has been used or changed since, so this can't be undone. Undo the meal that used it first, or correct the pantry by hand.",
        );
      }
      await tx.delete(pantryItems).where(eq(pantryItems.id, item.id));
      for (const taken of batch.deductions.items) await putBack(tx, taken);
      for (const staple of batch.deductions.staples) await putBackStaple(tx, staple);
      await tx
        .update(prepBatches)
        .set({
          status: "planned",
          storage: null,
          madeAt: null,
          pantryItemId: null,
          madeFrom: null,
          deductions: null,
          undoneAt: new Date(),
        })
        .where(eq(prepBatches.id, id));
    });
    return stateOf(week);
  });
