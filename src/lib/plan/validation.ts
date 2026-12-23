import { z } from "zod";
import { LIMITS } from "@/lib/household/types";
import { isDate } from "@/lib/pantry/amounts";
import { PANTRY_LIMITS, STOCK_LEVELS } from "@/lib/pantry/types";
import { today } from "@/lib/pantry/validation";
import { PLAN_LIMITS, RATINGS } from "./types";
import { weekday } from "./week";

// Request shapes for the plan API.

export const weekParam = z
  .string({ message: "Say which week." })
  .refine((text) => isDate(text) && weekday(text) === 0, "A week starts on a Monday.");

const batchId = z.number().int().positive().max(2_147_483_647);

const aDay = z.string().refine(isDate, "That isn't a date.");

/** Which preps to plan around, and when to make the ones not made yet. */
const prepChoices = z.strictObject({
  use: z.array(z.strictObject({ id: batchId, day: aDay.optional() })).max(100),
  skip: z.array(batchId).max(100),
});

export const generateBody = z.strictObject({
  week: weekParam,
  preps: prepChoices.optional(),
  /** The phone's date, so preps aren't placed on days already gone. */
  today: today.optional(),
});

export const replanBody = z.strictObject({ week: weekParam, today: today.optional() });

export const weekPrepBody = z.strictObject({ week: weekParam, id: batchId, use: z.boolean() });

export const mealPatchBody = z
  .strictObject({
    status: z.enum(["planned", "skipped"]).optional(),
    /** How a cooked meal went. */
    rating: z.enum(RATINGS).nullable().optional(),
    locked: z.boolean().optional(),
    kind: z.enum(["idea", "leftover"]).optional(),
    /** A breakfast: set the morning to this library card. */
    cardId: z.number().int().positive().max(2_147_483_647).optional(),
    attendees: z.array(z.number().int().positive().max(2_147_483_647)).max(LIMITS.people).nullable().optional(),
    guests: z
      .number()
      .int("Guests are counted in whole people.")
      .min(0, "Guests can't be fewer than none.")
      .max(PLAN_LIMITS.guests, `Up to ${PLAN_LIMITS.guests} guests.`)
      .optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, "Nothing to change.");

export const mealId = z.coerce.number().int().positive().max(2_147_483_647);

const TYPED_MEALS = 21;
const typedMeal = z.number().int().positive().max(2_147_483_647);

/** Dishes typed in for meals of one week, and the broken rules the user has agreed to. */
export const typedBody = z.strictObject({
  week: weekParam,
  dishes: z
    .array(
      z.strictObject({
        meal: typedMeal,
        text: z
          .string()
          .trim()
          .regex(/\p{L}/u, "Type the name of a dish.")
          .max(PLAN_LIMITS.typed, `Keep each dish under ${PLAN_LIMITS.typed} characters.`),
      }),
    )
    .min(1, "Type a dish first.")
    .max(TYPED_MEALS)
    .refine((dishes) => new Set(dishes.map((dish) => dish.meal)).size === dishes.length, "Each meal can have one dish."),
  accepted: z
    .array(z.strictObject({ meal: typedMeal, person: typedMeal, rule: z.string().max(200) }))
    .max(1000)
    .default([]),
});

const itemId = z.number().int().positive().max(2_147_483_647);
export const eachOnce = (list: { itemId: number }[]) => new Set(list.map((entry) => entry.itemId)).size === list.length;

/** One amount to take from an entry, with any extra fields a caller allows. */
export const takeEntry = <Extra extends z.ZodRawShape>(extra: Extra) =>
  z.strictObject({
    itemId,
    qty: z
      .number({ message: "Enter an amount." })
      .min(0, "An amount can't be less than none.")
      .max(PANTRY_LIMITS.maxQty, "That amount looks too high."),
    ...extra,
  });

export const cookBody = z.strictObject({
  takes: z
    .array(takeEntry({}))
    .max(500)
    .refine(eachOnce, "Each pantry item can be listed once.")
    .optional(),
  staples: z
    .array(z.strictObject({ itemId, status: z.enum(STOCK_LEVELS) }))
    .max(500)
    .refine(eachOnce, "Each pantry item can be listed once.")
    .optional(),
});

const recordId = z.number().int().positive().max(2_147_483_647);

/** An extra to add: with a day and a meal, with just a day, or with neither for the week. */
export const extraBody = z
  .strictObject({
    week: weekParam,
    cardId: recordId,
    date: aDay.nullable().default(null),
    slot: z.enum(["breakfast", "lunch", "dinner"]).nullable().default(null),
  })
  .refine((body) => body.date !== null || body.slot === null, "Say which day's meal it goes with.");

export const extraPatchBody = z.strictObject({
  servings: z
    .number({ message: "Say how many servings." })
    .int("Give the servings as a whole number.")
    .min(1, "At least 1 serving.")
    .max(500, "That's a lot of servings."),
});

export const eatExtraBody = z.strictObject({
  /** The phone's date, for an extra that belongs to the week rather than a day. */
  today: today.optional(),
  /** Who had it. Left out: everyone it is for. */
  people: z.array(recordId).max(LIMITS.people).optional(),
});

export const extraId = mealId;

export const checkBody = z.strictObject({
  purchasedGrams: z.number().positive().max(1_000_000).optional(),
  checked: z.boolean(),
  /** The phone's date, which use-by dates count from. */
  today: today.optional(),
});

export const shoppingId = mealId;

const unit = z.enum(["g", "oz", "cup"]);
export const portionBody = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("set"),
    amount: z.number().positive(),
    unit,
    /** Unit originally typed, when the display was switched before saving. */
    from: unit.optional(),
    measured: z.strictObject({
      grams: z.number().min(1).max(5000),
      cups: z.number().min(0.001).max(5000).nullable(),
    }).optional(),
  }),
  z.strictObject({ action: z.literal("remove") }),
  z.strictObject({ action: z.literal("undo") }),
]);
export type PortionEdit = z.infer<typeof portionBody>;
