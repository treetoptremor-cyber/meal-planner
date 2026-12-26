CREATE TABLE "shopping_shares" (
	"user_id" integer PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopping_shares_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "shopping_shares" ADD CONSTRAINT "shopping_shares_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;