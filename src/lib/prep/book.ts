// What the household's prepped food is and what is in it. Hard rules follow the contents, and
// so does nutrition: "house dressing" is checked and counted as what went into it, whatever
// it is called. Pure functions over rows already read.
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { mentions } from "@/lib/household/match";
import type { Unit } from "@/lib/pantry/types";
import { formOf, isWater, matchKey } from "@/lib/plan/foods";
import { coverKeys, figuresFor, outputName, ratioOf, rowFor, stockKindOf } from "./recipe";
import { PREP_TABLE } from "./table";
import { changesWeight, type MadeFrom, type PrepInput, type PrepKind, type PrepRecipe } from "./types";

export interface PrepSource {
  /** Words that name this very thing. A meal that says any of them is taken to use it. */
  names: string[];
  /** Foods it stands in for. Empty unless it is in the pantry or about to be made. */
  covers: string[];
  /** Everything that went into it, or will. */
  contents: string[];
}

type NutritionRule =
  | { type: "dry"; kind: PrepKind; main: string; ratio: number }
  | { type: "stock"; stockKind: string }
  | { type: "parts"; kind: PrepKind; inputs: PrepInput[]; yieldGrams: number };

export interface PrepBook {
  sources: PrepSource[];
  /** How to count an ingredient of this normalized name. */
  nutrition: Map<string, NutritionRule>;
  /** Grains, legumes and proteins by food key, for "cooked ..." under any wording. */
  cooked: Map<string, NutritionRule>;
}

export interface PrepRecords {
  /**
   * Pantry entries made by batch prep, and other food held cooked or canned, in the reverse
   * of the order they would be used in.
   */
  stocked: { name: string; unit?: Unit | null; madeFrom: MadeFrom | null }[];
  /** Batches planned and not yet made, with any names their food has had before. */
  planned: { recipe: PrepRecipe; names: string[] }[];
  /** Batches made and not undone, with every name their entry has had. */
  made: { recipe: PrepRecipe; madeFrom: MadeFrom; names: string[] }[];
  /** Templates the user wrote or changed. */
  templates: PrepRecipe[];
}

export const emptyBook = (): PrepBook => ({ sources: [], nutrition: new Map(), cooked: new Map() });

/** Too general to say that a meal means the household's own. */
const VAGUE = new Set([
  ..."batch bean chicken curry dip dressing egg grain legume oil paste pickle prep rice salad sauce soup stew stock tofu vegetable".split(" "),
  "roasted vegetable",
]);
const TABLE_FOODS = new Set(PREP_TABLE.map((row) => matchKey(row.name)));

/** Names that mean this thing and not just the plain food, which can be bought. */
function distinctive(names: string[], kind: PrepKind, mainInput: string, stockKind: string | null): string[] {
  return [...new Set(names.map((name) => name.trim().toLowerCase()))].filter((name) => {
    const key = matchKey(name);
    if (!key || VAGUE.has(key)) return false;
    if (changesWeight(kind)) return key !== matchKey(mainInput) && !TABLE_FOODS.has(key);
    if (kind === "stock") return key !== matchKey(stockKind ?? "");
    // A pickle or a ferment named after the plain vegetable doesn't claim every use of it.
    return !(kind === "pickle" || kind === "ferment") || key !== matchKey(mainInput);
  });
}

export const textsOf = (recipe: PrepRecipe): string[] =>
  [recipe.name, recipe.mainInput, ...recipe.inputs.map((input) => input.name), recipe.note].filter(Boolean);

/** A grain or legume still dry, which nothing prepped can have gone into. */
const isDry = (name: string) => (!!rowFor("grain", name) || !!rowFor("legume", name)) && formOf(name) === "dry";

/** The recipe's own words, and what is inside any prepped food among its inputs. */
export function contentsOf(recipe: PrepRecipe, preps: PrepBook): string[] {
  const names = recipe.inputs.map((input) => input.name);
  const inside = insideOf(
    textsOf(recipe),
    names.filter((name) => !isDry(name)),
    preps,
  );
  return [...new Set([...textsOf(recipe), ...inside])];
}

/** What of a pickle's brine stays in the jar, and so isn't counted as eaten. */
const BRINE = /\b(?:water|vinegar|salt|sugar)\b/i;

