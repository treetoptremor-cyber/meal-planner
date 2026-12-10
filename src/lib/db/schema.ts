import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import type { HardRule, MacroTargets, Preferences, Units, WeekStart } from "@/lib/household/types";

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
