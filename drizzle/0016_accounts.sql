CREATE TABLE "identities" (
	"provider" text NOT NULL,
	"subject" text NOT NULL,
	"user_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identities_provider_subject_pk" PRIMARY KEY("provider","subject")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text,
	"is_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Everything saved before there were accounts belongs to the first account, the owner.
INSERT INTO "users" ("id", "is_admin") VALUES (1, true);
--> statement-breakpoint
SELECT setval(pg_get_serial_sequence('users', 'id'), 1);
--> statement-breakpoint
ALTER TABLE "ingredient_foods" DROP CONSTRAINT "ingredient_foods_normalized_name_unique";
--> statement-breakpoint
ALTER TABLE "library_cards" DROP CONSTRAINT "library_cards_source_url_unique";
--> statement-breakpoint
ALTER TABLE "library_cards" DROP CONSTRAINT "library_cards_normalized_link_unique";
--> statement-breakpoint
ALTER TABLE "plans" DROP CONSTRAINT "plans_week_start_unique";
--> statement-breakpoint
DROP INDEX "people_one_primary_idx";
--> statement-breakpoint
ALTER TABLE "ai_calls" ADD COLUMN "user_id" integer;
--> statement-breakpoint
UPDATE "ai_calls" SET "user_id" = 1;
--> statement-breakpoint
ALTER TABLE "cook_events" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "cook_events" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "deleted_links" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "deleted_links" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "imports" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "ingredient_foods" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "ingredient_foods" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "intake_logs" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "intake_logs" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "library_cards" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "library_cards" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "pantry_items" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "pantry_items" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "people" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "plan_extras" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "plan_extras" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "plan_meals" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "plan_meals" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "plans" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "prep_batches" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "prep_batches" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "prep_recipes" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "prep_recipes" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "prep_seed" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "prep_seed" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "shopping_items" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "shopping_items" ALTER COLUMN "user_id" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "deleted_links" DROP CONSTRAINT "deleted_links_pkey";
--> statement-breakpoint
ALTER TABLE "prep_seed" DROP CONSTRAINT "prep_seed_pkey";
--> statement-breakpoint
ALTER TABLE "deleted_links" ADD CONSTRAINT "deleted_links_user_id_normalized_link_pk" PRIMARY KEY("user_id","normalized_link");
--> statement-breakpoint
ALTER TABLE "prep_seed" ADD CONSTRAINT "prep_seed_user_id_id_pk" PRIMARY KEY("user_id","id");
--> statement-breakpoint
ALTER TABLE "identities" ADD CONSTRAINT "identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "cook_events" ADD CONSTRAINT "cook_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "deleted_links" ADD CONSTRAINT "deleted_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ingredient_foods" ADD CONSTRAINT "ingredient_foods_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "intake_logs" ADD CONSTRAINT "intake_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "library_cards" ADD CONSTRAINT "library_cards_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "pantry_items" ADD CONSTRAINT "pantry_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "plan_extras" ADD CONSTRAINT "plan_extras_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "plan_meals" ADD CONSTRAINT "plan_meals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prep_batches" ADD CONSTRAINT "prep_batches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prep_recipes" ADD CONSTRAINT "prep_recipes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "prep_seed" ADD CONSTRAINT "prep_seed_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_id_users_id_fk" FOREIGN KEY ("id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "shopping_items" ADD CONSTRAINT "shopping_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "ingredient_foods_user_name_idx" ON "ingredient_foods" USING btree ("user_id","normalized_name");
--> statement-breakpoint
CREATE UNIQUE INDEX "library_cards_user_url_idx" ON "library_cards" USING btree ("user_id","source_url");
--> statement-breakpoint
CREATE UNIQUE INDEX "library_cards_user_link_idx" ON "library_cards" USING btree ("user_id","normalized_link");
--> statement-breakpoint
CREATE UNIQUE INDEX "plans_user_week_idx" ON "plans" USING btree ("user_id","week_start");
--> statement-breakpoint
CREATE UNIQUE INDEX "people_one_primary_idx" ON "people" USING btree ("user_id") WHERE "people"."is_primary";
