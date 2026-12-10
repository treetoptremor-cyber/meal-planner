export type FdcDataType = "Foundation" | "SR Legacy" | "Survey (FNDDS)" | "Branded";

export interface FoodSearchHit {
  fdcId: number;
  description: string;
  dataType: string;
  /** Per 100 g, so a food without an energy value can be passed over before fetching details. */
  nutrients?: FoodNutrient[];
}

export interface FoodNutrient {
  /** FDC nutrient ID, e.g. 1008 energy (kcal), 2047/2048 energy on Foundation foods. */
  id: number;
  unit: string;
  /** Amount per 100 g. */
  amount: number;
}

export interface FoodDetails extends FoodSearchHit {
  nutrients: FoodNutrient[];
}

export interface NutritionTransport {
  search(query: string, dataTypes: FdcDataType[], pageSize: number): Promise<FoodSearchHit[]>;
  /** One request for up to 20 IDs; results in ID order, `null` if unknown. */
  foods(ids: number[]): Promise<(FoodDetails | null)[]>;
}

/** Energy, protein, fat, carbohydrate and fiber, including the Foundation-food variants. */
export const MACRO_NUTRIENT_IDS = new Set([1008, 2047, 2048, 1062, 1003, 1004, 1085, 1005, 1050, 1079, 2033]);
