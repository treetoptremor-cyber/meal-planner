import { z } from "zod";
import { storable } from "@/lib/storable";
import { LIMITS, MACRO_KEYS, MACRO_LABELS, MACRO_LIMITS } from "./types";

// Request body shapes for the household API.

// Pasted text can carry characters the database refuses, so those are dropped.
const text = (max: number, name: string) =>
  z
    .string()
    .transform((value) => (storable(value) as string).trim())
    .pipe(z.string().max(max, `${name} can be up to ${max} characters.`));

const name = text(LIMITS.nameLength, "A name").pipe(z.string().min(1, "Enter a name."));

const list = (max: number, name: string) =>
  z
    .array(text(LIMITS.labelLength, name))
    .max(max, `Too many entries for ${name.toLowerCase()}.`)
    .transform((items) => [...new Set(items.filter(Boolean))]);

const macroTargets = z
  .strictObject(
    Object.fromEntries(
      MACRO_KEYS.map((key) => [
        key,
        z
          .number()
          .min(0, `${MACRO_LABELS[key]} can't be negative.`)
          .max(MACRO_LIMITS[key], `${MACRO_LABELS[key]} looks too high.`)
          .optional(),
      ]),
    ) as Record<(typeof MACRO_KEYS)[number], z.ZodOptional<z.ZodNumber>>,
  )
  .transform((targets) => (Object.values(targets).some((value) => value !== undefined) ? targets : null));

export const personId = z.coerce.number().int().positive().max(2_147_483_647);

export const newPersonBody = z.strictObject({ name });

export const personPatchBody = z.strictObject({
  name: name.optional(),
  isPrimary: z.literal(true).optional(),
  preferences: z
    .strictObject({
      diet: text(LIMITS.labelLength, "Diet"),
      dislikes: list(50, "Dislikes"),
      cuisines: list(30, "Cuisines"),
    })
    .optional(),
  macroTargets: macroTargets.nullable().optional(),
});

export const newRuleBody = z.strictObject({
  text: text(200, "A rule").pipe(z.string().min(1, "Type a food or diet.")),
  kind: z.enum(["allergy", "diet", "avoid"]).default("avoid"),
});

const ruleKey = z.string().min(1).max(LIMITS.labelLength);
const terms = z.array(text(LIMITS.labelLength, "A food")).max(LIMITS.termsPerRule);

export const ruleTermsBody = z.strictObject({
  key: ruleKey,
  add: terms.optional(),
  remove: terms.optional(),
  restore: z.boolean().optional(),
});

export const removeRuleBody = z.strictObject({ key: ruleKey });

const cookMinutes = z
  .number()
  .int("Cooking time must be a whole number of minutes.")
  .min(LIMITS.minCookMinutes, `Cooking time must be at least ${LIMITS.minCookMinutes} minutes.`)
  .max(LIMITS.maxCookMinutes, `Cooking time can be up to ${LIMITS.maxCookMinutes} minutes.`);

export const settingsBody = z.strictObject({
  units: z.enum(["us", "metric"]).optional(),
  weekStart: z.enum(["monday", "sunday"]).optional(),
  maxCookMinutesWeekday: cookMinutes.optional(),
  maxCookMinutesWeekend: cookMinutes.optional(),
  equipment: list(40, "Equipment").optional(),
  leftoversDefault: z.boolean().optional(),
  /** Sent back along with the other settings; it is changed through /api/breakfasts instead. */
  myBreakfasts: z.array(z.number().int()).max(100).optional(),
  packedLunchDays: z
    .array(z.number().int().min(0).max(6))
    .max(7)
    .transform((days) => [...new Set(days)].sort())
    .optional(),
});
