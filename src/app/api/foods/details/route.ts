import { apiRoute } from "@/lib/api";
import { fillFoodDetails, getFoodsState } from "@/lib/nutrition/store";

/** Micronutrients and portion sizes for foods matched before those were kept. */
export const POST = apiRoute(async () => {
  await fillFoodDetails();
  return getFoodsState();
});
