import { createHash } from "node:crypto";
import { normalizeIngredientName } from "./text";

// Input normalization for cache keys (plan §2a): lowercase, trimmed, singular
// ingredient names, sorted lists, images keyed by the hash of their bytes.

export { normalizeIngredientName, normalizeText, singularize } from "./text";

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
