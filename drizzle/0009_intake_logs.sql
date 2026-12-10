CREATE TABLE "intake_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"person_id" integer NOT NULL,
	"date" date NOT NULL,
	"plan_meal_id" integer,
	"text" text NOT NULL,
	"servings" double precision NOT NULL,
	"macros" jsonb NOT NULL,
	"is_estimate" boolean DEFAULT false NOT NULL,
	"dish" jsonb,
	"parts" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "intake_logs" ADD CONSTRAINT "intake_logs_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_logs" ADD CONSTRAINT "intake_logs_plan_meal_id_plan_meals_id_fk" FOREIGN KEY ("plan_meal_id") REFERENCES "public"."plan_meals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "intake_logs_person_day_idx" ON "intake_logs" USING btree ("person_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "intake_logs_meal_person_idx" ON "intake_logs" USING btree ("plan_meal_id","person_id");