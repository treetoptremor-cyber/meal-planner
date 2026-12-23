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
ALTER TABLE "plans" DROP CONSTRAINT "plans_week_start_unique";
--> statement-breakpoint
DROP INDEX "people_one_primary_idx";
--> statement-breakpoint
-- Rows belong to the owner unless they say otherwise. The version of the app from before accounts
-- never says, and it keeps running between this migration and the deploy. The new version always
-- does. drizzle/after-launch/drop_owner_defaults.sql takes the defaults away once it is live.
ALTER TABLE "ai_calls" ADD COLUMN "user_id" integer DEFAULT 1;
--> statement-breakpoint
ALTER TABLE "cook_events" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "imports" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "intake_logs" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "pantry_items" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "plan_extras" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "plan_meals" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "prep_batches" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "prep_recipes" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "prep_seed" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "shopping_items" ADD COLUMN "user_id" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE "prep_seed" DROP CONSTRAINT "prep_seed_pkey";
--> statement-breakpoint
ALTER TABLE "prep_seed" ADD CONSTRAINT "prep_seed_user_id_id_pk" PRIMARY KEY("user_id","id");
--> statement-breakpoint
ALTER TABLE "identities" ADD CONSTRAINT "identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "cook_events" ADD CONSTRAINT "cook_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "intake_logs" ADD CONSTRAINT "intake_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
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
CREATE UNIQUE INDEX "plans_user_week_idx" ON "plans" USING btree ("user_id","week_start");
--> statement-breakpoint
CREATE UNIQUE INDEX "people_one_primary_idx" ON "people" USING btree ("user_id") WHERE "people"."is_primary";
