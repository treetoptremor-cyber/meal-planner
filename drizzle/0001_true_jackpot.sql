CREATE TABLE "people" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"hard_rules" jsonb NOT NULL,
	"preferences" jsonb NOT NULL,
	"macro_targets" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY NOT NULL,
	"units" text DEFAULT 'us' NOT NULL,
	"week_start" text DEFAULT 'monday' NOT NULL,
	"max_cook_minutes_weekday" integer DEFAULT 30 NOT NULL,
	"max_cook_minutes_weekend" integer DEFAULT 60 NOT NULL,
	"equipment" jsonb NOT NULL,
	"leftovers_default" boolean DEFAULT true NOT NULL,
	"onboarded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "people_one_primary_idx" ON "people" USING btree ("is_primary") WHERE "people"."is_primary";