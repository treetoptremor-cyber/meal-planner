-- Not a migration yet, so `npm run db:migrate` leaves it alone. Run too early, it would stop the
-- version of the app from before accounts from saving anything.
--
-- Once the accounts version is live, and before sign-ups open, make it the next migration:
--   npx drizzle-kit generate --custom --name=drop_owner_defaults
-- then move these lines into the file that makes, and run `npm run db:migrate`.
--
-- After it, a row that doesn't say whose it is gets refused instead of going to the owner.
ALTER TABLE "ai_calls" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "cook_events" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "imports" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "intake_logs" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "pantry_items" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "people" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "plan_extras" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "plan_meals" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "plans" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "prep_batches" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "prep_recipes" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "prep_seed" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "shopping_items" ALTER COLUMN "user_id" DROP DEFAULT;
