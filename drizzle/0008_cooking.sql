CREATE TABLE "cook_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"plan_meal_id" integer NOT NULL,
	"deductions" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone
);
--> statement-breakpoint
DROP INDEX "shopping_items_food_idx";--> statement-breakpoint
ALTER TABLE "shopping_items" ADD COLUMN "grams" double precision;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD COLUMN "pantry_change" jsonb;--> statement-breakpoint
ALTER TABLE "cook_events" ADD CONSTRAINT "cook_events_plan_meal_id_plan_meals_id_fk" FOREIGN KEY ("plan_meal_id") REFERENCES "public"."plan_meals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cook_events_active_idx" ON "cook_events" USING btree ("plan_meal_id") WHERE "cook_events"."undone_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "shopping_items_food_idx" ON "shopping_items" USING btree ("plan_id","key") WHERE not "shopping_items"."checked";