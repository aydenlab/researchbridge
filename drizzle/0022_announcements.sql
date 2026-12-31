CREATE TABLE "announcement_emails" (
	"announcement_key" text NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'sending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "announcement_emails_announcement_key_user_id_pk" PRIMARY KEY("announcement_key","user_id")
);
--> statement-breakpoint
CREATE TABLE "announcements" (
	"key" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'idle' NOT NULL,
	"next_send_at" timestamp with time zone,
	"last_error" text,
	"started_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "announcement_emails" ADD CONSTRAINT "announcement_emails_announcement_key_announcements_key_fk" FOREIGN KEY ("announcement_key") REFERENCES "public"."announcements"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "announcement_emails" ADD CONSTRAINT "announcement_emails_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "announcements" ("key") VALUES ('western_welcome'), ('mcmaster_open') ON CONFLICT DO NOTHING;
