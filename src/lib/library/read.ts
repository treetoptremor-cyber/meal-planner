// Reads links into cards: fetch (cached), one AI call (cached per link), nothing saved here.
import { AiError, AiRateLimitError, getAi, type AiAdapter } from "@/lib/adapters/ai";
import { FetchError, getFetcher, type Page, type PageRecipe } from "@/lib/adapters/fetcher";
import { getYouTube, type Video } from "@/lib/adapters/youtube";
import { gramsFor, isWeightUnit } from "@/lib/pantry/amounts";
import { extractRecipes, shortValue, type Extraction, type LinkContent } from "./extract";
import type { Link } from "./links";
import { LIBRARY_LIMITS, MEAL_TYPES, type MealType, type StoredIngredient } from "./types";

export interface ReadCard {
  title: string;
  summary: string;
  creator: string | null;
  ingredients: StoredIngredient[];
  tags: string[];
  cuisine: string | null;
  cookMinutes: number | null;
  mealTypes: MealType[];
  sourceLines: string[];
  partial: boolean;
  readProblem: string | null;
}

/** A card to save, or a link to refuse. */
export type ReadResult = { card: ReadCard } | { rejected: string };

/** What fetching found, before the AI. */
interface Source {
  content: LinkContent;
  creator: string | null;
  recipe?: PageRecipe;
  /** The ingredient list read from free text may not be whole. */
  incomplete?: boolean;
}

const MAX_LINES = 100;
const MAX_KEYWORDS = 20;
const MAX_DESCRIPTION = 8000;
const PAGE_TEXT_LIMIT = 20_000;

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/** An editable card that keeps the link. */
const blank = (title: string, creator: string | null, readProblem: string): ReadResult => ({
  card: {
    title: title.slice(0, LIBRARY_LIMITS.title).trim(),
    summary: "",
    creator: creator?.slice(0, LIBRARY_LIMITS.creator) ?? null,
    ingredients: [],
    tags: [],
    cuisine: null,
    cookMinutes: null,
    mealTypes: [],
    sourceLines: [],
    partial: false,
    readProblem,
  },
});

function pageSource(url: string, page: Page): Source {
  const recipe = page.recipes.find((candidate) => candidate.ingredients.length) ?? page.recipes[0];
  const title = recipe?.name ?? page.title;
  const details = {
    title,
    cuisine: recipe?.cuisine.slice(0, 5),
    category: recipe?.category.slice(0, 5),
    keywords: recipe?.keywords.slice(0, MAX_KEYWORDS),
    servings: recipe?.yield,
  };
  const lines = recipe?.ingredients.slice(0, MAX_LINES) ?? [];
  return {
    content: lines.length
      ? { kind: "recipe-data", ...details, ingredientLines: lines }
      : { kind: "page-text", ...details, text: page.text },
    creator: recipe?.author ?? page.siteName ?? hostOf(url),
    recipe,
    incomplete: !lines.length && (page.partial || page.text.length >= PAGE_TEXT_LIMIT),
  };
}

function videoSource(video: Video): Source {
  const description = video.description?.slice(0, MAX_DESCRIPTION).trim();
  return {
    content: description
      ? { kind: "video-description", title: video.title, text: description }
      : { kind: "video-title", title: video.title },
    creator: video.channel,
    incomplete: Boolean(video.partial) || (video.description?.length ?? 0) > MAX_DESCRIPTION,
  };
}

/** Minutes from an ISO 8601 duration such as "PT1H30M", or null. */
export function minutesOf(duration: string | undefined): number | null {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+(?:\.\d+)?S)?)?$/i.exec(duration?.trim() ?? "");
  if (!match) return null;
  const [, days, hours, minutes] = match.map((part) => Number(part ?? 0));
  const total = days * 1440 + hours * 60 + minutes;
  return total > 0 && total <= LIBRARY_LIMITS.cookMinutes ? total : null;
}

/** The page's total time, or its parts added up. */
function recipeMinutes(recipe: PageRecipe | undefined): number | null {
  const parts = (minutesOf(recipe?.prepTime) ?? 0) + (minutesOf(recipe?.cookTime) ?? 0);
  return minutesOf(recipe?.totalTime) ?? (parts > 0 && parts <= LIBRARY_LIMITS.cookMinutes ? parts : null);
}

/** "4", "4 servings", "Serves 4-6". Yields like "24 cookies" say nothing about servings. */
export function servingsOf(text: string | undefined): number | null {
  const match = /^\s*(?:serves|servings?:?|makes|yield:?)?\s*(\d{1,3})(?:\s*(?:-|–|to)\s*\d{1,3})?\s*(servings?|portions?|people|persons?)?\s*$/i.exec(
    text ?? "",
  );
  if (!match || (/^\s*makes\b/i.test(text!) && !match[2])) return null;
  const servings = Number(match[1]);
  return servings >= 1 && servings <= 100 ? servings : null;
}

const mealTypeOf = (category: string): MealType[] => {
  const words: string[] = category.toLowerCase().match(/\p{L}+/gu) ?? [];
  return MEAL_TYPES.filter((type) => words.includes(type) || words.includes(`${type}s`));
};

const round = (value: number) => Math.round(value * 1000) / 1000;
/** Keeps very small amounts, such as a pinch shared between many, above zero. */
const share = (total: number, servings: number) => round(total / servings) || 0.001;

