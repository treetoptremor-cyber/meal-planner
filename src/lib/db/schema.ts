import { sql } from "drizzle-orm";
import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { HardRule, MacroTargets, Preferences, Units, WeekStart } from "@/lib/household/types";
import type { MealType, SourceType, StoredIngredient } from "@/lib/library/types";
import type { MacroResult, Per100g } from "@/lib/nutrition/types";
import type { Category, ItemKind, ItemSource, StockLevel, Unit } from "@/lib/pantry/types";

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
