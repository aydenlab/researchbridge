ALTER TABLE "institutions" ADD COLUMN "building_faculty" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "opportunities" ADD COLUMN "students_alerted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "student_profiles" ADD COLUMN "posting_emails" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Western opened before its professors joined, so its students are told and emailed.
UPDATE "institutions" SET "building_faculty" = true
WHERE "id" IN (SELECT "institution_id" FROM "institution_email_domains" WHERE "domain" = 'uwo.ca');
