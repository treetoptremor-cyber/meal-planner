CREATE TABLE "deleted_links" (
	"normalized_link" text PRIMARY KEY NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" serial PRIMARY KEY NOT NULL,
	"file_name" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"counts" jsonb NOT NULL,
	"skipped" jsonb NOT NULL,
	"bring_back" boolean DEFAULT false NOT NULL,
	"read" jsonb,
	"batch_id" text,
	"batch_status" text
);
--> statement-breakpoint
CREATE TABLE "plan_extras" (
	"id" serial PRIMARY KEY NOT NULL,
	"plan_id" integer NOT NULL,
	"card_id" integer NOT NULL,
	"dish" jsonb NOT NULL,
	"date" date,
	"slot" text,
	"attendees" jsonb,
	"servings" double precision,
	"status" text DEFAULT 'planned' NOT NULL,
	"deductions" jsonb,
	"undone_at" timestamp with time zone,
	"removed" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "intake_logs" ADD COLUMN "plan_extra_id" integer;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "saved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "ai_read" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "normalized_link" text;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "keywords" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "category" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "course" text DEFAULT 'main' NOT NULL;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "check" jsonb;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "edited" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "import_hash" text;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "servings" integer;--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "recipe_data" jsonb;--> statement-breakpoint
ALTER TABLE "plan_meals" ADD COLUMN "alt_cards" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "plan_meals" ADD COLUMN "lunch_picks" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "prep_recipes" ADD COLUMN "bowl_grams" double precision;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "packed_lunch_days" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "save_key" text;--> statement-breakpoint
ALTER TABLE "plan_extras" ADD CONSTRAINT "plan_extras_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_logs" ADD CONSTRAINT "intake_logs_plan_extra_id_plan_extras_id_fk" FOREIGN KEY ("plan_extra_id") REFERENCES "public"."plan_extras"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "intake_logs_extra_person_idx" ON "intake_logs" USING btree ("plan_extra_id","person_id");--> statement-breakpoint
-- Cards saved before this phase: a link that couldn't be read is a blank card.
UPDATE "library_cards" SET "ai_read" = false WHERE "read_problem" IS NOT NULL AND jsonb_array_length("ingredients") = 0;--> statement-breakpoint
-- A card that was only ever a side, snack or dessert is an extra now.
UPDATE "library_cards" SET "course" = CASE WHEN "meal_types" ? 'dessert' THEN 'dessert' WHEN "meal_types" ? 'snack' THEN 'snack' ELSE 'side' END
WHERE ("meal_types" ? 'side' OR "meal_types" ? 'snack' OR "meal_types" ? 'dessert')
	AND NOT ("meal_types" ? 'breakfast' OR "meal_types" ? 'lunch' OR "meal_types" ? 'dinner');--> statement-breakpoint
-- The same spelling as normalizeLink() in src/lib/library/links.ts. Of two cards for one recipe, the older keeps the key.
WITH "keyed" AS (
	SELECT "id", CASE
		WHEN "source_url" ~ '^https://www\.youtube\.com/watch\?v=' THEN "source_url"
		WHEN "source_url" ~ '^https?://[^/?#]+/?\?[^#]' THEN regexp_replace(regexp_replace("source_url", '#.*$', ''), '^http://', 'https://')
		ELSE regexp_replace(regexp_replace(regexp_replace(regexp_replace("source_url", '#.*$', ''), '\?.*$', ''), '/+$', ''), '^http://', 'https://')
	END AS "k"
	FROM "library_cards" WHERE "source_url" IS NOT NULL
), "firsts" AS (
	SELECT DISTINCT ON ("k") "id", "k" FROM "keyed" ORDER BY "k", "id"
)
UPDATE "library_cards" SET "normalized_link" = "firsts"."k" FROM "firsts" WHERE "library_cards"."id" = "firsts"."id";--> statement-breakpoint
ALTER TABLE "library_cards" ADD CONSTRAINT "library_cards_normalized_link_unique" UNIQUE("normalized_link");