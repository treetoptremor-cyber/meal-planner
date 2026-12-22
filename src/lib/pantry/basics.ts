// The kitchen basics a first shopping list asks about once: what most cooks have at home but
// a new pantry doesn't list. Shared by server and browser code, so this file must not import
// anything server-only.
import type { Category } from "./types";

export interface Basic {
  /** Written the way recipes name it, so a recipe's "kosher salt" still matches "salt". */
  name: string;
  /** Always a staple category: a basic is in, low or out, never weighed. */
  category: Extract<Category, "spices" | "oils_condiments">;
}

export const BASICS: readonly Basic[] = [
  { name: "salt", category: "spices" },
  { name: "black pepper", category: "spices" },
  { name: "garlic powder", category: "spices" },
  { name: "onion powder", category: "spices" },
  { name: "paprika", category: "spices" },
  { name: "cumin", category: "spices" },
  { name: "oregano", category: "spices" },
  { name: "cinnamon", category: "spices" },
  { name: "chili flakes", category: "spices" },
  { name: "olive oil", category: "oils_condiments" },
  { name: "vegetable oil", category: "oils_condiments" },
  { name: "vinegar", category: "oils_condiments" },
  { name: "soy sauce", category: "oils_condiments" },
  { name: "mustard", category: "oils_condiments" },
  { name: "honey", category: "oils_condiments" },
];

/** Whether the first shopping list should ask which basics are already at home. */
export interface BasicsState {
  needed: boolean;
  basics: readonly Basic[];
}
