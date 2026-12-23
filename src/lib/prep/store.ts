import { mine } from "@/lib/auth/current-user";
// Batch prep: templates, planned batches, making them and undoing that. Makes no AI calls;
// FoodData Central only for foods not looked up before.
import { asc, count, desc, eq } from "drizzle-orm";
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { getDb, type Db } from "@/lib/db";
import { pantryItems, prepBatches, prepRecipes, prepSeed } from "@/lib/db/schema";
import { UserError } from "@/lib/errors";
import { findViolations } from "@/lib/household/match";
import { getHousehold } from "@/lib/household/store";
import type { Person } from "@/lib/household/types";
import { matchFoods } from "@/lib/nutrition/engine";
import { addDays } from "@/lib/pantry/amounts";
import { listPantry } from "@/lib/pantry/store";
import { PANTRY_LIMITS, type PantryItem } from "@/lib/pantry/types";
import type { Context } from "@/lib/plan/board";
import { changed, previewOf, putBack, putBackStaple, takeOut } from "@/lib/plan/cook";
import { formOfItem, formOfNeed, keysOf } from "@/lib/plan/cover";
import { suggestDeductions, type Suggestion } from "@/lib/plan/deduct";
import { isWater, matchKey } from "@/lib/plan/foods";
import { cannotEat, weekPreps } from "@/lib/plan/preps";
import { shoppingList, type Need } from "@/lib/plan/shopping";
import { inTurn, loadContext, weekNeeds } from "@/lib/plan/store";
import type { CookEdits } from "@/lib/plan/types";
import { buildBook, contentsOf, countedList } from "./book";
import { recipeOf, type BatchRow, type TemplateRow } from "./load";
import {
  canReplace,
  coverKeys,
  expected,
  expectedYield,
  fillGrams,
  mainLine,
  methodsFor,
  outputName,
  preferredMethod,
  ratioOf,
  readyToEat,
  scaled,
  starterRecipe,
  stockKindOf,
  withMethod,
} from "./recipe";
import { measureOf, yieldCup } from "./measure";
import { safetyNote, warningFor } from "./safety";
import { STARTERS } from "./table";
import {
  changesWeight,
  fridgeOnly,
  hasMainInput,
  maxFridgeDays,
  METHOD_LABELS,
  PREP_KINDS,
  PREP_LIMITS,
  type BatchView,
  type MadeFrom,
  type MainTake,
  type MadePreview,
  type PrepChoice,
  type PartTake,
  type PrepChoices,
  type PrepInput,
  type PrepRecipe,
  type PrepState,
  type Storage,
  type TemplateDraft,
  type TemplateView,
} from "./types";
import { dryEach, mainUsed, partUsed, usualYield } from "./used";
import { categoryFor, needsOfBatch, windowOf } from "./week";

const MADE_SHOWN = 15;

const equipmentNow = async () => (await getHousehold()).settings.equipment;

/**
 * Adds each wave of starter templates the first time (deleted ones stay deleted), and keeps the
 * starters nobody has changed on the cooking method that suits the household's equipment.
 */
