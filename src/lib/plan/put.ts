// Putting a dish into a slot, and saying where it came from.
import type { MealRow } from "./board";
import type { Dish } from "./types";

export function putCard(row: MealRow, card: { id: number; dish: Dish }): void {
  row.portion = null;
  row.cardId = card.id;
  row.idea = card.dish;
  row.source = "library";
  row.allowed = [];
}

export function putIdea(row: MealRow, dish: Dish): void {
  row.portion = null;
  row.cardId = null;
  row.idea = dish;
  row.source = "ai";
  row.allowed = [];
}

/** A breakfast made from a batch of prepped food. */
export function putPrep(row: MealRow, dish: Dish): void {
  row.portion = null;
  row.cardId = null;
  row.idea = dish;
  row.source = "prep";
  row.allowed = [];
}
