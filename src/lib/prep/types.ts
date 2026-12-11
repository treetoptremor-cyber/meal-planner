// Batch prep. Shared by server and browser code, so this file must not import anything
// server-only.
import type { Unit } from "@/lib/pantry/types";
import type { CookPreview } from "@/lib/plan/types";

export const PREP_KIND_LABELS = {
  grain: "Grains",
  legume: "Beans and lentils",
  stock: "Stocks",
  dressing: "Dressings",
  sauce: "Sauces",
  other: "Other",
} as const;
export type PrepKind = keyof typeof PREP_KIND_LABELS;
export const PREP_KINDS = Object.keys(PREP_KIND_LABELS) as [PrepKind, ...PrepKind[]];

/** These are built around one ingredient, whose weight the water and yield follow. */
export const hasMainInput = (kind: PrepKind) => kind === "grain" || kind === "legume" || kind === "stock";

export type Storage = "fridge" | "freezer";

export interface PrepInput {
  name: string;
  qty: number | null;
  unit: Unit | null;
  /** What the amount weighs. Null means unknown. */
  grams: number | null;
}

/** A template, for one batch. Never holds cooking steps. */
export interface PrepRecipe {
  name: string;
  kind: PrepKind;
  /** The grain, legume or other ingredient it is built around. Empty if none. */
  mainInput: string;
  inputs: PrepInput[];
  yieldGrams: number;
  minutes: number;
  fridgeDays: number;
  /** Null: not worth freezing. */
  freezerDays: number | null;
  note: string;
  /** The times and yield are a kind's defaults, for an ingredient the built-in table lacks. */
  guess: boolean;
}

/** What a pantry entry made by batch prep was made from. Hard rules follow it (plan §4). */
export interface MadeFrom {
  batchId: number;
  recipeName: string;
  kind: PrepKind;
  mainInput: string;
  /** For stock: the stock it stands for, such as "chicken stock". */
  stockKind: string | null;
  /** For grains and legumes: grams cooked from one gram dry. */
  ratio: number | null;
  /** Everything that went in, including what was inside prepped food used for it. */
  contents: string[];
  inputs: PrepInput[];
  yieldGrams: number;
}

export interface TemplateView extends PrepRecipe {
  id: number;
  /** A built-in starter the user hasn't changed. */
  starter: boolean;
  /** Who it isn't safe for, and why. */
  breaks: string[];
  /** A food-safety warning, such as for dry kidney beans. */
  warning: string | null;
  /** When this week's meals use what it makes. */
  needed: { grams: number; haveGrams: number; scale: number } | null;
}

export interface BatchView {
  id: number;
  /** The recipe as it was when planned, scaled to this batch. */
  recipe: PrepRecipe;
  scale: number;
  status: "planned" | "made";
  /** The Monday of the week whose shopping list it is on. */
  week: string;
  storage: Storage | null;
  madeOn: string | null;
  /** What the pantry lacks for it. Only while planned. */
  missing: { name: string; qty: number | null; unit: Unit | null }[];
  breaks: string[];
  warning: string | null;
}

/** What the editor saves. The yield is worked out when left out. */
export type TemplateDraft = Omit<PrepRecipe, "guess" | "yieldGrams"> & { yieldGrams: number | null };

/** What "Made it" shows before anything is taken out of the pantry. */
export interface MadePreview extends CookPreview {
  yieldGrams: number;
  fridgeDays: number;
  freezerDays: number | null;
  warning: string | null;
}

export interface PrepState {
  week: string;
  /** Whether that week has meals planned. */
  weekPlanned: boolean;
  templates: TemplateView[];
  /** Planned first, then made, newest first. */
  batches: BatchView[];
  units: "us" | "metric";
}

export const PREP_LIMITS = {
  templates: 100,
  plannedBatches: 40,
  inputs: 30,
  name: 60,
  note: 200,
  minScale: 0.25,
  maxScale: 20,
  maxYield: 100_000,
  maxMinutes: 2880,
  maxFridgeDays: 14,
  maxFreezerDays: 365,
} as const;
