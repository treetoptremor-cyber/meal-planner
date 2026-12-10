import { z } from "zod";
import { LIMITS } from "@/lib/household/types";
import { isDate } from "@/lib/pantry/amounts";
import { PLAN_LIMITS } from "./types";
import { weekday } from "./week";

// Request shapes for the plan API.

export const weekParam = z
  .string({ message: "Say which week." })
  .refine((text) => isDate(text) && weekday(text) === 0, "A week starts on a Monday.");

export const weekBody = z.strictObject({ week: weekParam });

export const mealPatchBody = z
  .strictObject({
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
