import { z } from "zod";
import { countDirections, isStepLike } from "@/lib/adapters/fetcher/instructions";
import { isDate } from "@/lib/pantry/amounts";
import { PANTRY_LIMITS, UNITS } from "@/lib/pantry/types";
import { today } from "@/lib/pantry/validation";
import { cookBody, eachOnce, takeEntry, weekParam } from "@/lib/plan/validation";
import { storable } from "@/lib/storable";
import { METHODS, PREP_KINDS, PREP_LIMITS } from "./types";

// Request body shapes for the prep API. Batch prep never holds cooking steps, so text that
// reads as steps is turned away.

const NO_STEPS = "Batch prep doesn't keep cooking steps. Just the ingredients, amounts and times.";

const name = (max: number, what: string) =>
  z
    .string()
    .trim()
    .max(max, `Keep the ${what} under ${max} characters.`)
    // The database cannot store some of these.
    .refine((text) => !/\p{Cc}/u.test(text), `The ${what} can't contain line breaks or control characters.`)
    .refine((text) => !isStepLike(text), NO_STEPS);

const note = z
  .string()
  .transform((text) => (storable(text) as string).replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .max(PREP_LIMITS.note, `Keep the note under ${PREP_LIMITS.note} characters.`)
      .refine((text) => countDirections(text) < 2 && !isStepLike(text), NO_STEPS),
  );

const amount = (what: string, max: number) =>
  z.number().positive(`${what} must be more than zero.`).max(max, `That ${what.toLowerCase()} looks too high.`).nullable();

const input = z.strictObject({
  name: name(PANTRY_LIMITS.nameLength, "ingredient name").pipe(z.string().min(1, "Every input needs a name.")),
  qty: amount("Amount", PANTRY_LIMITS.maxQty),
  unit: z.enum(UNITS).nullable(),
  grams: amount("Weight", PANTRY_LIMITS.maxGrams),
});

const whole = (what: string, min: number, max: number) =>
  z
    .number({ message: `Enter the ${what}.` })
    .int(`Give the ${what} as a whole number.`)
    .min(min, `The ${what} must be at least ${min}.`)
    .max(max, `The ${what} can be up to ${max}.`);

const recipe = {
  kind: z.enum(PREP_KINDS),
  mainInput: name(PANTRY_LIMITS.nameLength, "main ingredient"),
  yieldGrams: z
    .number()
    .positive("The yield must be more than zero.")
    .max(PREP_LIMITS.maxYield, "That yield looks too high.")
    .nullable(),
  method: z.enum(METHODS).optional(),
  minutes: whole("time in minutes", 0, PREP_LIMITS.maxMinutes),
  readyDays: whole("days to ferment", 0, PREP_LIMITS.maxReadyDays).optional(),
  // How long is allowed depends on the kind, which the store checks.
  fridgeDays: whole("days in the fridge", 1, 180),
  freezerDays: whole("days in the freezer", 1, PREP_LIMITS.maxFreezerDays).nullable(),
  note,
  /** For a breakfast: how many servings one batch makes. */
  breakfast: z.boolean().optional(),
  portions: z
    .number({ message: "Say how many servings a batch makes." })
    .min(1, "A batch makes at least 1 serving.")
    .max(PREP_LIMITS.maxPortions, `A batch makes up to ${PREP_LIMITS.maxPortions} servings.`)
    .nullable()
    .optional(),
  /** A rough weight of it in one person's lunch bowl. Null: the usual figure for its kind. */
  bowlGrams: amount("Weight in a bowl", 2000).optional(),
};

export const templateBody = z.strictObject({
  ...recipe,
  name: name(PREP_LIMITS.name, "name").pipe(z.string().min(1, "Give it a name.")),
  inputs: z
    .array(input)
    .min(1, "Add at least one ingredient.")
    .max(PREP_LIMITS.inputs, `A batch can have up to ${PREP_LIMITS.inputs} ingredients.`),
});

const ingredient = name(PANTRY_LIMITS.nameLength, "ingredient name").pipe(z.string().min(1, "Name the ingredient."));

/** A template still being written, and one change to make to it from the table. */
export const adaptBody = z
  .strictObject({
    recipe: z.strictObject({
      ...recipe,
      name: name(PREP_LIMITS.name, "name"),
      inputs: z.array(input).max(PREP_LIMITS.inputs),
    }),
    /** Another main ingredient. */
    mainInput: ingredient.optional(),
    /** Another cooking method. */
    method: z.enum(METHODS).optional(),
    /** One input swapped for another. */
    swap: z.strictObject({ from: ingredient, to: ingredient }).optional(),
  })
  .refine(
    (body) => [body.mainInput, body.method, body.swap].filter((change) => change !== undefined).length === 1,
    "Give one change at a time.",
  );

const id = z.number().int().positive().max(2_147_483_647);

const scale = z
  .number({ message: "Say how many batches." })
  .min(PREP_LIMITS.minScale, `Make at least ${PREP_LIMITS.minScale} of a batch.`)
  .max(PREP_LIMITS.maxScale, `Up to ${PREP_LIMITS.maxScale} batches at once.`);

const day = z.string().refine(isDate, "That isn't a date.");

export const planBody = z.strictObject({ recipeId: id, scale, day: day.optional() });
export const batchBody = z
  .strictObject({ scale: scale.optional(), day: day.optional() })
  .refine((body) => (body.scale === undefined) !== (body.day === undefined), "Change the size or the day.");

export const makeBody = cookBody.extend({
  requestId: z.uuid().optional(),
  /**
   * `cooked` is the "Already cooked" switch for an item taken as the main ingredient: true for
   * cooked weight, false for dry or raw. Left out, the code's guess from the name and unit.
   */
  takes: z
    .array(takeEntry({ cooked: z.boolean().optional() }))
    .max(500)
    .refine(eachOnce, "Each pantry item can be listed once.")
    .optional(),
  storage: z.enum(["fridge", "freezer"]),
  yieldGrams: z
    .number()
    .positive("The weight must be more than zero.")
    .max(PREP_LIMITS.maxYield, "That weight looks too high.")
    .optional(),
  today,
});

export const prepId = z.coerce.number().int().positive().max(2_147_483_647);

/** Every change answers with the screen for this week. */
export const weekOf = (request: Request) => weekParam.parse(new URL(request.url).searchParams.get("week"));
