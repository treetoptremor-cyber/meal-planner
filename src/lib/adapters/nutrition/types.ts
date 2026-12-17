export type FdcDataType = "Foundation" | "SR Legacy" | "Survey (FNDDS)" | "Branded";

export interface FoodSearchHit {
  fdcId: number;
  description: string;
  dataType: string;
  /** Per 100 g, so a food without an energy value can be passed over before fetching details. */
  nutrients?: FoodNutrient[];
  /** Branded foods only: the barcode number as the label data gives it. */
  gtinUpc?: string;
}

export interface FoodNutrient {
  /** FDC nutrient ID, e.g. 1008 energy (kcal), 2047/2048 energy on Foundation foods. */
  id: number;
  /** FDC's own name for it, such as "Sodium, Na". */
  name?: string;
  unit: string;
  /** Amount per 100 g. */
  amount: number;
}

/** A household measure and what it weighs, such as { label: "1 cup, chopped", grams: 128 }. */
export interface FoodPortion {
  label: string;
  grams: number;
}

export interface FoodDetails extends FoodSearchHit {
  /** Every nutrient FDC gives a value for, micronutrients included. */
  nutrients: FoodNutrient[];
  portions?: FoodPortion[];
  /** Branded foods only. */
  brand?: string;
}

export interface NutritionTransport {
  search(query: string, dataTypes: FdcDataType[], pageSize: number): Promise<FoodSearchHit[]>;
  /** One request for up to 20 IDs; results in ID order, `null` if unknown. */
  foods(ids: number[]): Promise<(FoodDetails | null)[]>;
}

/** Energy, protein, fat, carbohydrate and fiber, including the Foundation-food variants. */
export const MACRO_NUTRIENT_IDS = new Set([1008, 2047, 2048, 1062, 1003, 1004, 1085, 1005, 1050, 1079, 2033]);
