CREATE TABLE "ingredient_foods" (
	"id" serial PRIMARY KEY NOT NULL,
	"normalized_name" text NOT NULL,
	"name" text NOT NULL,
	"query" text NOT NULL,
	"fdc_id" integer,
	"description" text,
	"data_type" text,
	"nutrients" jsonb,
	"user_confirmed" boolean DEFAULT false NOT NULL,
	"source" text NOT NULL,
	"matched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ingredient_foods_normalized_name_unique" UNIQUE("normalized_name")
);
