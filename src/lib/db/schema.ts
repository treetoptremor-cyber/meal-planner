import { sql } from "drizzle-orm";
import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { currentUserId, currentUserIdOrNull } from "../auth/current-user";
import type { HardRule, MacroTargets, Preferences, Units, WeekStart } from "@/lib/household/types";
import type { QuickPart } from "@/lib/intake/types";
import type { CardCheck, Course, ImportCounts, ImportRead, MealType, RecipeData, SkippedLine, SourceType, StoredIngredient } from "@/lib/library/types";
import type { FoodNutrient, FoodPortion } from "@/lib/adapters/nutrition/types";
import type { MacroResult, Per100g } from "@/lib/nutrition/types";
import type { Category, ItemKind, ItemSource, StockLevel, Unit } from "@/lib/pantry/types";
import type { MealPortion } from "@/lib/plan/portion";
import type { AllowedBreak, Deductions, Dish, ExtraStatus, LunchPick, MealKind, MealSource, MealStatus, PantryChange, Rating, Slot } from "@/lib/plan/types";
import type { MadeFrom, Method, PrepKind, PrepRecipe, Storage } from "@/lib/prep/types";

// Later phases add their tables here, then run `npm run db:generate`. A table holding anything
// of a user's gets `userId: owner()`, and every query on it is filtered with `mine`.

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email"),
  isAdmin: boolean("is_admin").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A Google or Apple login that opens an account. One account can have both. */
export const identities = pgTable(
  "identities",
  {
    provider: text("provider").$type<"google" | "apple">().notNull(),
    /** The provider's own id for the person. Emails can change hands; this doesn't. */
    subject: text("subject").notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.provider, table.subject] })],
);

/** The account a private row belongs to. */
const owner = () =>
  integer("user_id")
    .notNull()
    .$defaultFn(currentUserId)
    .references(() => users.id, { onDelete: "cascade" });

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
  /** Who the call was made for. */
  userId: integer("user_id")
    .$defaultFn(() => currentUserIdOrNull() as number)
    .references(() => users.id, { onDelete: "set null" }),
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
    userId: owner(),
    name: text("name").notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    hardRules: jsonb("hard_rules").$type<HardRule[]>().notNull(),
    preferences: jsonb("preferences").$type<Preferences>().notNull(),
    macroTargets: jsonb("macro_targets").$type<MacroTargets>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // At most one primary person per account; the household code keeps it at exactly one.
  (table) => [uniqueIndex("people_one_primary_idx").on(table.userId).where(sql`${table.isPrimary}`)],
);

