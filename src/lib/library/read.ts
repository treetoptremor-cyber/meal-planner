// Reads links into cards: fetch (cached), one AI call (cached per link), nothing saved here.
import { AiError, AiRateLimitError, getAi, type AiAdapter } from "@/lib/adapters/ai";
import { FetchError, getFetcher, type Page, type PageRecipe } from "@/lib/adapters/fetcher";
import { getYouTube, type Video } from "@/lib/adapters/youtube";
import { extractRecipes, type Extraction, type LinkContent } from "./extract";
import type { Link } from "./links";
import { readFields, recipeContent, recipeData, unreadFields, type RecipeSource } from "./recipe";
import { LIBRARY_LIMITS, type CardCheck, type Course, type MealType, type RecipeData, type StoredIngredient } from "./types";

export { minutesOf, servingsOf } from "./recipe";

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
  keywords: string[];
  category: string[];
  course: Course;
  check: CardCheck | null;
  aiRead: boolean;
  servings: number | null;
  recipeData: RecipeData | null;
}

/** A card to save, or a link to refuse. */
export type ReadResult = { card: ReadCard } | { rejected: string };

/** What fetching found, before the AI. */
interface Source {
  content: LinkContent;
  creator: string | null;
  recipe?: PageRecipe;
  /** The page's Recipe data, when it lists ingredients. */
  data?: RecipeSource;
  /** The ingredient list read from free text may not be whole. */
  incomplete?: boolean;
}

const MAX_LINES = 100;
const MAX_KEYWORDS = 20;
const MAX_DESCRIPTION = 8000;
const PAGE_TEXT_LIMIT = 20_000;

/** What a blank card says when the site turned the app away. */
export const BLOCKED_MESSAGE = "This site blocks the app. Open it and use the save button.";
/** The answers sites give to requests they don't want. */
const BLOCKING = new Set([401, 402, 403, 406, 429, 451, 503]);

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
    keywords: [],
    category: [],
    course: "main",
    check: null,
    aiRead: false,
    servings: null,
    recipeData: null,
  },
});

function pageSource(url: string, page: Page): Source {
  const recipe = page.recipes.find((candidate) => candidate.ingredients.length) ?? page.recipes[0];
  const title = recipe?.name ?? page.title;
  const creator = recipe?.author ?? page.siteName ?? hostOf(url);
  const lines = recipe?.ingredients.slice(0, MAX_LINES) ?? [];
  if (recipe && lines.length) {
    const data: RecipeSource = {
      title,
      author: creator,
      lines,
      yield: recipe.yield,
      cuisine: recipe.cuisine,
      category: recipe.category,
      keywords: recipe.keywords,
      times: { prep: recipe.prepTime, cook: recipe.cookTime, total: recipe.totalTime },
      dropped: Boolean(recipe.dropped),
    };
    return { content: recipeContent(data), creator, recipe, data };
  }
  return {
    content: {
      kind: "page-text",
      title,
      cuisine: recipe?.cuisine.slice(0, 5),
      category: recipe?.category.slice(0, 5),
      keywords: recipe?.keywords.slice(0, MAX_KEYWORDS),
      servings: recipe?.yield,
      text: page.text,
    },
    creator,
    recipe,
    incomplete: page.partial || page.text.length >= PAGE_TEXT_LIMIT,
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

function toCard(url: string, source: Source, found: Extraction): ReadResult {
  const { content, creator, recipe, data } = source;
  const isVideo = content.kind === "video-title" || content.kind === "video-description";
  const title = recipe?.name || found.title || content.title || hostOf(url);
  if (!found.isRecipe || (!isVideo && !found.ingredients.length)) {
    return blank(content.title || hostOf(url), creator, "Couldn't find a recipe there.");
  }
  const fields = readFields(found, {
    yield: recipe?.yield,
    cuisine: recipe?.cuisine ?? [],
    category: recipe?.category ?? [],
    keywords: recipe?.keywords ?? [],
    times: { prep: recipe?.prepTime, cook: recipe?.cookTime, total: recipe?.totalTime },
    structured: Boolean(data),
  });
  return {
    card: {
      ...fields,
      title: title.slice(0, LIBRARY_LIMITS.title).trim(),
      creator: creator?.slice(0, LIBRARY_LIMITS.creator) ?? null,
      sourceLines: content.ingredientLines ?? [],
      partial:
        content.kind === "recipe-data"
          ? Boolean(recipe?.dropped)
          : content.kind === "video-title" || Boolean(source.incomplete || recipe?.dropped) || !found.completeList,
      readProblem: null,
      keywords: recipe?.keywords ?? [],
      category: recipe?.category ?? [],
      aiRead: true,
      recipeData: data ? recipeData(data) : null,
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
        const turnedAway = error.reason === "status" && BLOCKING.has(error.status ?? 0);
        return blank(`Recipe from ${hostOf(link.url)}`, hostOf(link.url), turnedAway ? BLOCKED_MESSAGE : error.message);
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
    if (aiProblem) {
      // A page's own ingredient list is kept, so reading it again needs no second fetch.
      return source.data
        ? { card: { ...unreadFields(source.data), readProblem: aiProblem } }
        : blank(source.content.title || hostOf(link.url), source.creator, aiProblem);
    }
    return toCard(link.url, source, answers[readable.indexOf(source)]);
  });
}
