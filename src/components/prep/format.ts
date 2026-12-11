import { formatWeight } from "@/lib/pantry/amounts";
import type { PrepRecipe } from "@/lib/prep/types";

type Units = "us" | "metric";

/** "25 min", "1 hr 30 min". */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} hr${rest ? ` ${rest} min` : ""}`;
}

/** A ferment takes days; everything else, minutes. */
export const formatTime = ({ kind, minutes, readyDays }: Pick<PrepRecipe, "kind" | "minutes" | "readyDays">) =>
  kind === "ferment" ? `ferments ${readyDays} days` : formatMinutes(minutes);

export const formatKeeping = ({ fridgeDays, freezerDays }: Pick<PrepRecipe, "fridgeDays" | "freezerDays">) =>
  `${fridgeDays} ${fridgeDays === 1 ? "day" : "days"} in the fridge${
    freezerDays === null ? ", don't freeze" : `, ${freezerDays} in the freezer`
  }`;

export const formatYield = (recipe: Pick<PrepRecipe, "yieldGrams">, units: Units) =>
  `Makes about ${formatWeight(recipe.yieldGrams, units)}`;
