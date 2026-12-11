ALTER TABLE "plans" ADD COLUMN "left_out_preps" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "prep_batches" ADD COLUMN "prep_date" date;--> statement-breakpoint
ALTER TABLE "prep_recipes" ADD COLUMN "method" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "prep_recipes" ADD COLUMN "ready_days" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Templates and batches from before methods existed were worked out for the stovetop.
UPDATE "prep_recipes" SET "method" = 'stovetop' WHERE "kind" IN ('grain', 'legume', 'stock');--> statement-breakpoint
UPDATE "prep_batches" SET "recipe" = jsonb_build_object(
  'method', CASE WHEN "recipe"->>'kind' IN ('grain', 'legume', 'stock') THEN 'stovetop' ELSE 'none' END,
  'readyDays', 0
) || "recipe";--> statement-breakpoint
UPDATE "prep_batches" SET "prep_date" = "week_start" WHERE "status" = 'planned';
