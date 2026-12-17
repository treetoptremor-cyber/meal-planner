CREATE TABLE "meal_swaps" (
	"id" serial PRIMARY KEY NOT NULL,
	"plan_meal_id" integer NOT NULL,
	"card_id" integer,
	"dish" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "plan_meals" ADD COLUMN "rating" text;--> statement-breakpoint
ALTER TABLE "meal_swaps" ADD CONSTRAINT "meal_swaps_plan_meal_id_plan_meals_id_fk" FOREIGN KEY ("plan_meal_id") REFERENCES "public"."plan_meals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meal_swaps_meal_idx" ON "meal_swaps" USING btree ("plan_meal_id");