import { sql } from "drizzle-orm";
import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { HardRule, MacroTargets, Preferences, Units, WeekStart } from "@/lib/household/types";
import type { QuickPart } from "@/lib/intake/types";
import type { MealType, SourceType, StoredIngredient } from "@/lib/library/types";
import type { MacroResult, Per100g } from "@/lib/nutrition/types";
import type { Category, ItemKind, ItemSource, StockLevel, Unit } from "@/lib/pantry/types";
import type { Deductions, Dish, MealKind, MealSource, MealStatus, PantryChange, Slot } from "@/lib/plan/types";
import type { MadeFrom, Method, PrepKind, PrepRecipe, Storage } from "@/lib/prep/types";

// Later phases add their tables here, then run `npm run db:generate`.

export const apiCache = pgTable(
  "api_cache",
  {
    key: text("key").primaryKey(),
    service: text("service").notNull(),
    purpose: text("purpose").notNull(),
    // Stored as { v: value } so that a cached `null` is still a valid row.
    response: jsonb("response").$type<{ v: unknown }>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    hitCount: integer("hit_count").notNull().default(0),
  },
  (table) => [index("api_cache_service_idx").on(table.service, table.purpose)],
);

export const aiCalls = pgTable("ai_calls", {
  id: serial("id").primaryKey(),
  purpose: text("purpose").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  latencyMs: integer("latency_ms").notNull().default(0),
  success: boolean("success").notNull(),
  cached: boolean("cached").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const people = pgTable(
  "people",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    hardRules: jsonb("hard_rules").$type<HardRule[]>().notNull(),
    preferences: jsonb("preferences").$type<Preferences>().notNull(),
    macroTargets: jsonb("macro_targets").$type<MacroTargets>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // At most one primary person; the household code keeps it at exactly one.
  (table) => [uniqueIndex("people_one_primary_idx").on(table.isPrimary).where(sql`${table.isPrimary}`)],
);

/** One row, id 1. */
export const settings = pgTable("settings", {
  id: integer("id").primaryKey(),
  units: text("units").$type<Units>().notNull().default("us"),
  weekStart: text("week_start").$type<WeekStart>().notNull().default("monday"),
  maxCookMinutesWeekday: integer("max_cook_minutes_weekday").notNull().default(30),
  maxCookMinutesWeekend: integer("max_cook_minutes_weekend").notNull().default(60),
  equipment: jsonb("equipment").$type<string[]>().notNull(),
  leftoversDefault: boolean("leftovers_default").notNull().default(true),
  /** Library card ids to rotate at breakfast. */
  myBreakfasts: jsonb("my_breakfasts").$type<number[]>().notNull().default([]),
  onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
});

export const pantryItems = pgTable(
  "pantry_items",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    category: text("category").$type<Category>().notNull(),
    kind: text("kind").$type<ItemKind>().notNull(),
    // Staples have no amount. `grams` is an estimate, and null means unknown.
    qty: doublePrecision("qty"),
    unit: text("unit").$type<Unit>(),
    grams: doublePrecision("grams"),
    status: text("status").$type<StockLevel>().notNull().default("in"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
    useBy: date("use_by", { mode: "string" }),
    source: text("source").$type<ItemSource>().notNull(),
    /** Only for food made by batch prep. */
    madeFrom: jsonb("made_from").$type<MadeFrom>(),
  },
  (table) => [index("pantry_items_name_idx").on(table.normalizedName)],
);

/** Which USDA food each ingredient name counts as. */
export const ingredientFoods = pgTable("ingredient_foods", {
  id: serial("id").primaryKey(),
  normalizedName: text("normalized_name").notNull().unique(),
  name: text("name").notNull(),
  /** The search that found (or failed to find) the food. */
  query: text("query").notNull(),
  // These four are null together when there is no match.
  fdcId: integer("fdc_id"),
  description: text("description"),
  dataType: text("data_type"),
  nutrients: jsonb("nutrients").$type<Per100g>(),
  userConfirmed: boolean("user_confirmed").notNull().default(false),
  /** Example (mock) matches are never used once a real FDC key is set. */
  source: text("source").$type<"live" | "mock">().notNull(),
  matchedAt: timestamp("matched_at", { withTimezone: true }).notNull(),
});

/** Recipe ideas saved from links. Cooking instructions are never stored. */
export const libraryCards = pgTable("library_cards", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  // One card per link. Cards without a link (manual or seed) may repeat null.
  sourceUrl: text("source_url").unique(),
  sourceType: text("source_type").$type<SourceType>().notNull(),
  creator: text("creator"),
  /** Amounts are for one serving. */
  ingredients: jsonb("ingredients").$type<StoredIngredient[]>().notNull(),
  tags: jsonb("tags").$type<string[]>().notNull(),
  cuisine: text("cuisine"),
  /** Total time, including preparation. */
  cookMinutes: integer("cook_minutes"),
  mealTypes: jsonb("meal_types").$type<MealType[]>().notNull(),
  note: text("note").notNull().default(""),
  macrosPerServing: jsonb("macros_per_serving").$type<MacroResult>(),
  /** The page's own ingredient lines, so hard rules can also be checked against the original wording. */
  sourceLines: jsonb("source_lines").$type<string[]>().notNull(),
  /** True when the ingredient list may be missing things, e.g. read from a video title only. */
  partial: boolean("partial").notNull().default(false),
  /** Why the link couldn't be read, until the user fills the card in. */
  readProblem: text("read_problem"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One planned week. */
export const plans = pgTable("plans", {
  id: serial("id").primaryKey(),
  /** The Monday. */
  weekStart: date("week_start", { mode: "string" }).notNull().unique(),
  /** Batches the user chose not to plan this week around. */
  leftOutPreps: jsonb("left_out_preps").$type<number[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const planMeals = pgTable(
  "plan_meals",
  {
    id: serial("id").primaryKey(),
    planId: integer("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    slot: text("slot").$type<Slot>().notNull(),
    kind: text("kind").$type<MealKind>().notNull(),
    /** The dinner a leftover lunch comes from. For Monday it is in the week before. */
    leftoverOf: integer("leftover_of"),
    /** A Monday lunch with its own idea only because the week before had no plan. */
    fallback: boolean("fallback").notNull().default(false),
    /** The library card, if the meal is one. Not a foreign key: `idea` outlives the card. */
    cardId: integer("card_id"),
    /** The meal as planned: the AI's idea, or a copy of the card in case it is deleted. */
    idea: jsonb("idea").$type<Dish>(),
    source: text("source").$type<MealSource>(),
    /** Person ids; null means everyone in the household. */
    attendees: jsonb("attendees").$type<number[]>(),
    guests: integer("guests").notNull().default(0),
    servings: integer("servings").notNull().default(0),
    locked: boolean("locked").notNull().default(false),
    status: text("status").$type<MealStatus>().notNull().default("planned"),
    macrosPerServing: jsonb("macros_per_serving").$type<MacroResult>(),
    /** Spare ideas for swaps. Never sent to the browser. */
    alternates: jsonb("alternates").$type<Dish[]>().notNull(),
    /** What this slot has already shown, so a swap moves on. */
    seen: jsonb("seen").$type<string[]>().notNull(),
    /** How many times the AI has been asked about this slot after planning. */
    asks: integer("asks").notNull().default(0),
    /** Once cooked: what was inside the prepped food it used. Rules are checked against it. */
    prepContents: jsonb("prep_contents").$type<string[]>().notNull().default([]),
  },
  (table) => [uniqueIndex("plan_meals_slot_idx").on(table.planId, table.date, table.slot)],
);

export const shoppingItems = pgTable(
  "shopping_items",
  {
    id: serial("id").primaryKey(),
    planId: integer("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    /** The food, so a line keeps its identity when the list is worked out again. */
    key: text("key").notNull(),
    name: text("name").notNull(),
    qty: doublePrecision("qty"),
    unit: text("unit").$type<Unit>(),
    section: text("section").$type<Category>().notNull(),
    /** What the amount weighs, if known. */
    grams: doublePrecision("grams"),
    checked: boolean("checked").notNull().default(false),
    /** What ticking it off did to the pantry, so that unticking can take it back. */
    pantryChange: jsonb("pantry_change").$type<PantryChange>(),
  },
  // One line still to buy per food. Ticked lines stay beside it.
  (table) => [uniqueIndex("shopping_items_food_idx").on(table.planId, table.key).where(sql`not ${table.checked}`)],
);

/** One time a meal was marked cooked, and what that took from the pantry. */
export const cookEvents = pgTable(
  "cook_events",
  {
    id: serial("id").primaryKey(),
    planMealId: integer("plan_meal_id")
      .notNull()
      .references(() => planMeals.id, { onDelete: "cascade" }),
    deductions: jsonb("deductions").$type<Deductions>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  // A meal can't be cooked twice over, even by two requests at once.
  (table) => [uniqueIndex("cook_events_active_idx").on(table.planMealId).where(sql`${table.undoneAt} is null`)],
);

/** What each person ate: planned meals, and anything typed into the quick log. */
export const intakeLogs = pgTable(
  "intake_logs",
  {
    id: serial("id").primaryKey(),
    personId: integer("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    planMealId: integer("plan_meal_id").references(() => planMeals.id, { onDelete: "set null" }),
    /** The meal's name, or what the user typed. */
    text: text("text").notNull(),
    servings: doublePrecision("servings").notNull(),
    /** For one serving, as last worked out. */
    macros: jsonb("macros").$type<MacroResult>().notNull(),
    /** Some of `macros` is the AI's estimate rather than USDA values. */
    isEstimate: boolean("is_estimate").notNull().default(false),
    /** A planned meal as it was when eaten. */
    dish: jsonb("dish").$type<Dish>(),
    /** What a quick log was broken into. */
    parts: jsonb("parts").$type<QuickPart[]>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // A planned meal is logged once per person.
  (table) => [
    index("intake_logs_person_day_idx").on(table.personId, table.date),
    uniqueIndex("intake_logs_meal_person_idx").on(table.planMealId, table.personId),
  ],
);

/** How often something has happened in one fixed window of time. See `lib/rate-limit.ts`. */
export const rateLimits = pgTable(
  "rate_limits",
  {
    bucket: text("bucket").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull(),
  },
  (table) => [primaryKey({ columns: [table.bucket, table.windowStart] })],
);

/** Batch prep templates, for one batch each. Cooking steps are never stored. */
export const prepRecipes = pgTable("prep_recipes", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").$type<PrepKind>().notNull(),
  method: text("method").$type<Method>().notNull().default("none"),
  mainInput: text("main_input").notNull().default(""),
  inputs: jsonb("inputs").$type<PrepRecipe["inputs"]>().notNull(),
  yieldGrams: doublePrecision("yield_grams").notNull(),
  minutes: integer("minutes").notNull(),
  /** Days before it can be eaten. Zero for anything but a ferment. */
  readyDays: integer("ready_days").notNull().default(0),
  fridgeDays: integer("fridge_days").notNull(),
  /** Null: not to be frozen. */
  freezerDays: integer("freezer_days"),
  note: text("note").notNull().default(""),
  /** The figures are a kind's defaults rather than known for this ingredient. */
  guess: boolean("guess").notNull().default(false),
  /** Made to be eaten at breakfast: the planner can place its portions on mornings. */
  breakfast: boolean("breakfast").notNull().default(false),
  /** How many servings one batch makes, for a breakfast. */
  portions: doublePrecision("portions"),
  /** A built-in starter nobody has changed. */
  starter: boolean("starter").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One row for each wave of starter templates already added, so deleted ones stay deleted. */
export const prepSeed = pgTable("prep_seed", {
  id: integer("id").primaryKey(),
  seededAt: timestamp("seeded_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A batch that is planned or has been made. */
export const prepBatches = pgTable("prep_batches", {
  id: serial("id").primaryKey(),
  /** The template it came from. Not a foreign key: `recipe` outlives the template. */
  recipeId: integer("recipe_id"),
  /** The template as it was when planned, for one batch. */
  recipe: jsonb("recipe").$type<PrepRecipe>().notNull(),
  scale: doublePrecision("scale").notNull(),
  status: text("status").$type<"planned" | "made">().notNull().default("planned"),
  /** The Monday of the week whose shopping list it is on. */
  weekStart: date("week_start", { mode: "string" }).notNull(),
  /** The day it is planned for. */
  prepDate: date("prep_date", { mode: "string" }),
  storage: text("storage").$type<Storage>(),
  madeAt: date("made_at", { mode: "string" }),
  pantryItemId: integer("pantry_item_id"),
  madeFrom: jsonb("made_from").$type<MadeFrom>(),
  /** What making it took from the pantry, and what it added, so that it can be undone. */
  deductions: jsonb("deductions").$type<Deductions & { added: { qty: number; unit: Unit; grams: number } }>(),
  /** Every name the pantry entry has been given. */
  names: jsonb("names").$type<string[]>().notNull().default([]),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