export function buildBook({ stocked, planned, made, templates }: PrepRecords): PrepBook {
  const book = emptyBook();

  const learn = (
    kind: PrepKind,
    mainInput: string,
    names: string[],
    rule: { ratio: number | null; stockKind: string | null; inputs: PrepInput[]; yieldGrams: number },
  ) => {
    if (kind === "grain" || kind === "legume") {
      if (!rule.ratio || !mainInput) return;
      const dry: NutritionRule = { type: "dry", kind, main: mainInput.toLowerCase(), ratio: rule.ratio };
      book.cooked.set(matchKey(mainInput), dry);
      for (const name of [...names, `cooked ${mainInput}`]) {
        // The plain dry food keeps its own values.
        if (formOf(name) !== "dry" || matchKey(name) !== matchKey(mainInput)) {
          book.nutrition.set(normalizeIngredientName(name), dry);
          book.cooked.set(matchKey(name), dry);
        }
      }
    } else if (kind === "stock") {
      if (!rule.stockKind) return;
      for (const name of names) {
        if (matchKey(name) === matchKey(rule.stockKind)) continue;
        book.nutrition.set(normalizeIngredientName(name), { type: "stock", stockKind: rule.stockKind });
      }
    } else {
      const inputs = kind === "pickle" ? rule.inputs.filter((input) => !BRINE.test(input.name)) : rule.inputs;
      const parts: NutritionRule = { type: "parts", kind, inputs, yieldGrams: rule.yieldGrams };
      const main = matchKey(mainInput);
      for (const name of kind === "protein" && mainInput ? [...names, `cooked ${mainInput}`] : names) {
        // The plain food as bought keeps its own values.
        if (main && matchKey(name) === main && formOf(name) !== "cooked") continue;
        book.nutrition.set(normalizeIngredientName(name), parts);
      }
      if (kind === "protein" && rule.ratio) book.cooked.set(main, parts);
    }
  };

  const fromRecipe = (recipe: PrepRecipe, live: boolean, earlier: string[] = []) => {
    const stockKind = stockKindOf(recipe);
    const names = [recipe.name, outputName(recipe), ...earlier];
    book.sources.push({
      names: distinctive(names, recipe.kind, recipe.mainInput, stockKind),
      covers: live ? coverKeys({ ...recipe, stockKind, names }) : [],
      contents: textsOf(recipe),
    });
    learn(recipe.kind, recipe.mainInput, names, { ...recipe, ratio: ratioOf(recipe), stockKind });
  };

  const fromMade = (madeFrom: MadeFrom, names: string[], live: boolean) => {
    const { kind, mainInput, stockKind, recipeName } = madeFrom;
    const all = [recipeName, ...names];
    book.sources.push({
      names: distinctive(all, kind, mainInput, stockKind),
      covers: live ? coverKeys({ kind, mainInput, stockKind, names: all, inputs: madeFrom.inputs }) : [],
      contents: [recipeName, ...madeFrom.contents],
    });
    learn(kind, mainInput, all, madeFrom);
  };

  // Later ones win for nutrition: what is in the pantry says most about what will be eaten.
  for (const recipe of templates) fromRecipe(recipe, false);
  for (const batch of made) fromMade(batch.madeFrom, [outputName(batch.recipe), ...batch.names], false);
  for (const batch of planned) fromRecipe(batch.recipe, true, batch.names);
  for (const item of stocked) {
    if (item.madeFrom) fromMade(item.madeFrom, [item.name], true);
    else if (formOf(item.name, item.unit ?? null) !== "dry") countAtTableRatio(book, matchKey(item.name));
  }
  // The same batch made week after week says the same thing: look at it once.
  book.sources = [...new Map(book.sources.map((source) => [JSON.stringify(source), source])).values()];
  return book;
}

/** The rule with the table's cooked-to-dry ratio in place of a batch's own. */
function atTableRatio(rule: NutritionRule, key: string): NutritionRule {
  if (rule.type === "stock") return rule;
  if (rule.type === "dry") return { ...rule, ratio: figuresFor(rule.kind, rule.main).yield ?? rule.ratio };
  const main = rule.kind === "protein" ? rule.inputs.find((input) => matchKey(input.name) === key) : undefined;
  const ratio = main && figuresFor(rule.kind, main.name).yield;
  return main?.grams && ratio ? { ...rule, yieldGrams: main.grams * ratio } : rule;
}

