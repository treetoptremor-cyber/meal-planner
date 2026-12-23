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
  protein: "Cooked proteins",
  roasted_veg: "Roasted vegetables",
  pickle: "Quick pickles",
  ferment: "Ferments",
  other: "Other",
} as const;
export type PrepKind = keyof typeof PREP_KIND_LABELS;
export const PREP_KINDS = Object.keys(PREP_KIND_LABELS) as [PrepKind, ...PrepKind[]];

export const METHOD_LABELS = {
  stovetop: "Stovetop",
  oven: "Oven",
  pressure_cooker: "Pressure cooker",
  rice_cooker: "Rice cooker",
  none: "No cooking",
} as const;
export type Method = keyof typeof METHOD_LABELS;
export const METHODS = Object.keys(METHOD_LABELS) as [Method, ...Method[]];

/** These are built around one ingredient, whose weight the water and yield follow. */
export const hasMainInput = (kind: PrepKind) =>
  kind === "grain" || kind === "legume" || kind === "stock" || kind === "protein" || kind === "pickle" || kind === "ferment";

/** Weighed differently once cooked, so converted to and from the raw or dry food. */
export const changesWeight = (kind: PrepKind) => kind === "grain" || kind === "legume" || kind === "protein";

/** Kept only in the fridge: nothing here is canned. */
export const fridgeOnly = (kind: PrepKind) => kind === "pickle" || kind === "ferment";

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
  method: Method;
  /** The grain, legume or other ingredient it is built around. Empty if none. */
  mainInput: string;
  inputs: PrepInput[];
  yieldGrams: number;
  minutes: number;
  /** Days before it can be eaten. Zero for anything but a ferment. */
  readyDays: number;
  /** Counted from when it is ready. */
  fridgeDays: number;
  /** Null: not worth freezing. */
  freezerDays: number | null;
  note: string;
  /** The times and yield are a kind's defaults, for an ingredient the built-in table lacks. */
  guess: boolean;
  /** Made to be eaten at breakfast. Absent on recipes saved before breakfasts. */
  breakfast?: boolean;
  /** For a breakfast: the servings one batch makes. Scaling a batch scales it. */
  portions?: number | null;
  /** A rough weight of it in one person's lunch bowl. Absent or null: the usual figure for its kind. */
  bowlGrams?: number | null;
}

/** Kinds a prep bowl is put together from. */
export const inBowls = (kind: PrepKind) => kind !== "stock" && kind !== "other";

/** What a pantry entry made by batch prep was made from. Hard rules follow it (plan §4). */
export interface MadeFrom {
  /** A retry after losing the response can recover the committed batch. */
  requestId?: string;
  batchId: number;
  recipeName: string;
  kind: PrepKind;
  mainInput: string;
  /** For stock: the stock it stands for, such as "chicken stock". */
  stockKind: string | null;
  /**
   * For grains, legumes and proteins: grams cooked from one gram dry or raw, going by the
   * weight it came to and what was used.
   */
  ratio: number | null;
  /** Everything that went in, including what was inside prepped food used for it. */
  contents: string[];
  /** As listed, with a grain, legume or protein's main ingredient at the weight used. */
  inputs: PrepInput[];
  yieldGrams: number;
  /** The day it was made. Absent on entries made before this was kept. */
  madeOn?: string;
  /** For ferments: the first day it can be eaten. */
  readyOn?: string | null;
  /** A breakfast batch: how many servings it made. */
  portions?: number | null;
  breakfast?: boolean;
}

