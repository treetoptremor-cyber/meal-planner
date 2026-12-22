import { z } from "zod";
import { isDate } from "./amounts";
import { BASICS } from "./basics";
import { CATEGORIES, PANTRY_LIMITS, STOCK_LEVELS, UNITS } from "./types";

// Request body shapes for the pantry API.

const date = z.string().refine(isDate, "Enter a real date.");

const fields = {
  name: z
    .string()
    .trim()
    .min(1, "Enter a name.")
    .max(PANTRY_LIMITS.nameLength, `A name can be up to ${PANTRY_LIMITS.nameLength} characters.`)
    // The database cannot store some of these.
    .refine((name) => !/\p{Cc}/u.test(name), "A name can't contain control characters."),
  category: z.enum(CATEGORIES),
  kind: z.enum(["tracked", "staple"]),
  qty: z
    .number()
    .positive("The amount must be more than zero.")
    .max(PANTRY_LIMITS.maxQty, "That amount looks too high.")
    .nullable(),
  unit: z.enum(UNITS).nullable(),
  grams: z
    .number()
    .positive("The weight must be more than zero.")
    .max(PANTRY_LIMITS.maxGrams, "That weight looks too high.")
    .nullable(),
  status: z.enum(STOCK_LEVELS),
  useBy: date.nullable(),
};

export const addItemsBody = z.strictObject({
  source: z.enum(["typed", "photo", "manual"]),
  items: z
    .array(z.strictObject(fields))
    .min(1, "There is nothing to save.")
    .max(PANTRY_LIMITS.itemsPerSave, `Save up to ${PANTRY_LIMITS.itemsPerSave} items at a time.`),
});

export const itemPatchBody = z.strictObject(fields).partial();

export const itemId = z.coerce.number().int().positive().max(2_147_483_647);

export const today = date;

/** The kitchen basics the user already has. Empty means none of them, or skipped. */
export const basicsBody = z.strictObject({
  have: z
    .array(z.string().refine((name) => BASICS.some((basic) => basic.name === name), "That isn't one of the basics."))
    .max(BASICS.length, "That is more than the basics listed."),
});
