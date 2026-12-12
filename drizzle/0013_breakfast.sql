ALTER TABLE "prep_recipes" ADD COLUMN "breakfast" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "prep_recipes" ADD COLUMN "portions" double precision;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "my_breakfasts" jsonb DEFAULT '[]'::jsonb NOT NULL;