import { apiRoute } from "@/lib/api";
import { getFoodsState, matchPantryFoods } from "@/lib/nutrition/store";

// Many foods mean many searches.
export const maxDuration = 120;

/** Looks up the pantry foods that have no match yet. */
export const POST = apiRoute(async () => {
  await matchPantryFoods();
  return getFoodsState();
});
