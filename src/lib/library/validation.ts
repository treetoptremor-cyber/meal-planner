import { z } from "zod";
import { countDirections, isStepLike } from "@/lib/adapters/fetcher/instructions";
import { PANTRY_LIMITS, UNITS } from "@/lib/pantry/types";
import { storable } from "@/lib/storable";
import { COURSES, LIBRARY_LIMITS, MEAL_TYPES } from "./types";

// Request body shapes for the library API. Cards never hold cooking instructions, so
// text that reads as steps is turned away here too.

const NO_STEPS = "Cards don't keep cooking steps. Use the link for those.";

const line = (max: number, what: string) =>
  z
    .string()
    .trim()
    .max(max, `Keep the ${what} under ${max} characters.`)
    // The database cannot store some of these.
    .refine((text) => !/\p{Cc}/u.test(text), `The ${what} can't contain line breaks or control characters.`);

const shortText = (max: number, what: string) => line(max, what).refine((text) => !isStepLike(text), NO_STEPS);

const longText = (max: number, what: string) =>
  z
    .string()
    .transform((text) => (storable(text) as string).trim())
    .pipe(
      z
        .string()
        .max(max, `Keep the ${what} under ${max} characters.`)
        .refine((text) => countDirections(text) < 2, NO_STEPS),
    );

const optional = (text: z.ZodType<string>) => text.nullable().transform((value) => value || null);

const ingredient = z.strictObject({
  name: shortText(PANTRY_LIMITS.nameLength, "ingredient name").pipe(z.string().min(1, "Every ingredient needs a name.")),
  qty: z
    .number()
    .positive("Amounts must be more than zero.")
    .max(PANTRY_LIMITS.maxQty, "That amount looks too high.")
    .nullable(),
  unit: z.enum(UNITS).nullable(),
  grams: z
    .number()
    .positive("Weights must be more than zero.")
    .max(PANTRY_LIMITS.maxGrams, "That weight looks too high.")
    .nullable(),
});

export const cardBody = z.strictObject({
  title: line(LIBRARY_LIMITS.title, "title").pipe(z.string().min(1, "Enter a title.")),
  summary: longText(LIBRARY_LIMITS.summary, "summary").refine(
    (text) => text.split(/(?<=[.!?])\s+/).length <= 2,
    "Keep the summary to two sentences.",
  ),
  creator: optional(line(LIBRARY_LIMITS.creator, "creator")),
  cuisine: optional(shortText(LIBRARY_LIMITS.cuisine, "cuisine")),
  tags: z
    .array(shortText(LIBRARY_LIMITS.tag, "tag"))
    .max(LIBRARY_LIMITS.tags, `Use up to ${LIBRARY_LIMITS.tags} tags.`)
    .transform((tags) => [...new Set(tags.map((tag) => tag.toLowerCase()).filter(Boolean))]),
  cookMinutes: z
    .number()
    .int("Give the time in whole minutes.")
    .min(1, "The time must be at least a minute.")
    .max(LIBRARY_LIMITS.cookMinutes, "That time looks too long.")
    .nullable(),
  mealTypes: z.array(z.enum(MEAL_TYPES)).transform((types) => MEAL_TYPES.filter((type) => types.includes(type))),
  note: longText(LIBRARY_LIMITS.note, "note"),
  ingredients: z
    .array(ingredient)
    .max(LIBRARY_LIMITS.ingredients, `A card can list up to ${LIBRARY_LIMITS.ingredients} ingredients.`),
  course: z.enum(COURSES).optional(),
  servings: z
    .number()
    .int("Give the servings as a whole number.")
    .min(1, "A recipe makes at least one serving.")
    .max(1000, "That's a lot of servings.")
    .nullable()
    .optional(),
});

export const addLinksBody = z.strictObject({
  links: z.string().max(LIBRARY_LIMITS.linkText, "That's too much text. Paste just the links."),
});

export const cardId = z.coerce.number().int().positive().max(2_147_483_647);
