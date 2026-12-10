import { z } from "zod";
import { FOOD_QUERY_LENGTH } from "./types";

// Request body shapes for the foods API.

const query = z
  .string()
  .trim()
  .min(1, "Type the name of a food.")
  .max(FOOD_QUERY_LENGTH, `Keep the search under ${FOOD_QUERY_LENGTH} characters.`);

export const searchBody = z.strictObject({ query });

const databaseId = z.number().int().positive().max(2_147_483_647);

export const matchBody = z.strictObject({ fdcId: databaseId.nullable(), query: query.optional() });

export const foodId = z.coerce.number().int().positive().max(2_147_483_647);
