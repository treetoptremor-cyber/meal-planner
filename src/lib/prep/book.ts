// What the household's prepped food is and what is in it. Hard rules follow the contents, and
// so does nutrition: "house dressing" is checked and counted as what went into it, whatever
// it is called. Pure functions over rows already read.
import { normalizeIngredientName } from "@/lib/cache/normalize";
import { mentions } from "@/lib/household/match";
import { formOf, isWater, matchKey } from "@/lib/plan/foods";
import { coverKeys, outputName, ratioOf, rowFor, stockKindOf } from "./recipe";
import { PREP_TABLE } from "./table";
import type { MadeFrom, PrepInput, PrepKind, PrepRecipe } from "./types";

export interface PrepSource {
  /** Words that name this very thing. A meal that says any of them is taken to use it. */
  names: string[];
  /** Foods it stands in for. Empty unless it is in the pantry or about to be made. */
  covers: string[];
  /** Everything that went into it, or will. */
  contents: string[];
}

type NutritionRule =
  | { type: "dry"; main: string; ratio: number }
  | { type: "stock"; stockKind: string }
  | { type: "parts"; inputs: PrepInput[]; yieldGrams: number };

export interface PrepBook {
  sources: PrepSource[];
  /** How to count an ingredient of this normalized name. */
  nutrition: Map<string, NutritionRule>;
  /** Grains and legumes by food key, for "cooked ..." under any wording. */
  cooked: Map<string, NutritionRule>;
}

export interface PrepRecords {
  /** Pantry entries made by batch prep. */
  stocked: { name: string; madeFrom: MadeFrom }[];
  /** Batches planned and not yet made, with any names their food has had before. */
  planned: { recipe: PrepRecipe; names: string[] }[];
  /** Batches made and not undone, with every name their entry has had. */
  made: { recipe: PrepRecipe; madeFrom: MadeFrom; names: string[] }[];
  /** Templates the user wrote or changed. */
  templates: PrepRecipe[];
}

export const emptyBook = (): PrepBook => ({ sources: [], nutrition: new Map(), cooked: new Map() });

/** Too general to say that a meal means the household's own. */
const VAGUE = new Set("batch bean curry dip dressing grain legume oil paste prep rice salad sauce soup stew stock".split(" "));
const TABLE_FOODS = new Set(PREP_TABLE.map((row) => matchKey(row.name)));

const isCooked = (kind: PrepKind) => kind === "grain" || kind === "legume";

/** Names that mean this thing and not just the plain food, which can be bought. */
function distinctive(names: string[], kind: PrepKind, mainInput: string, stockKind: string | null): string[] {
  return [...new Set(names.map((name) => name.trim().toLowerCase()))].filter((name) => {
    const key = matchKey(name);
    if (!key || VAGUE.has(key)) return false;
    if (isCooked(kind)) return key !== matchKey(mainInput) && !TABLE_FOODS.has(key);
    return kind !== "stock" || key !== matchKey(stockKind ?? "");
  });
}

export const textsOf = (recipe: PrepRecipe): string[] =>
  [recipe.name, recipe.mainInput, ...recipe.inputs.map((input) => input.name), recipe.note].filter(Boolean);

export function buildBook({ stocked, planned, made, templates }: PrepRecords): PrepBook {
  const book = emptyBook();

  const learn = (
    kind: PrepKind,
    mainInput: string,
    names: string[],
    rule: { ratio: number | null; stockKind: string | null; inputs: PrepInput[]; yieldGrams: number },
  ) => {
    if (isCooked(kind)) {
      if (!rule.ratio || !mainInput) return;
      const dry: NutritionRule = { type: "dry", main: mainInput.toLowerCase(), ratio: rule.ratio };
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
      for (const name of names) {
        book.nutrition.set(normalizeIngredientName(name), { type: "parts", inputs: rule.inputs, yieldGrams: rule.yieldGrams });
      }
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
      covers: live ? coverKeys({ kind, mainInput, stockKind, names: all }) : [],
      contents: [recipeName, ...madeFrom.contents],
    });
    learn(kind, mainInput, all, madeFrom);
  };

  // Later ones win for nutrition: what is in the pantry says most about what will be eaten.
  for (const recipe of templates) fromRecipe(recipe, false);
  for (const batch of made) fromMade(batch.madeFrom, [outputName(batch.recipe), ...batch.names], false);
  for (const batch of planned) fromRecipe(batch.recipe, true, batch.names);
  for (const item of stocked) fromMade(item.madeFrom, [item.name], true);
  // The same batch made week after week says the same thing: look at it once.
  book.sources = [...new Map(book.sources.map((source) => [JSON.stringify(source), source])).values()];
  return book;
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
}

const queryFor = (name: string) => rowFor("dressing", name)?.query ?? name;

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
