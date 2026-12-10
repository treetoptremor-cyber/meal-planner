import type { FdcDataType, FoodDetails } from "./types";

// Test fixtures written for this project. Values are rounded approximations per
// 100 g, and the IDs are made up so they cannot be mistaken for real FDC records.

type Row = [description: string, dataType: FdcDataType, kcal: number, protein: number, fat: number, carbs: number, fiber: number];

const ROWS: Row[] = [
  ["Carrots, raw", "SR Legacy", 41, 0.9, 0.2, 9.6, 2.8],
  ["Kale, raw", "SR Legacy", 35, 2.9, 1.5, 4.4, 4.1],
  ["Turkey, ground, raw", "SR Legacy", 148, 19.7, 7.7, 0, 0],
  ["Chicken, thigh, meat only, raw", "SR Legacy", 121, 19.7, 4.1, 0, 0],
  ["Chicken, breast, meat only, raw", "Foundation", 106, 22.5, 1.9, 0, 0],
  ["Beef, ground, 85% lean, raw", "SR Legacy", 215, 18.6, 15, 0, 0],
  ["Salmon, Atlantic, raw", "SR Legacy", 208, 20.4, 13.4, 0, 0],
  ["Egg, whole, raw", "SR Legacy", 143, 12.6, 9.5, 0.7, 0],
  ["Milk, whole", "SR Legacy", 61, 3.2, 3.3, 4.8, 0],
  ["Yogurt, Greek, plain", "SR Legacy", 97, 9, 5, 4, 0],
  ["Cheese, cheddar", "SR Legacy", 403, 24.9, 33.1, 1.3, 0],
  ["Butter, salted", "SR Legacy", 717, 0.9, 81.1, 0.1, 0],
  ["Olive oil", "SR Legacy", 884, 0, 100, 0, 0],
  ["Rice, white, uncooked", "SR Legacy", 365, 7.1, 0.7, 80, 1.3],
  ["Pasta, dry", "SR Legacy", 371, 13, 1.5, 74.7, 3.2],
  ["Bread, whole wheat", "SR Legacy", 252, 12.4, 3.5, 42.7, 6],
  ["Flour, wheat, all-purpose", "SR Legacy", 364, 10.3, 1, 76.3, 2.7],
  ["Oats, rolled", "SR Legacy", 379, 13.2, 6.5, 67.7, 10.1],
  ["Potatoes, raw", "SR Legacy", 77, 2.1, 0.1, 17.5, 2.1],
  ["Sweet potato, raw", "SR Legacy", 86, 1.6, 0.1, 20.1, 3],
  ["Onions, raw", "SR Legacy", 40, 1.1, 0.1, 9.3, 1.7],
  ["Garlic, raw", "SR Legacy", 149, 6.4, 0.5, 33.1, 2.1],
  ["Tomatoes, raw", "SR Legacy", 18, 0.9, 0.2, 3.9, 1.2],
  ["Spinach, raw", "SR Legacy", 23, 2.9, 0.4, 3.6, 2.2],
  ["Broccoli, raw", "SR Legacy", 34, 2.8, 0.4, 6.6, 2.6],
  ["Peppers, bell, red, raw", "SR Legacy", 31, 1, 0.3, 6, 2.1],
  ["Beans, black, canned", "SR Legacy", 91, 6, 0.4, 16.6, 6.9],
  ["Chickpeas, canned", "SR Legacy", 139, 7, 2.8, 22.5, 6.4],
  ["Lentils, dry", "SR Legacy", 352, 24.6, 1.1, 63.4, 10.7],
  ["Tofu, firm, raw", "SR Legacy", 144, 17.3, 8.7, 2.8, 2.3],
  ["Banana, raw", "SR Legacy", 89, 1.1, 0.3, 22.8, 2.6],
  ["Apples, raw, with skin", "SR Legacy", 52, 0.3, 0.2, 13.8, 2.4],
];

const nutrient = (id: number, unit: string, amount: number) => ({ id, unit, amount });

export const FOOD_FIXTURES: FoodDetails[] = [
  ...ROWS.map(([description, dataType, kcal, protein, fat, carbs, fiber], index) => ({
    fdcId: 900001 + index,
    description,
    dataType,
    nutrients: [
      // Foundation foods report energy as 2047/2048 instead of 1008.
      ...(dataType === "Foundation"
        ? [nutrient(2047, "kcal", kcal), nutrient(2048, "kcal", kcal)]
        : [nutrient(1008, "kcal", kcal)]),
      nutrient(1003, "g", protein),
      nutrient(1004, "g", fat),
      nutrient(1005, "g", carbs),
      nutrient(1079, "g", fiber),
    ],
  })),
];