export interface TemplateView extends PrepRecipe {
  id: number;
  /** A built-in starter the user hasn't changed. */
  starter: boolean;
  /** The cooking methods that make sense for it. */
  methods: Method[];
  /** Who it isn't safe for, and why. */
  breaks: string[];
  /** A food-safety warning, such as for dry kidney beans or too little salt. */
  warning: string | null;
  /** A short note on cooking or keeping it safely. */
  safety: string | null;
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
  /** The day it is planned for. */
  prepDate: string;
  storage: Storage | null;
  madeOn: string | null;
  /** For a ferment that has been started: the first day it can be eaten. */
  readyOn: string | null;
  /** What the pantry lacks for it. Only while planned. */
  missing: { name: string; qty: number | null; unit: Unit | null }[];
  breaks: string[];
  warning: string | null;
  safety: string | null;
}

/** What the editor saves. The yield is worked out when left out. */
export type TemplateDraft = Omit<PrepRecipe, "guess" | "yieldGrams" | "method" | "readyDays" | "breakfast" | "portions"> & {
  breakfast?: boolean;
  portions?: number | null;
  yieldGrams: number | null;
  method?: Method;
  readyDays?: number;
};

/** Where a grain, legume or protein batch's main ingredient can come from. */
export interface MainTake {
  name: string;
  /** What the recipe takes of it, and what the recipe makes. */
  grams: number | null;
  yieldGrams: number;
  /** The pantry has less of it than the batch takes, or none. */
  short: boolean;
  /**
   * The pantry entries that count as it when taken: its own, and ones that can be used in its
   * place (`own` is false). Each has an "Already cooked" switch. `ready` is where the switch
   * starts, the code's guess from the name and unit (canned, cooked, jarred, frozen cooked, a
   * prepared dish are ready to eat); the user's choice is what counts. `weightEach` is what one
   * of the entry's unit weighs as it is; cooked weight stands for that over `ratio`, the
   * batch's cooked-to-dry ratio, so `gramsEach` is the dry or raw weight under the guess. Each
   * is null when not known.
   */
  items: {
    itemId: number;
    name: string;
    own: boolean;
    ready: boolean;
    weightEach: number | null;
    ratio: number | null;
    gramsEach: number | null;
  }[];
}

/**
 * Another input of a batch that the pantry holds some of: what the recipe takes, and how much
 * of the batch's weight it accounts for. What is taken of it is what counts as used.
 */
export interface PartTake {
  name: string;
  grams: number;
  /** The part of the recipe's yield that comes from this input. */
  yieldGrams: number;
  items: { itemId: number; name: string; gramsEach: number | null }[];
}

/** What "Made it" shows before anything is taken out of the pantry. */
export interface MadePreview extends CookPreview {
  measures: Record<number, import("./measure").TakeMeasure>;
  yieldCup: number | null;
  kind: PrepKind;
  yieldGrams: number;
  main: MainTake | null;
  parts: PartTake[];
  readyDays: number;
  fridgeDays: number;
  freezerDays: number | null;
  warning: string | null;
  safety: string | null;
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

/** A prep that could be chosen when planning a week. */
export interface PrepChoice {
  batchId: number;
  name: string;
  status: "made" | "planned";
  kind: PrepKind;
  grams: number | null;
  /** Planned ones: the day to make it, and whether it is on this week already. */
  makeOn: string | null;
  onThisWeek: boolean;
  /** Whether it starts out chosen: all of this week's, except what is frozen. */
  ticked: boolean;
  frozen: boolean;
  /** Days before it can be eaten once made. */
  readyDays: number;
  /** The first day it can be eaten, if not at once. */
  readyOn: string | null;
  useBy: string | null;
  breaks: string[];
}

export interface PrepChoices {
  week: string;
  made: PrepChoice[];
  planned: PrepChoice[];
  templates: { id: number; name: string; kind: PrepKind; readyDays: number; breaks: string[]; warning: string | null }[];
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
  maxReadyDays: 90,
  maxPortions: 100,
  maxFridgeDays: 14,
  maxFreezerDays: 365,
} as const;

/** Pickles and ferments keep longer than cooked food. */
export const maxFridgeDays = (kind: PrepKind) =>
  kind === "ferment" ? 180 : kind === "pickle" ? 30 : PREP_LIMITS.maxFridgeDays;
