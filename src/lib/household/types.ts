// Shared by server and browser code, so this file must not import anything server-only.

export const MACRO_KEYS = ["kcal", "protein", "carbs", "fat", "fiber"] as const;
export type MacroKey = (typeof MACRO_KEYS)[number];
export type MacroTargets = Partial<Record<MacroKey, number>>;
export const MACRO_LABELS: Record<MacroKey, string> = {
  kcal: "Calories (kcal)",
  protein: "Protein (g)",
  carbs: "Carbs (g)",
  fat: "Fat (g)",
  fiber: "Fiber (g)",
};
export const MACRO_LIMITS: Record<MacroKey, number> = { kcal: 10000, protein: 1000, carbs: 2000, fat: 1000, fiber: 300 };

export type RuleKind = "allergy" | "diet" | "avoid";
export const RULE_KIND_LABELS: Record<RuleKind, string> = {
  allergy: "Allergy",
  diet: "Strict diet",
  avoid: "Never eat",
};

export interface HardRule {
  /** Normalized label. Also the key its AI suggestions are cached under, shared across people. */
  key: string;
  label: string;
  kind: RuleKind;
  /** Every ingredient term this rule forbids, after the user's edits. */
  terms: string[];
  /** The terms in `terms` that came from the AI, so they can be reviewed. */
  aiTerms: string[];
  /** Which AI has suggested terms for this rule, if any. */
  suggested: "live" | "mock" | null;
  /** The version of the built-in list this rule has been given. Absent means the first. */
  listVersion?: number;
}

export interface QuickPick {
  key: string;
  label: string;
  kind: RuleKind;
}

/** Rules with built-in term lists: the 9 major US allergens and common diets. */
export const ALLERGEN_PICKS: QuickPick[] = [
  { key: "milk", label: "Milk (dairy)", kind: "allergy" },
  { key: "egg", label: "Egg", kind: "allergy" },
  { key: "fish", label: "Fish", kind: "allergy" },
  { key: "shellfish", label: "Shellfish", kind: "allergy" },
  { key: "tree nut", label: "Tree nuts", kind: "allergy" },
  { key: "peanut", label: "Peanuts", kind: "allergy" },
  { key: "wheat", label: "Wheat", kind: "allergy" },
  { key: "soy", label: "Soy", kind: "allergy" },
  { key: "sesame", label: "Sesame", kind: "allergy" },
];

export const DIET_PICKS: QuickPick[] = [
  { key: "vegetarian", label: "Vegetarian", kind: "diet" },
  { key: "vegan", label: "Vegan", kind: "diet" },
  { key: "pescatarian", label: "Pescatarian", kind: "diet" },
  { key: "gluten-free", label: "Gluten-free", kind: "diet" },
  { key: "pork-free", label: "Pork-free", kind: "diet" },
  { key: "beef-free", label: "Beef-free", kind: "diet" },
  { key: "red-meat-free", label: "No red meat", kind: "diet" },
  { key: "alcohol-free", label: "Alcohol-free", kind: "diet" },
];

export const isBuiltInRule = (key: string) => [...ALLERGEN_PICKS, ...DIET_PICKS].some((pick) => pick.key === key);

/** For a typed-in allergy or never-eat food, the food itself can't be removed from its own list. */
export const lockedTerm = (rule: Pick<HardRule, "key" | "kind">): string | null =>
  !isBuiltInRule(rule.key) && rule.kind !== "diet" ? rule.key : null;

export interface Preferences {
  /** A soft preference such as "mostly vegetarian". Strict diets are hard rules instead. */
  diet: string;
  dislikes: string[];
  cuisines: string[];
}

export const EMPTY_PREFERENCES: Preferences = { diet: "", dislikes: [], cuisines: [] };

export interface Person {
  id: number;
  name: string;
  isPrimary: boolean;
  hardRules: HardRule[];
  preferences: Preferences;
  macroTargets: MacroTargets | null;
}

export type Units = "us" | "metric";
export type WeekStart = "monday" | "sunday";

export interface Settings {
  units: Units;
  weekStart: WeekStart;
  maxCookMinutesWeekday: number;
  maxCookMinutesWeekend: number;
  equipment: string[];
  leftoversDefault: boolean;
  /** Library cards to rotate through at breakfast. Kept from week to week. */
  myBreakfasts: number[];
  /** Weekdays on which lunch is taken along, counted from 0 for Monday. */
  packedLunchDays: number[];
}

export const DEFAULT_EQUIPMENT = ["Stovetop", "Oven", "Microwave"];

export const EQUIPMENT_OPTIONS = [
  "Stovetop",
  "Oven",
  "Microwave",
  "Air fryer",
  "Slow cooker",
  "Pressure cooker",
  "Rice cooker",
  "Blender",
  "Food processor",
  "Grill",
];

export const CUISINE_OPTIONS = [
  "American",
  "Chinese",
  "French",
  "Greek",
  "Indian",
  "Italian",
  "Japanese",
  "Korean",
  "Mediterranean",
  "Mexican",
  "Middle Eastern",
  "Thai",
  "Vietnamese",
];

export const LIMITS = {
  people: 12,
  rulesPerPerson: 30,
  // Well above the longest built-in list (vegan), to leave room for the user's own foods.
  termsPerRule: 2000,
  nameLength: 40,
  labelLength: 60,
  minCookMinutes: 5,
  maxCookMinutes: 480,
} as const;

export interface Household {
  people: Person[];
  settings: Settings;
  onboarded: boolean;
  /** Rules still waiting for AI suggestions. Their built-in terms already apply. */
  pendingSuggestions: number;
}