async function seed(): Promise<void> {
  const db = await getDb();
  const equipment = await equipmentNow();
  await db.transaction(async (tx) => {
    for (const wave of [1, 2, 3]) {
      const [first] = await tx.insert(prepSeed).values({ id: wave }).onConflictDoNothing().returning();
      const starters = STARTERS.filter((item) => (item.wave ?? 1) === wave);
      if (first) {
        await tx.insert(prepRecipes).values(starters.map((item) => ({ ...starterRecipe(item, equipment), starter: true })));
      }
    }
    for (const row of await tx.select().from(prepRecipes).where(mine(prepRecipes, eq(prepRecipes.starter, true)))) {
      // Mixes and breakfasts keep the method they were written for.
      if (row.kind === "other") continue;
      const method = preferredMethod(row.kind, row.mainInput, equipment);
      if (method === row.method) continue;
      await tx.update(prepRecipes).set(withMethod(recipeOf(row), method)).where(mine(prepRecipes, eq(prepRecipes.id, row.id)));
    }
  });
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
  const stocked = pantry
    .filter((item) => item.kind === "tracked" && keysOf(item).some((key) => keys.has(key)))
    .filter((item) => !ratio || formOfItem(item) !== "dry");
  const have = stocked.reduce((sum, item) => sum + (item.grams ?? 0), 0);

  const weight = (list: readonly Need[]) => list.reduce((sum, need) => sum + (need.grams ?? 0), 0);
  let grams: number;
  if (ratio) {
    // A need for cooked weight is met gram for gram. A dry one is met by what each batch's
    // own cooked weight stands for.
    let cooked = weight(wanted.filter((need) => formOfNeed(need) !== "dry"));
    let dry = weight(wanted.filter((need) => formOfNeed(need) === "dry"));
    // Said in the weight of what is there, then of what the recipe would add.
    grams = 0;
    for (const item of stocked) {
      const own = item.madeFrom?.ratio ?? ratio;
      const asIs = Math.min(cooked, item.grams ?? 0);
      const used = Math.min(dry, ((item.grams ?? 0) - asIs) / own);
      cooked -= asIs;
      dry -= used;
      grams += asIs + used * own;
    }
    grams += cooked + dry * ratio;
  } else {
    grams = weight(wanted);
  }
  if (grams <= 0) return null;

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
    methods: methodsFor(recipe.kind, recipe.mainInput),
    breaks: breaksFor(contentsOf(recipe, ctx.preps), ctx.people),
    warning: warningFor(recipe.inputs, recipe.kind),
    safety: safetyNote(recipe.kind, recipe.mainInput, recipe.inputs),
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

const readyOn = (made: string, readyDays: number) => (readyDays > 0 ? addDays(made, readyDays) : null);

function batchView(row: BatchRow, ctx: Context): BatchView {
  const recipe = scaled(row.recipe, row.scale);
  const texts = row.madeFrom ? [row.madeFrom.recipeName, ...row.names, ...row.madeFrom.contents] : contentsOf(recipe, ctx.preps);
  return {
    id: row.id,
    recipe,
    scale: row.scale,
    status: row.status,
    week: row.weekStart,
    prepDate: row.prepDate ?? row.weekStart,
    storage: row.storage,
    madeOn: row.madeAt,
    readyOn: row.madeFrom?.readyOn ?? null,
    missing: row.status === "planned" ? missingFor(recipe, ctx.pantry) : [],
    breaks: breaksFor(texts, ctx.people),
    warning: warningFor(recipe.inputs, recipe.kind),
    safety: safetyNote(recipe.kind, recipe.mainInput, recipe.inputs),
  };
}

async function stateOf(week: string): Promise<PrepState> {
  await seed();
  const db = await getDb();
  const ctx = await loadContext();
  const { planned, needs } = await weekNeeds(week, ctx);
  const [templates, waiting, made] = await Promise.all([
    db.select().from(prepRecipes).where(mine(prepRecipes)).orderBy(asc(prepRecipes.id)),
    db.select().from(prepBatches).where(mine(prepBatches, eq(prepBatches.status, "planned"))).orderBy(asc(prepBatches.id)),
    db
      .select()
      .from(prepBatches)
      .where(mine(prepBatches, eq(prepBatches.status, "made")))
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

/** What "Plan my week" offers to build the week around. */
export const getPrepChoices = (week: string): Promise<PrepChoices> =>
  inTurn(async () => {
    await seed();
    const db = await getDb();
    const ctx = await loadContext();
    const templates = await db.select().from(prepRecipes).where(mine(prepRecipes)).orderBy(asc(prepRecipes.id));
    const made = weekPreps(week, ctx)
      .filter((prep) => prep.status === "made")
      .map((prep): PrepChoice => {
        const item = ctx.pantry.find((entry) => entry.madeFrom?.batchId === prep.id)!;
        return {
          batchId: prep.id,
          name: prep.name,
          status: "made",
          kind: item.madeFrom!.kind,
          grams: prep.grams,
          makeOn: null,
          onThisWeek: true,
          ticked: !prep.frozen,
          frozen: prep.frozen,
          readyDays: 0,
          readyOn: prep.from,
          useBy: prep.until,
          breaks: cannotEat(prep, ctx),
        };
      });
    const planned = ctx.planned
      .filter((batch) => batch.week <= week)
      .map((batch): PrepChoice => {
        const { recipe } = batch;
        const onThisWeek = batch.week === week;
        const name = outputName(recipe);
        const window = windowOf(recipe, onThisWeek ? batch.prepDate : week);
        return {
          batchId: batch.id,
          name,
          status: "planned",
          kind: recipe.kind,
          grams: recipe.yieldGrams,
          makeOn: onThisWeek ? batch.prepDate : week,
          onThisWeek,
          ticked: onThisWeek,
          frozen: false,
          readyDays: recipe.readyDays,
          readyOn: recipe.readyDays ? window.from : null,
          useBy: window.until,
          breaks: cannotEat({ name, texts: [name, ...contentsOf(recipe, ctx.preps)] }, ctx),
        };
      });
    return {
      week,
      made,
      planned,
      templates: templates
        .toSorted((a, b) => PREP_KINDS.indexOf(a.kind) - PREP_KINDS.indexOf(b.kind) || a.id - b.id)
        .map((row) => {
          const recipe = recipeOf(row);
          return {
            id: row.id,
            name: row.name,
            kind: row.kind,
            readyDays: row.readyDays,
            breaks: cannotEat({ name: row.name, texts: contentsOf(recipe, ctx.preps) }, ctx),
            warning: warningFor(recipe.inputs, recipe.kind),
          };
        }),
      units: ctx.settings.units,
    };
  });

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
  const [row] = await (await getDb()).select().from(prepRecipes).where(mine(prepRecipes, eq(prepRecipes.id, id)));
  if (!row) throw gone();
  return row;
}

/** The recipe to save: weights filled in, and its figures marked if they are only defaults. */
export function complete(draft: TemplateDraft, equipment?: readonly string[]): PrepRecipe {
  const mainInput = draft.mainInput.toLowerCase();
  const { name, kind, inputs, minutes, fridgeDays, note } = draft;
  const method = draft.method ?? preferredMethod(kind, mainInput, equipment);
  if (!methodsFor(kind, mainInput).includes(method)) {
    throw new UserError(`${METHOD_LABELS[method]} doesn't suit this. Choose another method.`);
  }
  if (fridgeDays > maxFridgeDays(kind)) {
    throw new UserError(`The days in the fridge can be up to ${maxFridgeDays(kind)}.`);
  }
  const readyDays = kind === "ferment" ? (draft.readyDays ?? expected({ ...draft, method, readyDays: 0, yieldGrams: 1, guess: false }).readyDays) : 0;
  if (kind === "ferment" && readyDays < 1) throw new UserError("Say how many days it takes to ferment.");
  // Pickles and ferments are fridge food: nothing here is canned or frozen.
  const freezerDays = fridgeOnly(kind) ? null : draft.freezerDays;
  // Named one by one, so that nothing else (an id, say) can be written to the row.
  const breakfast = !!draft.breakfast;
  const portions = breakfast ? (draft.portions ?? null) : null;
  if (breakfast && (!portions || portions < 1)) throw new UserError("Say how many servings a batch makes.");
  const fields = {
    ...{ name, kind, method, inputs, minutes, readyDays, fridgeDays, freezerDays, note, breakfast, portions },
    // Left out, a saved figure stays as it is.
    ...(draft.bowlGrams !== undefined && { bowlGrams: draft.bowlGrams }),
  };
  const filled = fillGrams({ ...fields, mainInput, yieldGrams: draft.yieldGrams ?? 1, guess: false });
  // A dressing or sauce needn't be built around anything: a main ingredient taken out is dropped.
  if (!hasMainInput(filled.kind) && !mainLine(filled)) filled.mainInput = "";
  if (hasMainInput(filled.kind)) {
    if (!mainInput) throw new UserError("Choose what it is made from.");
    if (!mainLine(filled)) throw new UserError(`Keep ${mainInput} among the inputs, with its amount.`);
  }
  const recipe = { ...filled, yieldGrams: draft.yieldGrams ?? expectedYield(filled) };
  const figures = expected(recipe);
  const defaults =
    recipe.minutes === figures.minutes &&
    recipe.readyDays === figures.readyDays &&
    recipe.fridgeDays === figures.fridgeDays &&
    recipe.freezerDays === figures.freezerDays &&
    recipe.yieldGrams === figures.yieldGrams;
  return { ...recipe, guess: defaults && figures.unknown };
}

/** The weight the yield follows: the main ingredient's, or else everything's. */
const basis = (recipe: PrepRecipe) =>
  (hasMainInput(recipe.kind) ? mainLine(recipe)?.grams : null) ??
  recipe.inputs.reduce((sum, input) => sum + (input.grams ?? 0), 0);

/** A yield left alone keeps pace with the amounts, whatever figure it was set to. */
function revised(old: PrepRecipe, draft: TemplateDraft, equipment: readonly string[]): PrepRecipe {
  const next = complete({ ...draft, method: draft.method ?? old.method, readyDays: draft.readyDays ?? old.readyDays }, equipment);
  const before = basis(old);
  // Another ingredient or method has its own figure.
  if (draft.yieldGrams !== null || next.mainInput !== old.mainInput || next.method !== old.method || before <= 0) {
    return next;
  }
  const yieldGrams = Math.min(PREP_LIMITS.maxYield, Math.max(1, Math.round((old.yieldGrams * basis(next)) / before)));
  return { ...next, yieldGrams, guess: old.guess };
}

async function roomForTemplate(db: Db): Promise<void> {
  const [{ total }] = await db.select({ total: count() }).from(prepRecipes).where(mine(prepRecipes));
  if (total >= PREP_LIMITS.templates) {
    throw new UserError(`You have ${PREP_LIMITS.templates} templates, which is the most. Delete one first.`);
  }
}

export const createTemplate = (week: string, draft: TemplateDraft) =>
  inTurn(async () => {
    await seed();
    const db = await getDb();
    await roomForTemplate(db);
    await db.insert(prepRecipes).values(complete(draft, await equipmentNow()));
    return stateOf(week);
  });

export const updateTemplate = (week: string, id: number, draft: TemplateDraft) =>
  inTurn(async () => {
    const old = recipeOf(await findTemplate(id));
    await (await getDb())
      .update(prepRecipes)
      .set({ ...revised(old, draft, await equipmentNow()), starter: false })
      .where(mine(prepRecipes, eq(prepRecipes.id, id)));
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
    await (await getDb()).delete(prepRecipes).where(mine(prepRecipes, eq(prepRecipes.id, id)));
    return stateOf(week);
  });

// Batches.

const noBatch = () => new UserError("That batch is no longer there.", 404);

async function findPlanned(id: number): Promise<BatchRow> {
  const [row] = await (await getDb()).select().from(prepBatches).where(mine(prepBatches, eq(prepBatches.id, id)));
  if (!row) throw noBatch();
  if (row.status !== "planned") throw new UserError("That batch is already made.");
  return row;
}

/** The day asked for, if it is in the week; else the Monday. */
const dayOf = (week: string, day: string | undefined) => (day && day >= week && day <= addDays(week, 6) ? day : week);

export const planBatch = (week: string, recipeId: number, scale: number, day?: string) =>
  inTurn(async () => {
    const template = await findTemplate(recipeId);
    const db = await getDb();
    const [{ total }] = await db.select({ total: count() }).from(prepBatches).where(mine(prepBatches, eq(prepBatches.status, "planned")));
    if (total >= PREP_LIMITS.plannedBatches) {
      throw new UserError(`${PREP_LIMITS.plannedBatches} batches are planned already. Make or remove one first.`);
    }
    const recipe = recipeOf(template);
    await db.insert(prepBatches).values({ recipeId, recipe, scale, weekStart: week, prepDate: dayOf(week, day) });
    await lookUp(recipe);
    return stateOf(week);
  });

export const scaleBatch = (week: string, id: number, scale: number) =>
  inTurn(async () => {
    await findPlanned(id);
    await (await getDb()).update(prepBatches).set({ scale }).where(mine(prepBatches, eq(prepBatches.id, id)));
    return stateOf(week);
  });

export const setPrepDay = (week: string, id: number, day: string) =>
  inTurn(async () => {
    const batch = await findPlanned(id);
    if (dayOf(batch.weekStart, day) !== day) throw new UserError("Choose a day in the week it is planned for.");
    await (await getDb()).update(prepBatches).set({ prepDate: day }).where(mine(prepBatches, eq(prepBatches.id, id)));
    return stateOf(week);
  });

export const removeBatch = (week: string, id: number) =>
  inTurn(async () => {
    await findPlanned(id);
    await (await getDb()).delete(prepBatches).where(mine(prepBatches, eq(prepBatches.id, id)));
    return stateOf(week);
  });

/** For a grain, legume or protein: what the pantry holds of what it is cooked from. */
function mainTake(recipe: PrepRecipe, pantry: readonly PantryItem[], suggestion: Suggestion): MainTake | null {
  const line = changesWeight(recipe.kind) ? mainLine(recipe) : null;
  if (!line) return null;
  const key = matchKey(line.name);
  const others = new Set(recipe.inputs.filter((input) => input !== line).map((input) => matchKey(input.name)));
  const counts = (item: PantryItem) => {
    if (item.kind !== "tracked") return false;
    const keys = keysOf(item);
    // Taken through "Used something else?", such as basmati for white rice.
    return keys.includes(key) || (!keys.some((own) => others.has(own)) && canReplace(recipe.kind, line.name, item.name));
  };
  const usual = ratioOf(recipe);
  return {
    name: line.name,
    grams: line.grams,
    yieldGrams: recipe.yieldGrams,
    short: suggestion.short.includes(line.name) || suggestion.missing.includes(line.name),
    items: pantry.filter(counts).map((item) => {
      const each = measureOf(item).each;
      // Ready to eat is cooked weight: it stands for its weight over the cooked-to-dry ratio.
      const ready = formOfItem(item) !== "dry" || readyToEat(recipe.kind, line.name, item.name, item.unit);
      const ratio = item.madeFrom?.ratio ?? usual;
      const entry = { itemId: item.id, name: item.name, own: keysOf(item).includes(key), ready, weightEach: each, ratio };
      return { ...entry, gramsEach: dryEach(entry, ready) };
    }),
  };
}

/**
 * The other inputs the pantry holds some of, so that what is taken of each decides what counts
 * as used. An input made of nothing tracked, or named twice, keeps the recipe's amount.
 */
function partsOf(recipe: PrepRecipe, pantry: readonly PantryItem[]): PartTake[] {
  const main = changesWeight(recipe.kind) ? mainLine(recipe) : null;
  const keyOf = (input: PrepInput) => matchKey(input.name);
  const full = expected(recipe).yieldGrams;
  const scale = full > 0 ? recipe.yieldGrams / full : 1;
  const parts: PartTake[] = [];
  for (const input of recipe.inputs) {
    if (input === main || isWater(input.name) || !input.grams) continue;
    const key = keyOf(input);
    if (recipe.inputs.filter((other) => keyOf(other) === key).length > 1) continue;
    const items = pantry.filter((item) => item.kind === "tracked" && keysOf(item).includes(key));
    if (!items.length) continue;
    const without = { ...recipe, inputs: recipe.inputs.map((other) => (other === input ? { ...other, grams: 0 } : other)) };
    parts.push({
      name: input.name,
      grams: input.grams,
      yieldGrams: Math.max(0, Math.round((full - expected(without).yieldGrams) * scale * 100) / 100),
      items: items.map((item) => ({ itemId: item.id, name: item.name, gramsEach: measureOf(item).each })),
    });
  }
  return parts;
}

/**
 * The recipe's inputs as they went in: the main ingredient at the weight really used, and each
 * other input at the amount taken, unless that isn't known (then it is the recipe's amount).
 */
function inputsUsed(
  recipe: PrepRecipe,
  used: number | null,
  parts: readonly PartTake[],
  takes: NonNullable<CookEdits["takes"]>,
): PrepRecipe["inputs"] {
  const line = changesWeight(recipe.kind) ? mainLine(recipe) : null;
  const scaledTo = (input: PrepRecipe["inputs"][number], grams: number) => ({
    ...input,
    qty: input.qty !== null && input.grams ? Math.round(((input.qty * grams) / input.grams) * 1000) / 1000 : input.qty,
    grams,
  });
  return recipe.inputs.map((input) => {
    if (input === line) return used === null || used === input.grams ? input : scaledTo(input, used);
    const part = parts.find((one) => one.name === input.name && one.grams === input.grams);
    const grams = part && partUsed(part, takes);
    return part && grams !== input.grams ? scaledTo(input, grams!) : input;
  });
}

/** What making the batch would take from the pantry. Changes nothing. */
export const makePreview = (id: number): Promise<MadePreview> =>
  inTurn(async () => {
    const batch = await findPlanned(id);
    const recipe = scaled(batch.recipe, batch.scale);
    const pantry = await listPantry();
    const suggestion = suggestDeductions(needsOfBatch(recipe), pantry, true);
    return {
      ...previewOf(recipe.name, 1, pantry, suggestion),
      measures: Object.fromEntries(pantry.filter((item) => item.kind === "tracked").map((item) => [item.id, measureOf(item)])),
      yieldCup: yieldCup(recipe),
      kind: recipe.kind,
      yieldGrams: recipe.yieldGrams,
      main: mainTake(recipe, pantry, suggestion),
      parts: partsOf(recipe, pantry),
      readyDays: recipe.readyDays,
      fridgeDays: recipe.fridgeDays,
      freezerDays: recipe.freezerDays,
      warning: warningFor(recipe.inputs, recipe.kind),
      safety: safetyNote(recipe.kind, recipe.mainInput, recipe.inputs),
    };
  });

export interface Made extends Omit<CookEdits, "takes"> {
  requestId?: string;
  /**
   * What to take, in each entry's unit. `cooked` is the "Already cooked" switch for an entry
   * taken as the main ingredient: true counts its weight as cooked, false as dry or raw. Left
   * out, the guess from the entry's name and unit stands. The switch is never overridden.
   */
  takes?: { itemId: number; qty: number; cooked?: boolean }[];
  storage: Storage;
  /** What it came to, if weighed. */
  yieldGrams?: number;
  /** The phone's date, which the use-by date counts from. */
  today: string;
}

/** Takes the inputs out of the pantry and puts the result in, with what it was made from. */
export const makeBatch = (week: string, id: number, made: Made) =>
  inTurn(async () => {
    const db = await getDb();
    const [batch] = await db.select().from(prepBatches).where(mine(prepBatches, eq(prepBatches.id, id)));
    if (!batch) throw noBatch();
    if (batch.status !== "planned") {
      if (made.requestId && made.requestId === batch.madeFrom?.requestId) return stateOf(week);
      throw new UserError("That batch is already made.");
    }
    const recipe = scaled(batch.recipe, batch.scale);
    const days = made.storage === "freezer" ? recipe.freezerDays : recipe.fridgeDays;
    if (days === null) throw new UserError("This one isn't for the freezer.");

    const { preps } = await loadContext();
    const pantry = await listPantry();
    const suggestion = suggestDeductions(needsOfBatch(recipe), pantry, true);
    const takes = made.takes ?? [...suggestion.takes].map(([itemId, qty]) => ({ itemId, qty }));
    const main = mainTake(recipe, pantry, suggestion);
    for (const take of takes) {
      if ("cooked" in take && take.cooked !== undefined && !main?.items.some((one) => one.itemId === take.itemId)) {
        throw new UserError("Only food taken as the main ingredient can be marked cooked or dry.");
      }
    }
    const parts = partsOf(recipe, pantry);
    const grams = made.yieldGrams ?? usualYield(main, takes, recipe.yieldGrams, parts);
    // What it came to over what went in: this batch's own cooked-to-dry ratio.
    const used = main && mainUsed(main, takes);
    const usual = ratioOf(recipe);
    const ratio = usual && used ? grams / used : usual;
    const name = outputName(recipe).slice(0, PANTRY_LIMITS.nameLength);

    await db.transaction(async (tx) => {
      const [now] = await tx.select().from(prepBatches).where(mine(prepBatches, eq(prepBatches.id, id))).for("update");
      if (!now || now.status !== "planned") throw changed();
      const { deductions, contents } = await takeOut(tx, takes, made.staples ?? []);
      const madeFrom: MadeFrom = {
        ...(made.requestId && { requestId: made.requestId }),
        batchId: id,
        recipeName: recipe.name,
        kind: recipe.kind,
        mainInput: recipe.mainInput,
        stockKind: stockKindOf(recipe),
        ratio,
        // Everything that went in, or may have: what the recipe lists and what was taken.
        contents: [
          ...new Set([
            ...contentsOf(recipe, preps),
            ...deductions.items.map((item) => item.before.name),
            ...suggestion.staples.map((item) => item.name),
            ...contents,
          ]),
        ],
        inputs: inputsUsed(recipe, used, parts, takes),
        yieldGrams: grams,
        madeOn: made.today,
        readyOn: readyOn(made.today, recipe.readyDays),
        ...(recipe.breakfast && recipe.portions ? { breakfast: true, portions: recipe.portions } : {}),
      };
      const added = { qty: grams, unit: "g" as const, grams };
      const [item] = await tx
        .insert(pantryItems)
        .values({
          name,
          normalizedName: normalizeIngredientName(name),
          category: categoryFor(recipe.kind, made.storage, recipe.mainInput),
          kind: "tracked",
          ...added,
          status: "in",
          // Keeping time starts once it is ready.
          useBy: addDays(made.today, recipe.readyDays + days),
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
        .where(mine(prepBatches, eq(prepBatches.id, id)));
    });
    // Planning already matched the template. Making and replaying a save stay local.
    return stateOf(week);
  });

/** Takes back "made": the result leaves the pantry and the inputs go back exactly. */
export const undoBatch = (week: string, id: number) =>
  inTurn(async () => {
    const db = await getDb();
    await db.transaction(async (tx) => {
      const [batch] = await tx.select().from(prepBatches).where(mine(prepBatches, eq(prepBatches.id, id))).for("update");
      if (!batch) throw noBatch();
      if (batch.status !== "made" || !batch.deductions) throw new UserError("That batch isn't marked made.");
      const [item] = batch.pantryItemId
        ? await tx.select().from(pantryItems).where(mine(pantryItems, eq(pantryItems.id, batch.pantryItemId))).for("update")
        : [];
      const { added } = batch.deductions;
      // Putting the inputs back for food already eaten would count it twice.
      if (!item || item.qty !== added.qty || item.unit !== added.unit || item.grams !== added.grams) {
        throw new UserError(
          "Some of it has been used or changed since, so this can't be undone. Undo the meal that used it first, or correct the pantry by hand.",
        );
      }
      await tx.delete(pantryItems).where(mine(pantryItems, eq(pantryItems.id, item.id)));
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
        .where(mine(prepBatches, eq(prepBatches.id, id)));
    });
    return stateOf(week);
  });
