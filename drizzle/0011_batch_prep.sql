CREATE TABLE "prep_batches" (
	"id" serial PRIMARY KEY NOT NULL,
	"recipe_id" integer,
	"recipe" jsonb NOT NULL,
	"scale" double precision NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"week_start" date NOT NULL,
	"storage" text,
	"made_at" date,
	"pantry_item_id" integer,
	"made_from" jsonb,
	"deductions" jsonb,
	"names" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prep_recipes" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"main_input" text DEFAULT '' NOT NULL,
	"inputs" jsonb NOT NULL,
	"yield_grams" double precision NOT NULL,
	"minutes" integer NOT NULL,
	"fridge_days" integer NOT NULL,
	"freezer_days" integer,
	"note" text DEFAULT '' NOT NULL,
	"guess" boolean DEFAULT false NOT NULL,
	"starter" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "prep_seed" (
	"id" integer PRIMARY KEY NOT NULL,
	"seeded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pantry_items" ADD COLUMN "made_from" jsonb;--> statement-breakpoint
ALTER TABLE "plan_meals" ADD COLUMN "prep_contents" jsonb DEFAULT '[]'::jsonb NOT NULL;