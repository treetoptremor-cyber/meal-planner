import { boolean, index, integer, jsonb, pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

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