function toCard(url: string, source: Source, found: Extraction): ReadResult {
  const { content, creator, recipe } = source;
  const isVideo = content.kind === "video-title" || content.kind === "video-description";
  const title = recipe?.name || found.title || content.title || hostOf(url);
  if (!found.isRecipe || (!isVideo && !found.ingredients.length)) {
    return blank(content.title || hostOf(url), creator, "Couldn't find a recipe there.");
  }
  const servings = servingsOf(recipe?.yield) ?? found.servings;
  const cuisine = shortValue(recipe?.cuisine[0] ?? "", LIBRARY_LIMITS.cuisine) || found.cuisine;
  const category = recipe?.category ?? [];
  const mealTypes = new Set([...category.flatMap(mealTypeOf), ...found.mealTypes]);
  const tags = [...category, ...(recipe?.keywords.flatMap((keyword) => keyword.split(",")) ?? []), ...found.tags]
    .map((tag) => shortValue(tag, LIBRARY_LIMITS.tag).toLowerCase())
    // Meal types and the cuisine have their own fields.
    .filter((tag) => tag && !mealTypeOf(tag).length && tag !== cuisine?.toLowerCase());
  return {
    card: {
      title: title.slice(0, LIBRARY_LIMITS.title).trim(),
      summary: found.summary,
      creator: creator?.slice(0, LIBRARY_LIMITS.creator) ?? null,
      ingredients: found.ingredients.map(({ name, qty, unit, grams, query }) => {
        const total = isWeightUnit(unit) && qty ? gramsFor({ qty, unit }) : grams;
        return {
          name,
          qty: qty === null ? null : share(qty, servings),
          unit,
          grams: total === null ? null : share(total, servings),
          query,
        };
      }),
      tags: [...new Set(tags)].slice(0, LIBRARY_LIMITS.tags),
      cuisine,
      cookMinutes: recipeMinutes(recipe) ?? found.cookMinutes,
      mealTypes: MEAL_TYPES.filter((type) => mealTypes.has(type)),
      sourceLines: content.ingredientLines ?? [],
      partial:
        content.kind === "recipe-data"
          ? Boolean(recipe?.dropped)
          : content.kind === "video-title" || Boolean(source.incomplete || recipe?.dropped) || !found.completeList,
      readProblem: null,
    },
  };
}

export interface ReadDeps {
  ai?: AiAdapter;
  fetcher?: ReturnType<typeof getFetcher>;
  youtube?: ReturnType<typeof getYouTube>;
}

/**
 * Reads several links at once: one `videos.list` request for all the videos and one AI
 * call for everything. A link that can't be read becomes a blank card, except refused
 * addresses and oversized pages. Results are in input order.
 */
export async function readLinks(links: readonly Link[], deps: ReadDeps = {}): Promise<ReadResult[]> {
  const fetcher = deps.fetcher ?? getFetcher();
  const youtube = deps.youtube ?? getYouTube();

  const ids = links.flatMap((link) => (link.kind === "youtube" && link.videoId ? [link.videoId] : []));
  let videos = new Map<string, Video | null>();
  let videosFailed = false;
  if (ids.length) {
    try {
      const found = await youtube.getVideos(ids);
      videos = new Map(ids.map((id, index) => [id, found[index]]));
    } catch (error) {
      console.error("YouTube request failed:", error instanceof Error ? error.message : error);
      videosFailed = true;
    }
  }

  const sources = await Promise.all(
    links.map(async (link): Promise<Source | ReadResult> => {
      if (link.kind === "youtube") {
        if (!link.videoId) return blank("YouTube link", null, "That isn't a link to a single video.");
        if (videosFailed) return blank("YouTube video", null, "Couldn't reach YouTube.");
        const video = videos.get(link.videoId);
        return video ? videoSource(video) : blank("YouTube video", null, "That video isn't available.");
      }
      try {
        const source = pageSource(link.url, await fetcher.fetchPage(link.url));
        const { title, text, ingredientLines } = source.content;
        // With no ingredient-like line there is nothing to ask the AI about.
        return text || ingredientLines
          ? source
          : blank(title || hostOf(link.url), source.creator, "Couldn't find a recipe there.");
      } catch (error) {
        if (!(error instanceof FetchError)) throw error;
        if (error.reason === "blocked" || error.reason === "too_large") return { rejected: error.message };
        return blank(`Recipe from ${hostOf(link.url)}`, hostOf(link.url), error.message);
      }
    }),
  );

  const readable = sources.filter((source): source is Source => "content" in source);
  let answers: Extraction[] = [];
  let aiProblem: string | null = null;
  if (readable.length) {
    try {
      answers = await extractRecipes(
        readable.map((source) => source.content),
        deps.ai ?? getAi(),
      );
    } catch (error) {
      // Over the rate limit nothing is saved: the same paste works a little later.
      if (!(error instanceof AiError) || error instanceof AiRateLimitError) throw error;
      aiProblem = error.message;
    }
  }

  return sources.map((source, index) => {
    if (!("content" in source)) return source;
    const link = links[index];
    if (aiProblem) return blank(source.content.title || hostOf(link.url), source.creator, aiProblem);
    return toCard(link.url, source, answers[readable.indexOf(source)]);
  });
}
