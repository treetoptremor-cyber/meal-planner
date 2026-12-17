import { z } from "zod";
import { LIMITS } from "@/lib/household/types";
import { today as date } from "@/lib/pantry/validation";
import { INTAKE_LIMITS } from "./types";

// Request shapes for the diary and "who ate" APIs.

const id = z.number().int().positive().max(2_147_483_647);
const idParam = z.coerce.number().int().positive().max(2_147_483_647);

const servings = z
  .number({ message: "Enter a number of servings." })
  .min(INTAKE_LIMITS.minServings, `At least ${INTAKE_LIMITS.minServings} of a serving.`)
  .max(INTAKE_LIMITS.maxServings, `Up to ${INTAKE_LIMITS.maxServings} servings.`);

export const entryId = idParam;

export const diaryQuery = z.strictObject({ date, person: idParam.optional() });

export const diaryDayBody = z.strictObject({ date, person: id });

export const quickLogBody = z.strictObject({
  date,
  person: id,
  text: z
    .string({ message: "Type what you ate." })
    .trim()
    .max(INTAKE_LIMITS.text, `Keep it short: up to ${INTAKE_LIMITS.text} characters.`)
    .refine((text) => /\p{L}/u.test(text), "Type what you ate."),
});

const code = z.string({ message: "Enter the barcode number." }).trim().max(32, "That doesn't look like a barcode number.");

export const barcodeLookupBody = z.strictObject({ code });

export const barcodeLogBody = z.strictObject({
  date,
  person: id,
  code,
  grams: z.number({ message: "Enter how much you had." }).positive("Enter how much you had.").max(5000, "Up to 5,000 g at a time."),
});

export const entryPatchBody = z.strictObject({ servings });

export const ateBody = z.strictObject({
  /** Everyone who ate. Anyone left out did not. */
  ate: z
    .array(z.strictObject({ personId: id, servings }))
    .max(LIMITS.people)
    .refine((list) => new Set(list.map((entry) => entry.personId)).size === list.length, "List each person once."),
});
