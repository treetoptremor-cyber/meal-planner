import * as cheerio from "cheerio";
import { isStepLike, stripInstructions } from "./instructions";

/** The only schema.org Recipe fields kept. Anything else, including steps, is dropped. */
export interface PageRecipe {
  name?: string;
  description?: string;
  author?: string;
  ingredients: string[];
  prepTime?: string;
  cookTime?: string;
  totalTime?: string;
  cuisine: string[];
  category: string[];
  keywords: string[];
  yield?: string;
  /** True when a listed "ingredient" was really a cooking step and was left out. */
  dropped?: boolean;
}

export interface Page {
  url: string;
  finalUrl: string;
  title: string;
  siteName?: string;
  recipes: PageRecipe[];
  /** Page text with directions removed. Empty when the page has Recipe data. */
  text: string;
}

const MAX_TEXT = 20_000;

const text = (value: unknown, max = 200): string | undefined => {
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") return undefined;
  const clean = value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, max) : undefined;
};

const list = (value: unknown, max = 200): string[] =>
  (Array.isArray(value) ? value : [value]).flatMap((item) => text(item, max) ?? []).slice(0, 100);

const personName = (value: unknown): string | undefined => {
  const first = Array.isArray(value) ? value[0] : value;
  return text(typeof first === "object" && first ? (first as { name?: unknown }).name : first, 100);
};

function toRecipe(node: Record<string, unknown>): PageRecipe {
  const description = text(node.description, 1000);
  // Some pages put steps among the ingredients or keywords.
  const listed = list(node.recipeIngredient ?? node.ingredients);
  const ingredients = listed.filter((line) => !isStepLike(line));
  return {
    name: text(node.name ?? node.headline),
    description: description ? stripInstructions(description).slice(0, 300) || undefined : undefined,
    author: personName(node.author),
    ingredients,
    ...(ingredients.length < listed.length ? { dropped: true } : {}),
    prepTime: text(node.prepTime, 30),
    cookTime: text(node.cookTime, 30),
    totalTime: text(node.totalTime, 30),
    cuisine: list(node.recipeCuisine, 60),
    category: list(node.recipeCategory, 60),
    keywords: list(node.keywords, 200).filter((line) => !isStepLike(line)),
    yield: list(node.recipeYield, 40)[0],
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
    found.push(toRecipe(node));
    return;
  }
  for (const child of Object.values(node)) findRecipes(child, found, depth + 1);
}

function readableText($: cheerio.CheerioAPI): string {
  $("script,style,noscript,template,svg,iframe,nav,header,footer,aside,form,button,ol").remove();
  $('[itemprop="recipeInstructions"]').remove();
  $("[class],[id]")
    .filter((_, element) => {
      if (!("tagName" in element) || element.tagName === "html" || element.tagName === "body") return false;
      return /instruction|direction|method|step/i.test(`${$(element).attr("class") ?? ""} ${$(element).attr("id") ?? ""}`);
    })
    .remove();
  $("h1,h2,h3,h4,h5,h6,p,li,div,tr,br,section,article,ul,table").after("\n").before("\n");
  return stripInstructions($("body").text()).slice(0, MAX_TEXT);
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
  const title = text(meta("og:title")) ?? text($("title").first().text()) ?? "";
  const siteName = text(meta("og:site_name"), 100);
  const hasIngredients = recipes.some((recipe) => recipe.ingredients.length > 0);
  return {
    url,
    finalUrl,
    title,
    siteName,
    recipes,
    text: hasIngredients ? "" : readableText($),
  };
}
