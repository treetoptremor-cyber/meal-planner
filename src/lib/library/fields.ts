// One recipe's fields, as the save button sends them and as a line of an imported file gives
// them. Only these fields are read; anything else, including instructions, descriptions and
// raw page data, is dropped before it goes anywhere.
import { z } from "zod";
import { ingredientText, listedIngredient } from "@/lib/adapters/fetcher/ingredient-text";
import { label, recipeFromData } from "@/lib/adapters/fetcher/sanitize";
import { storable } from "@/lib/storable";
import { timeOf, type RecipeSource } from "./recipe";
import { LIBRARY_LIMITS } from "./types";

/** The most one recipe may weigh, as JSON. */
export const MAX_RECIPE_BYTES = 16 * 1024;

const value = z.unknown().optional();

/** Unknown keys are stripped by zod. Each value is judged on its own, so one odd field doesn't lose the recipe. */
export const recipeFields = z.object({
  url: z.string().nullish(),
  title: z.string().nullish(),
  ingredients: z.array(z.unknown()).nullish(),
  yield: value,
  prep_time: value,
  cook_time: value,
  total_time: value,
  category: value,
  cuisine: value,
  keywords: value,
  author: value,
});
export type RecipeFields = z.infer<typeof recipeFields>;

const timeText = (time: unknown): string | undefined => {
  const text = typeof time === "number" ? String(time) : typeof time === "string" ? time.replace(/\s+/g, " ").trim() : "";
  // Only a time that can be read as one is kept: free text could hold anything.
  return text.length <= 40 && timeOf(text) !== null ? text : undefined;
};

/** The recipe in these fields, with directions stripped the way a fetched page's are. */
export function sourceFromFields(input: RecipeFields): RecipeSource {
  const fields = storable(input) as RecipeFields;
  const lines = (fields.ingredients ?? []).filter((line): line is string => typeof line === "string");
  const recipe = recipeFromData({
    name: fields.title,
    recipeIngredient: lines.slice(0, 300),
    recipeYield: fields.yield,
    recipeCategory: fields.category,
    recipeCuisine: fields.cuisine,
    keywords: fields.keywords,
    author: fields.author,
  });
  const times = {
    prep: timeText(fields.prep_time),
    cook: timeText(fields.cook_time),
    total: timeText(fields.total_time),
  };
  return {
    title: (recipe.name ?? "").slice(0, LIBRARY_LIMITS.title).trim(),
    author: recipe.author ?? null,
    lines: recipe.ingredients.slice(0, LIBRARY_LIMITS.ingredients),
    yield: recipe.yield,
    cuisine: recipe.cuisine,
    category: recipe.category,
    keywords: recipe.keywords,
    times: Object.fromEntries(Object.entries(times).filter(([, time]) => time)),
    dropped: Boolean(recipe.dropped) || recipe.ingredients.length > LIBRARY_LIMITS.ingredients || lines.length > 300,
  };
}

/** Lines of a selection that say how long it takes or how many it serves, rather than what goes in. */
const DETAIL = /^(?:prep|preparation|cook|cooking|total|active|bake|baking|serves|servings?|yields?|makes|cuisine|course|category)\b/i;

/** The ingredient-like lines of text the user selected on a page. */
export function linesFromSelection(selection: string): string[] {
  const found = ingredientText(`Ingredients\n${storable(selection) as string}`);
  return found.text
    .split("\n")
    .filter((line) => line && line !== "Ingredients" && line !== "Elsewhere on the page:" && !DETAIL.test(line))
    .filter((line) => listedIngredient(line) !== null)
    .slice(0, LIBRARY_LIMITS.ingredients);
}

/** A page's own title, unless it reads as directions. */
export const titleFrom = (title: unknown): string => label(storable(title), LIBRARY_LIMITS.title) ?? "";
