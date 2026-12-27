CREATE TABLE "chat_archives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"messages" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "carts" DROP CONSTRAINT "carts_share_code_unique";--> statement-breakpoint
ALTER TABLE "chat_archives" ADD CONSTRAINT "chat_archives_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_archives_user_idx" ON "chat_archives" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "carts" DROP COLUMN "share_code";