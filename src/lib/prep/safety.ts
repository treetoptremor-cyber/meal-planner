// Food-safety checks and notes for batch prep. Shared by server and browser code, so this file
// imports nothing server-only. Sources are listed in the header of table.ts.
import { EGG_DISH_SAFETY, KIDNEY_BEAN_WARNING, PREP_TABLE, UNKNOWN_PROTEIN_SAFETY } from "./table";
import type { PrepKind } from "./types";

/** The lowest salt a ferment may have, for the weight of everything salted. */
export const FERMENT_MIN_SALT = 0.02;

const SALT = /\bsalt\b/i;

interface Weighed {
  name: string;
  unit: string | null;
  grams: number | null;
}

/**
 * Salt as a share of what it is salting, or null when a weight is missing. Anything else in the
 * jar counts against it, water included, so that thinning a ferment is noticed.
 */
export function saltShare(inputs: readonly Weighed[]): number | null {
  let salt = 0;
  let rest = 0;
  for (const { name, grams } of inputs) {
    if (grams === null) return null;
    if (SALT.test(name)) salt += grams;
    else rest += grams;
  }
  return rest > 0 ? salt / rest : null;
}

function saltWarning(inputs: readonly Weighed[]): string | null {
  if (!inputs.length) return null;
  const share = saltShare(inputs);
  if (share === null) {
    return "Give every input a weight, so the salt can be checked. Too little salt makes a ferment unsafe.";
  }
  // A hair under, from rounding to whole grams, is not under.
  if (share >= FERMENT_MIN_SALT - 0.0001) return null;
  const percent = Math.floor(share * 1000) / 10;
  return `Only ${percent}% salt by weight. A ferment needs at least ${FERMENT_MIN_SALT * 100}% to be safe: add more salt.`;
}

/** Dry kidney beans must be fully boiled. Canned and cooked ones already are. */
const dryKidneyBeans = ({ name, unit }: { name: string; unit: string | null }) =>
  /\b(?:kidney beans?|cannellini)\b/i.test(name) &&
  !/\b(?:canned|cooked|precooked|tinned|jarred|leftover|prepped)\b/i.test(name) &&
  unit !== "can" &&
  unit !== "jar";

/** What to warn about in these inputs, or null. */
export function warningFor(
  inputs: readonly { name: string; unit: string | null; grams?: number | null }[],
  kind?: PrepKind,
): string | null {
  if (kind === "ferment") return saltWarning(inputs.map((input) => ({ ...input, grams: input.grams ?? null })));
  return inputs.some(dryKidneyBeans) ? KIDNEY_BEAN_WARNING : null;
}

/** A short note on cooking or keeping this safely, or null. */
export function safetyNote(kind: PrepKind, main: string, inputs: readonly { name: string }[] = []): string | null {
  if (kind === "pickle") return "A refrigerator pickle, not canned: keep it in the fridge, never on a shelf.";
  if (kind === "ferment") {
    return "Ferments at room temperature (70 to 75°F), then goes in the fridge. These figures are for shredded vegetables salted dry; brined whole vegetables need a tested recipe.";
  }
  if (kind === "other" || kind === "sauce") {
    return inputs.some((input) => /\beggs?\b/i.test(input.name)) ? EGG_DISH_SAFETY : null;
  }
  if (kind !== "protein") return null;
  const name = main.trim().toLowerCase();
  const row = PREP_TABLE.find(
    (entry) => entry.kind === "protein" && [entry.name, ...(entry.aliases ?? [])].includes(name),
  );
  return row ? (row.safety ?? null) : UNKNOWN_PROTEIN_SAFETY;
}

/** The most days in the fridge the guidance allows, and how to say so. Null: nothing to add. */
export function fridgeLimit(kind: PrepKind, main: string): { days: number; text: string } | null {
  if (kind === "ferment") return null;
  if (kind === "pickle") {
    return { days: 14, text: "Extension guidance for quick refrigerator pickles is about 2 weeks." };
  }
  if (kind === "protein" && /^eggs?$/i.test(main.trim())) {
    return { days: 7, text: "FDA guidance for hard-cooked eggs is 1 week in the fridge." };
  }
  return {
    days: 4,
    text: "US food-safety guidance for cooked food is 3 to 4 days in the fridge. Keep it longer only if you know it is safe.",
  };
}
