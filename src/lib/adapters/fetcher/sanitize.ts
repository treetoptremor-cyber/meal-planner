import * as cheerio from "cheerio";
import { isSortingWord } from "@/lib/library/keywords";
import { HEADING_MARK, ingredientText, isYield, listedIngredient } from "./ingredient-text";
import { countDirections, isStepLike } from "./instructions";
import { isTagPhrase } from "./phrases";

/**
 * The only schema.org Recipe fields kept. Anything else is dropped, including the steps and
 * the description, which is free text that could hold them.
 */
export interface PageRecipe {
  name?: string;
  author?: string;
  ingredients: string[];
  prepTime?: string;
  cookTime?: string;
  totalTime?: string;
  cuisine: string[];
  category: string[];
  keywords: string[];
  yield?: string;
  /** True when a listed "ingredient", or part of one, read as a cooking step and was left out. */
  dropped?: boolean;
}

export interface Page {
  url: string;
  finalUrl: string;
  title: string;
  siteName?: string;
  recipes: PageRecipe[];
  /** The page's ingredient-like lines. Empty when the page has Recipe data. */
  text: string;
  /** True when those lines may not be the whole ingredient list. */
  partial?: boolean;
}

const MAX_TEXT = 20_000;
const MAX_PHRASES = 20;
/** Keywords come in long lists, and any one of them may be what says which meal a recipe is for. */
const MAX_KEYWORDS = 60;

const text = (value: unknown, max = 200): string | undefined => {
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return undefined;
  const clean = value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, max) : undefined;
};

const list = (value: unknown, max = 200): string[] =>
  (Array.isArray(value) ? value : [value]).flatMap((item) => text(item, max) ?? []).slice(0, 100);

/** A name or title; dropped if it is really sentences of directions. */
export const label = (value: unknown, max: number): string | undefined => {
  const clean = text(value, max);
  if (!clean) return undefined;
  const sentences = clean.split(/(?<=[^\d\s][.!?])\s+/).length;
  return (sentences > 1 && countDirections(clean) > 0) || (/[.]$/.test(clean) && isStepLike(clean)) ? undefined : clean;
};

/**
 * Keywords, cuisines and categories: a few words each. Comma-separated strings are split
 * first, and anything longer or reading like part of a sentence is dropped, unless it is a
 * keyword the sorting table knows ("30 Minutes or Less").
 */
const phrases = (value: unknown, max = MAX_PHRASES): string[] =>
  list(value, 4000)
    .flatMap((item) => item.split(/[,;|]|(?<=[.!?])\s+/))
    .map((piece) => piece.trim())
    .filter(
      (piece) =>
        piece &&
        piece.length <= 40 &&
        (isSortingWord(piece) ||
          (piece.split(" ").length <= 4 &&
            !/[.!?]$|\b(?:the|it|them|then|until)\b/i.test(piece) &&
            !isStepLike(piece) &&
            isTagPhrase(piece))),
    )
    .slice(0, max);

const duration = (value: unknown): string | undefined => {
  const clean = text(value, 30);
  return clean && /^P[\dTDHMS.]+$/i.test(clean) ? clean : undefined;
};

const personName = (value: unknown): string | undefined => {
  const first = Array.isArray(value) ? value[0] : value;
  return label(typeof first === "object" && first ? (first as { name?: unknown }).name : first, 100);
};

/**
 * The fields kept of a schema.org Recipe, or of anything shaped like one, such as what the
 * save button sends or a line of an imported file. Directions are left out.
 */
export function recipeFromData(node: Record<string, unknown>): PageRecipe {
  // Some pages put steps among the ingredients.
  const listed = list(node.recipeIngredient ?? node.ingredients);
  const kept = listed.map(listedIngredient);
  const ingredients = kept.flatMap((line) => line?.text ?? []);
  const servings = list(node.recipeYield, 40)[0];
  return {
    name: label(node.name ?? node.headline, 200),
    author: personName(node.author),
    ingredients,
    ...(kept.some((line) => !line || line.trimmed) ? { dropped: true } : {}),
    prepTime: duration(node.prepTime),
    cookTime: duration(node.cookTime),
    totalTime: duration(node.totalTime),
    cuisine: phrases(node.recipeCuisine),
    category: phrases(node.recipeCategory),
    keywords: phrases(node.keywords, MAX_KEYWORDS),
    yield: servings && /\d/.test(servings) && servings.split(" ").length <= 6 && isYield(servings) ? servings : undefined,
  };
}

function findRecipes(value: unknown, found: PageRecipe[], depth = 0): void {
  if (!value || typeof value !== "object" || depth > 6) return;
  if (Array.isArray(value)) {
    for (const item of value) findRecipes(item, found, depth + 1);
    return;
  }
  const node = value as Record<string, unknown>;
  const types = [node["@type"]].flat();
  if (types.includes("Recipe")) {
    found.push(recipeFromData(node));
    return;
  }
  for (const child of Object.values(node)) findRecipes(child, found, depth + 1);
}

function readableText($: cheerio.CheerioAPI) {
  $("script,style,noscript,template,svg,iframe,nav,header,footer,aside,form,button,ol").remove();
  $('[itemprop="recipeInstructions"]').remove();
  $("[class],[id]")
    .filter((_, element) => {
      if (!("tagName" in element) || element.tagName === "html" || element.tagName === "body") return false;
      return /instruction|direction|method|step/i.test(`${$(element).attr("class") ?? ""} ${$(element).attr("id") ?? ""}`);
    })
    .remove();
  for (let level = 1; level <= 6; level++) $(`h${level}`).prepend(`${HEADING_MARK}${level}`);
  $("td,th").after(" ");
  $("h1,h2,h3,h4,h5,h6,p,li,div,tr,br,section,article,main,ul,table,blockquote,dt,dd,figcaption")
    .after("\n")
    .before("\n");
  const found = ingredientText($("body").text());
  return { text: found.text.slice(0, MAX_TEXT), partial: found.partial };
}

export function sanitizePage(url: string, finalUrl: string, html: string): Page {
  const $ = cheerio.load(html);
  const recipes: PageRecipe[] = [];
  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      findRecipes(JSON.parse($(element).text()), recipes);
    } catch {
      // Broken JSON-LD: the page text is used instead.
    }
  });
  const meta = (property: string) => $(`meta[property="${property}"]`).attr("content");
  const title = label(meta("og:title"), 200) ?? label($("title").first().text(), 200) ?? "";
  const siteName = label(meta("og:site_name"), 100);
  const hasIngredients = recipes.some((recipe) => recipe.ingredients.length > 0);
  return {
    url,
    finalUrl,
    title,
    siteName,
    recipes,
    ...(hasIngredients ? { text: "" } : readableText($)),
  };
}
