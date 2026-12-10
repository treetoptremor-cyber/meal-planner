import { z } from "zod";
import { LIMITS } from "@/lib/household/types";
import { isDate } from "@/lib/pantry/amounts";
import { PANTRY_LIMITS, STOCK_LEVELS } from "@/lib/pantry/types";
import { today } from "@/lib/pantry/validation";
import { PLAN_LIMITS } from "./types";
import { weekday } from "./week";

// Request shapes for the plan API.

export const weekParam = z
  .string({ message: "Say which week." })
  .refine((text) => isDate(text) && weekday(text) === 0, "A week starts on a Monday.");

export const weekBody = z.strictObject({ week: weekParam });

export const mealPatchBody = z
  .strictObject({
    status: z.enum(["planned", "skipped"]).optional(),
    locked: z.boolean().optional(),
    kind: z.enum(["idea", "leftover"]).optional(),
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

const itemId = z.number().int().positive().max(2_147_483_647);
const eachOnce = (list: { itemId: number }[]) => new Set(list.map((entry) => entry.itemId)).size === list.length;

export const cookBody = z.strictObject({
  takes: z
    .array(
      z.strictObject({
        itemId,
        qty: z
          .number({ message: "Enter an amount." })
          .min(0, "An amount can't be less than none.")
          .max(PANTRY_LIMITS.maxQty, "That amount looks too high."),
      }),
    )
    .max(500)
    .refine(eachOnce, "Each pantry item can be listed once.")
    .optional(),
  staples: z
    .array(z.strictObject({ itemId, status: z.enum(STOCK_LEVELS) }))
    .max(500)
    .refine(eachOnce, "Each pantry item can be listed once.")
    .optional(),
});

export const checkBody = z.strictObject({
  checked: z.boolean(),
  /** The phone's date, which use-by dates count from. */
  today: today.optional(),
});

export const shoppingId = mealId;
