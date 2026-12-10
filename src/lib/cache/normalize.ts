import { createHash } from "node:crypto";

// Input normalization for cache keys (plan §2a): lowercase, trimmed, singular
// ingredient names, sorted lists, images keyed by the hash of their bytes.

const IRREGULAR: Record<string, string> = {
  leaves: "leaf",
  loaves: "loaf",
  halves: "half",
  cookies: "cookie",
  brownies: "brownie",
  smoothies: "smoothie",
  veggies: "veggie",
  pies: "pie",
  chilies: "chili",
  chillies: "chilli",
  quiches: "quiche",
  brioches: "brioche",
  ganaches: "ganache",
  mousses: "mousse",
  roes: "roe",
};

// Words ending in "s" that are not plurals.
const UNCHANGED = new Set(["molasses", "swiss", "gas", "hummus", "couscous", "asparagus", "schnapps", "watercress"]);

export function singularize(word: string): string {
  if (word.length <= 2 || UNCHANGED.has(word)) return word;
  if (Object.hasOwn(IRREGULAR, word)) return IRREGULAR[word];
  if (/(ss|us|is)$/.test(word)) return word;
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(oes|ches|shes|xes|sses|zzes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith("s")) return word.slice(0, -1);
  return word;
}

export function normalizeText(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

/** "  Cherry  Tomatoes " -> "cherry tomato". Also usable for `normalized_name` columns. */
export function normalizeIngredientName(name: string): string {
  return normalizeText(name).replace(/\p{L}+/gu, singularize);
}

// A production build gives pages and API routes their own copies of this module, and the
// one cache they share runs the code of whichever made it. So the two wrappers below carry
// a registered symbol, which every copy agrees on. `instanceof` knows only its own class.
const EXACT: unique symbol = Symbol.for("meal-planner.cache.exact");
const ORDERED: unique symbol = Symbol.for("meal-planner.cache.ordered");

/** A string that must be hashed exactly as written: URLs, video IDs, anything case-sensitive. */
export class Exact {
  readonly [EXACT] = true;
  constructor(readonly value: string) {}
}
export const exact = (value: string) => new Exact(value);

/** A list whose order matters. Plain arrays are sorted before hashing. */
export class Ordered {
  readonly [ORDERED] = true;
  constructor(readonly items: readonly unknown[]) {}
}
export const ordered = (items: readonly unknown[]) => new Ordered(items);

const isExact = (value: unknown): value is Exact => typeof value === "object" && value !== null && EXACT in value;
const isOrdered = (value: unknown): value is Ordered => typeof value === "object" && value !== null && ORDERED in value;

export function sha256(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Turns an input into a stable, normalized JSON-safe value. */
export function canonicalize(value: unknown): unknown {
  if (typeof value === "string") return normalizeIngredientName(value);
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Cache input numbers must be finite");
    return value;
  }
  if (isExact(value)) return value.value;
  if (value instanceof Uint8Array) return { $bytes: sha256(value) };
  if (isOrdered(value)) return value.items.map(canonicalize);
  if (Array.isArray(value)) {
    return value
      .map((item) => JSON.stringify(canonicalize(item)))
      .sort()
      .map((json) => JSON.parse(json) as unknown);
  }
  if (typeof value === "object" && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    const object = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(object)
        .filter((key) => object[key] !== undefined)
        .sort()
        .map((key) => [key, canonicalize(object[key])]),
    );
  }
  throw new TypeError(`Unsupported cache input of type ${typeof value}`);
}

export interface CacheKeyParts {
  service: string;
  purpose: string;
  model?: string;
  promptVersion?: string;
  input: unknown;
}

export function cacheKey({ service, purpose, model = "", promptVersion = "", input }: CacheKeyParts): string {
  return sha256(JSON.stringify([service, purpose, model, promptVersion, canonicalize(input)]));
}
