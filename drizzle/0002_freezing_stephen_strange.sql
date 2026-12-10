CREATE TABLE "pantry_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"normalized_name" text NOT NULL,
	"category" text NOT NULL,
	"kind" text NOT NULL,
	"qty" double precision,
	"unit" text,
	"grams" double precision,
	"status" text DEFAULT 'in' NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"use_by" date,
	"source" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "pantry_items_name_idx" ON "pantry_items" USING btree ("normalized_name");