/** One row per account. `id` is the account's id. */
export const settings = pgTable("settings", {
  id: integer("id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  units: text("units").$type<Units>().notNull().default("us"),
  weekStart: text("week_start").$type<WeekStart>().notNull().default("monday"),
  maxCookMinutesWeekday: integer("max_cook_minutes_weekday").notNull().default(30),
  maxCookMinutesWeekend: integer("max_cook_minutes_weekend").notNull().default(60),
  equipment: jsonb("equipment").$type<string[]>().notNull(),
  leftoversDefault: boolean("leftovers_default").notNull().default(true),
  /** Library card ids to rotate at breakfast. */
  myBreakfasts: jsonb("my_breakfasts").$type<number[]>().notNull().default([]),
  /** Weekdays (0 is Monday) on which a lunch is taken along. */
  packedLunchDays: jsonb("packed_lunch_days").$type<number[]>().notNull().default([]),
  /** What the save button in the user's browser carries, so other sites can't add cards. */
  saveKey: text("save_key"),
  onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
  /** When the user was asked which kitchen basics they already have. Asked once, answered or skipped. */
  basicsAskedAt: timestamp("basics_asked_at", { withTimezone: true }),
});

export const pantryItems = pgTable(
  "pantry_items",
  {
    id: serial("id").primaryKey(),
    userId: owner(),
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
  /** Every nutrient FDC lists for the food, per 100 g. Null until its details have been fetched. */
  allNutrients: jsonb("all_nutrients").$type<FoodNutrient[]>(),
  /** Household measures and their weights. Null until its details have been fetched. */
  portions: jsonb("portions").$type<FoodPortion[]>(),
  userConfirmed: boolean("user_confirmed").notNull().default(false),
  /** Example (mock) matches are never used once a real FDC key is set. */
  source: text("source").$type<"live" | "mock">().notNull(),
  matchedAt: timestamp("matched_at", { withTimezone: true }).notNull(),
});

/**
 * Recipe ideas saved from links. The source's cooking instructions are never stored: `method` is
 * the AI's own brief gist, worked out from the title and ingredients.
 */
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
  /** Saved with the save button, from the user's own browser. */
  saved: boolean("saved").notNull().default(false),
  /** False while the card is blank, or until the AI has read its ingredient lines. */
  aiRead: boolean("ai_read").notNull().default(true),
  /** The link in one spelling, so a file, the save button and pasted links agree on the recipe. */
  normalizedLink: text("normalized_link").unique(),
  /** Keywords and category values as the recipe gave them. Meal types and the course come from these first. */
  /** How it is made, in at most two short sentences of the AI's own words. Empty until read. */
  method: text("method").notNull().default(""),
  keywords: jsonb("keywords").$type<string[]>().notNull().default([]),
  category: jsonb("category").$type<string[]>().notNull().default([]),
  /** A main can be planned as a meal. Anything else is an extra. */
  course: text("course").$type<Course>().notNull().default("main"),
  /** Why the card is on the Check these list, if it is. */
  check: jsonb("check").$type<CardCheck>(),
  /** The user has changed the card, so an import leaves it alone. */
  edited: boolean("edited").notNull().default(false),
  /** A hash of the imported line the card was last filled from. */
  importHash: text("import_hash"),
  /** How many servings the whole recipe makes, once known. */
  servings: integer("servings"),
  /** What the page or file said besides the ingredient lines, for reading the card later. */
  recipeData: jsonb("recipe_data").$type<RecipeData>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One recipe file import, and the AI read that follows it. */
export const imports = pgTable("imports", {
  id: serial("id").primaryKey(),
  userId: owner(),
  fileName: text("file_name").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  /** When the last line was in. */
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  counts: jsonb("counts").$type<ImportCounts>().notNull(),
  skipped: jsonb("skipped").$type<SkippedLine[]>().notNull(),
  /** Recipes the user deleted earlier may come back. */
  bringBack: boolean("bring_back").notNull().default(false),
  /** The cards to read, grouped into the requests of the AI read. */
  read: jsonb("read").$type<ImportRead>(),
  /** The provider's batch job, when batch mode is used. */
  batchId: text("batch_id"),
  batchStatus: text("batch_status"),
});

/** Links of cards the user deleted, so importing a file again doesn't bring them back. */
export const deletedLinks = pgTable("deleted_links", {
  normalizedLink: text("normalized_link").primaryKey(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One planned week. */
export const plans = pgTable("plans", {
  id: serial("id").primaryKey(),
  userId: owner(),
  /** The Monday. */
  weekStart: date("week_start", { mode: "string" }).notNull(),
  /** Batches the user chose not to plan this week around. */
  leftOutPreps: jsonb("left_out_preps").$type<number[]>().notNull().default([]),
  /** Something to know about how the week was planned, such as the AI not answering. */
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("plans_user_week_idx").on(table.userId, table.weekStart)]);

export const planMeals = pgTable(
  "plan_meals",
  {
    id: serial("id").primaryKey(),
    userId: owner(),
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
    portion: jsonb("portion").$type<MealPortion>(),
    /** How it went, once cooked. Null until the user says. */
    rating: text("rating").$type<Rating>(),
    macrosPerServing: jsonb("macros_per_serving").$type<MacroResult>(),
    /** Spare ideas for swaps. Never sent to the browser. */
    alternates: jsonb("alternates").$type<Dish[]>().notNull(),
    /** What this slot has already shown, so a swap moves on. */
    seen: jsonb("seen").$type<string[]>().notNull(),
    /** How many times the AI has been asked about this slot after planning. */
    asks: integer("asks").notNull().default(0),
    /** Once cooked: what was inside the prepped food it used. Rules are checked against it. */
    prepContents: jsonb("prep_contents").$type<string[]>().notNull().default([]),
    /** A dinner's ranked alternate library cards, for swaps. */
    altCards: jsonb("alt_cards").$type<number[]>().notNull().default([]),
    /** A lunch's ranked picks for when it is a meal of its own. */
    lunchPicks: jsonb("lunch_picks").$type<LunchPick[]>().notNull().default([]),
    /** Rules this meal breaks that the user accepted when typing it in. Any other rule still hides it. */
    allowed: jsonb("allowed").$type<AllowedBreak[]>().notNull().default([]),
  },
  (table) => [uniqueIndex("plan_meals_slot_idx").on(table.planId, table.date, table.slot)],
);

/** A meal the user swapped away from. With ratings and cooked meals, this is what taste is learned from. */
export const mealSwaps = pgTable(
  "meal_swaps",
  {
    id: serial("id").primaryKey(),
    planMealId: integer("plan_meal_id")
      .notNull()
      .references(() => planMeals.id, { onDelete: "cascade" }),
    /** The library card, if it was one. Not a foreign key: `dish` outlives the card. */
    cardId: integer("card_id"),
    /** The meal as it was shown. */
    dish: jsonb("dish").$type<Dish>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("meal_swaps_meal_idx").on(table.planMealId)],
);

export const shoppingItems = pgTable(
  "shopping_items",
  {
    id: serial("id").primaryKey(),
    userId: owner(),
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
    userId: owner(),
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

/** A side, sauce, dessert or other extra added to a meal, a day or the whole week. */
export const planExtras = pgTable("plan_extras", {
  id: serial("id").primaryKey(),
  userId: owner(),
  planId: integer("plan_id")
    .notNull()
    .references(() => plans.id, { onDelete: "cascade" }),
  /** The library card. Not a foreign key: `dish` outlives the card. */
  cardId: integer("card_id").notNull(),
  /** The extra as it was when added. */
  dish: jsonb("dish").$type<Dish>().notNull(),
  /** Null: the whole week. */
  date: date("date", { mode: "string" }),
  /** Null: the whole day, or the whole week. */
  slot: text("slot").$type<Slot>(),
  /** Person ids; null means whoever it is for by where it sits. */
  attendees: jsonb("attendees").$type<number[]>(),
  /** Null on a meal: the meal's own servings. */
  servings: doublePrecision("servings"),
  status: text("status").$type<ExtraStatus>().notNull().default("planned"),
  /** What making it took from the pantry, so that it can be undone. */
  deductions: jsonb("deductions").$type<Deductions>(),
  undoneAt: timestamp("undone_at", { withTimezone: true }),
  /** Why it was taken off, when a later change made it break someone's rules. */
  removed: text("removed"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** What each person ate: planned meals, and anything typed into the quick log. */
export const intakeLogs = pgTable(
  "intake_logs",
  {
    id: serial("id").primaryKey(),
    userId: owner(),
    personId: integer("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    planMealId: integer("plan_meal_id").references(() => planMeals.id, { onDelete: "set null" }),
    /** A day or week extra that was marked eaten. */
    planExtraId: integer("plan_extra_id").references(() => planExtras.id, { onDelete: "set null" }),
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
    uniqueIndex("intake_logs_extra_person_idx").on(table.planExtraId, table.personId),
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
  userId: owner(),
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
  /** Grams one person gets of it in a lunch bowl. Null: the rough figure for its kind. */
  bowlGrams: doublePrecision("bowl_grams"),
  /** A built-in starter nobody has changed. */
  starter: boolean("starter").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One row for each wave of starter templates already added, so deleted ones stay deleted. */
export const prepSeed = pgTable(
  "prep_seed",
  {
    userId: owner(),
    id: integer("id").notNull(),
    seededAt: timestamp("seeded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.id] })],
);

/** A batch that is planned or has been made. */
export const prepBatches = pgTable("prep_batches", {
  id: serial("id").primaryKey(),
  userId: owner(),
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

/**
 * The link that opens an account's shopping list to anyone who has it, signed in or not. One per
 * account; stopping sharing deletes it, and sharing again makes a new one.
 */
export const shoppingShares = pgTable("shopping_shares", {
  userId: owner().primaryKey(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