/**
 * Cooked food that batch prep didn't make is next in line to be used, so the plain wording for
 * it ("cooked white rice") no longer means a batch's own cooked weight. A batch's own names
 * still do.
 */
function countAtTableRatio(book: PrepBook, key: string): void {
  for (const rules of [book.nutrition, book.cooked]) {
    for (const [name, rule] of rules) {
      if (matchKey(name) === key) rules.set(name, atTableRatio(rule, key));
    }
  }
}

/**
 * The book for food already cooked: what went into it is recorded with it, so what the pantry
 * holds now says nothing more. Names still count.
 */
export const settled = (book: PrepBook): PrepBook => ({
  ...book,
  sources: book.sources.map((source) => ({ ...source, covers: [] })),
});

/** Everything inside the prepped food that this wording and these ingredients call on. */
export function insideOf(texts: readonly string[], ingredients: readonly string[], book: PrepBook): string[] {
  const keys = new Set(ingredients.map(matchKey));
  const contents: string[] = [];
  const used = new Set<PrepSource>();
  // Prepped food can go into other prepped food, so look again at what each one brought.
  for (;;) {
    const next = book.sources.filter(
      (source) =>
        !used.has(source) &&
        (source.covers.some((key) => keys.has(key)) ||
          (source.names.length > 0 && mentions([...texts, ...contents], source.names))),
    );
    if (!next.length) return [...new Set(contents)];
    for (const source of next) {
      used.add(source);
      for (const content of source.contents) {
        contents.push(content);
        keys.add(matchKey(content));
      }
    }
  }
}

export interface Countable {
  name: string;
  grams: number | null;
  query: string;
  /** Kept on a plain ingredient, so it can be weighed with USDA's portion sizes. */
  qty?: number | null;
  unit?: Unit | null;
  weighed?: boolean;
}

const OTHER_ROWS = PREP_TABLE.filter((row) => ["protein", "roasted_veg", "pickle", "ferment"].includes(row.kind));

const queryFor = (name: string) =>
  rowFor("dressing", name)?.query ?? OTHER_ROWS.find((row) => matchKey(row.name) === matchKey(name))?.query ?? name;

function ruleFor(name: string, book: PrepBook): NutritionRule | undefined {
  return (
    book.nutrition.get(normalizeIngredientName(name)) ??
    (formOf(name) === "cooked" ? book.cooked.get(matchKey(name)) : undefined)
  );
}

/**
 * What an ingredient counts as for nutrition: a cooked grain or legume as its dry weight, a
 * stock as the stock FoodData Central lists, and a dressing or sauce as what is in it.
 */
export function countedAs(item: Countable, book: PrepBook, depth = 0): Countable[] {
  const rule = depth < 3 ? ruleFor(item.name, book) : undefined;
  if (!rule) return [item];
  if (rule.type === "dry") {
    const query = rowFor("grain", rule.main)?.query ?? rowFor("legume", rule.main)?.query ?? `${rule.main} raw`;
    const grams = item.grams === null ? null : item.grams / rule.ratio;
    // Named apart from the plain food, whose match may be the canned or cooked one.
    return [{ name: `dry ${rule.main}`, query, grams }];
  }
  if (rule.type === "stock") return [{ name: rule.stockKind, query: rule.stockKind, grams: item.grams }];
  return rule.inputs
    .filter((input) => !isWater(input.name))
    .flatMap((input) =>
      countedAs(
        {
          name: input.name,
          query: queryFor(input.name),
          grams: item.grams === null || input.grams === null ? null : (input.grams * item.grams) / rule.yieldGrams,
        },
        book,
        // Something that names itself among its inputs is counted as that plain food.
        normalizeIngredientName(input.name) === normalizeIngredientName(item.name) ? 3 : depth + 1,
      ),
    );
}

export const countedList = (items: readonly Countable[], book: PrepBook): Countable[] =>
  items.flatMap((item) => countedAs(item, book));
