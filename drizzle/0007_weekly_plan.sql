CREATE TABLE "plan_meals" (
	"id" serial PRIMARY KEY NOT NULL,
	"plan_id" integer NOT NULL,
	"date" date NOT NULL,
	"slot" text NOT NULL,
	"kind" text NOT NULL,
	"leftover_of" integer,
	"fallback" boolean DEFAULT false NOT NULL,
	"card_id" integer,
	"idea" jsonb,
	"source" text,
	"attendees" jsonb,
	"guests" integer DEFAULT 0 NOT NULL,
	"servings" integer DEFAULT 0 NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"macros_per_serving" jsonb,
	"alternates" jsonb NOT NULL,
	"seen" jsonb NOT NULL,
	"asks" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" serial PRIMARY KEY NOT NULL,
	"week_start" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plans_week_start_unique" UNIQUE("week_start")
);
--> statement-breakpoint
CREATE TABLE "shopping_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"plan_id" integer NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"qty" double precision,
	"unit" text,
	"section" text NOT NULL,
	"checked" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "plan_meals" ADD CONSTRAINT "plan_meals_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "plan_meals_slot_idx" ON "plan_meals" USING btree ("plan_id","date","slot");--> statement-breakpoint
CREATE UNIQUE INDEX "shopping_items_food_idx" ON "shopping_items" USING btree ("plan_id","key");