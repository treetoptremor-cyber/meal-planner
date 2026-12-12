import { z } from "zod";
import { isStepLike } from "@/lib/adapters/fetcher/instructions";
import { LIBRARY_LIMITS } from "@/lib/library/types";
import { PANTRY_LIMITS, UNITS } from "@/lib/pantry/types";
import { BREAKFAST_LIMITS } from "./types";

const id = z.number().int().positive().max(2_147_483_647);

const line = (max: number, what: string) =>
  z
    .string()
    .trim()
    .max(max, `Keep the ${what} under ${max} characters.`)
    .refine((text) => !/\p{Cc}/u.test(text), `The ${what} can't contain line breaks or control characters.`)
    .refine((text) => !isStepLike(text), "Breakfasts don't keep cooking steps. Just the ingredients.");

export const mineBody = z
  .strictObject({ add: z.array(id).max(60).optional(), remove: z.array(id).max(60).optional() })
  .refine((body) => (body.add?.length ?? 0) + (body.remove?.length ?? 0) > 0, "Nothing to change.");

export const parseBody = z.strictObject({
  text: z.string().max(BREAKFAST_LIMITS.text, `That's too much text. Keep it under ${BREAKFAST_LIMITS.text} characters.`),
});

const ingredient = z.strictObject({
  name: line(PANTRY_LIMITS.nameLength, "ingredient name").pipe(z.string().min(1, "Every ingredient needs a name.")),
  qty: z.number().positive("Amounts must be more than zero.").max(PANTRY_LIMITS.maxQty, "That amount looks too high.").nullable(),
  unit: z.enum(UNITS).nullable(),
  grams: z.number().positive("Weights must be more than zero.").max(PANTRY_LIMITS.maxGrams, "That weight looks too high.").nullable(),
  query: line(80, "search words").default(""),
});

export const saveBody = z.strictObject({
  breakfasts: z
    .array(
      z.strictObject({
        title: line(LIBRARY_LIMITS.title, "title").pipe(z.string().min(1, "Give every breakfast a name.")),
        cuisine: line(LIBRARY_LIMITS.cuisine, "cuisine").nullable().transform((value) => value || null),
        ingredients: z
          .array(ingredient)
          .min(1, "Each breakfast needs at least one ingredient.")
          .max(BREAKFAST_LIMITS.ingredients, `A breakfast can list up to ${BREAKFAST_LIMITS.ingredients} ingredients.`),
      }),
    )
    .max(BREAKFAST_LIMITS.drafts),
  /** Add them to My breakfasts too. */
  addToMine: z.boolean(),
});
