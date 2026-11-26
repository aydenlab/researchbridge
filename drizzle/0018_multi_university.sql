-- ResearchBridge now runs a separate portal for each university on the same
-- deployment. Every student, researcher, and posting belongs to one university,
-- and what a signed-in account sees is scoped to it. The email domain decides
-- which, so a @uwo.ca address can only ever join Western.
--
-- Until this migration there was a single portal, McMaster's. Accounts and
-- postings that never had a university recorded were part of it, so the
-- backfill at the end files them under McMaster rather than leaving them in no
-- portal at all. Accounts that never chose a role are left alone: they have not
-- used the product yet, and are asked which university they belong to the next
-- time they sign in.
--
-- Idempotent. Every insert checks for an existing row first, and nothing an
-- administrator configured is renamed or overwritten.

-- McMaster: only created when no institution already owns mcmaster.ca.
INSERT INTO "institutions" ("name", "slug", "short_name", "location", "gpa_scale_name", "gpa_scale_max", "active", "is_pilot")
SELECT 'McMaster University', 'mcmaster', 'McMaster', 'Hamilton, Ontario', '12 point', 12, true, true
WHERE NOT EXISTS (SELECT 1 FROM "institution_email_domains" WHERE "domain" = 'mcmaster.ca')
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
INSERT INTO "institution_email_domains" ("institution_id", "domain")
SELECT "id", 'mcmaster.ca' FROM "institutions" WHERE "slug" = 'mcmaster'
ON CONFLICT ("domain") DO NOTHING;
--> statement-breakpoint

-- Western: grades are reported as percentages, so that is its default scale.
INSERT INTO "institutions" ("name", "slug", "short_name", "location", "gpa_scale_name", "gpa_scale_max", "active", "is_pilot")
SELECT 'Western University', 'western', 'Western', 'London, Ontario', 'percentage', 100, true, false
WHERE NOT EXISTS (SELECT 1 FROM "institution_email_domains" WHERE "domain" = 'uwo.ca')
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
-- King's and Huron are Western's affiliated university colleges: their students
-- take Western degrees and their faculty supervise Western students.
WITH "western" AS (
  SELECT COALESCE(
    (SELECT "institution_id" FROM "institution_email_domains" WHERE "domain" = 'uwo.ca'),
    (SELECT "id" FROM "institutions" WHERE "slug" = 'western')
  ) AS "id"
)
INSERT INTO "institution_email_domains" ("institution_id", "domain")
SELECT "western"."id", "d"."domain"
FROM "western" CROSS JOIN (VALUES ('uwo.ca'), ('kings.uwo.ca'), ('huron.uwo.ca')) AS "d"("domain")
WHERE "western"."id" IS NOT NULL
ON CONFLICT ("domain") DO NOTHING;
--> statement-breakpoint
-- An earlier seed created Western switched off. It is a live portal now.
UPDATE "institutions"
SET "active" = true, "updated_at" = now()
WHERE "active" = false
  AND "id" = (SELECT "institution_id" FROM "institution_email_domains" WHERE "domain" = 'uwo.ca');
--> statement-breakpoint

-- Western's faculties and the departments researchers most often recruit from.
-- Departments are suggestions on a free-text field, not a closed list. Both are
-- skipped entirely when an administrator has already set Western's up.
INSERT INTO "institution_faculties" ("institution_id", "name", "sort_order")
SELECT "d"."institution_id", "f"."name", "f"."sort_order"
FROM "institution_email_domains" "d"
CROSS JOIN (VALUES
  ('Schulich School of Medicine & Dentistry', 0),
  ('Faculty of Health Sciences', 1),
  ('Faculty of Science', 2),
  ('Faculty of Social Science', 3),
  ('Faculty of Engineering', 4),
  ('Faculty of Arts and Humanities', 5),
  ('Faculty of Education', 6),
  ('Faculty of Information and Media Studies', 7),
  ('Faculty of Law', 8),
  ('Don Wright Faculty of Music', 9),
  ('Ivey Business School', 10),
  ('Huron University College', 11),
  ('King''s University College', 12)
) AS "f"("name", "sort_order")
WHERE "d"."domain" = 'uwo.ca'
  AND NOT EXISTS (SELECT 1 FROM "institution_faculties" "x" WHERE "x"."institution_id" = "d"."institution_id")
ON CONFLICT ("institution_id", "name") DO NOTHING;
--> statement-breakpoint
INSERT INTO "institution_departments" ("institution_id", "faculty_id", "name")
SELECT "d"."institution_id", "f"."id", "dep"."name"
FROM "institution_email_domains" "d"
CROSS JOIN (VALUES
  ('Department of Anatomy and Cell Biology', 'Schulich School of Medicine & Dentistry'),
  ('Department of Biochemistry', 'Schulich School of Medicine & Dentistry'),
  ('Department of Epidemiology and Biostatistics', 'Schulich School of Medicine & Dentistry'),
  ('Department of Microbiology and Immunology', 'Schulich School of Medicine & Dentistry'),
  ('Department of Pathology and Laboratory Medicine', 'Schulich School of Medicine & Dentistry'),
  ('Department of Physiology and Pharmacology', 'Schulich School of Medicine & Dentistry'),
  ('Department of Medical Biophysics', 'Schulich School of Medicine & Dentistry'),
  ('Department of Medicine', 'Schulich School of Medicine & Dentistry'),
  ('Department of Oncology', 'Schulich School of Medicine & Dentistry'),
  ('Department of Psychiatry', 'Schulich School of Medicine & Dentistry'),
  ('Department of Clinical Neurological Sciences', 'Schulich School of Medicine & Dentistry'),
  ('Department of Family Medicine', 'Schulich School of Medicine & Dentistry'),
  ('School of Kinesiology', 'Faculty of Health Sciences'),
  ('School of Health Studies', 'Faculty of Health Sciences'),
  ('Arthur Labatt Family School of Nursing', 'Faculty of Health Sciences'),
  ('School of Communication Sciences and Disorders', 'Faculty of Health Sciences'),
  ('School of Occupational Therapy', 'Faculty of Health Sciences'),
  ('School of Physical Therapy', 'Faculty of Health Sciences'),
  ('School of Food and Nutritional Sciences', 'Faculty of Health Sciences'),
  ('Department of Biology', 'Faculty of Science'),
  ('Department of Chemistry', 'Faculty of Science'),
  ('Department of Computer Science', 'Faculty of Science'),
  ('Department of Statistical and Actuarial Sciences', 'Faculty of Science'),
  ('Department of Physics and Astronomy', 'Faculty of Science'),
  ('Department of Psychology', 'Faculty of Social Science'),
  ('Department of Economics', 'Faculty of Social Science'),
  ('Department of Sociology', 'Faculty of Social Science'),
  ('School of Biomedical Engineering', 'Faculty of Engineering'),
  ('Department of Electrical and Computer Engineering', 'Faculty of Engineering'),
  ('Department of Mechanical and Materials Engineering', 'Faculty of Engineering')
) AS "dep"("name", "faculty")
LEFT JOIN "institution_faculties" "f" ON "f"."institution_id" = "d"."institution_id" AND "f"."name" = "dep"."faculty"
WHERE "d"."domain" = 'uwo.ca'
  AND NOT EXISTS (SELECT 1 FROM "institution_departments" "x" WHERE "x"."institution_id" = "d"."institution_id")
ON CONFLICT ("institution_id", "name") DO NOTHING;
--> statement-breakpoint

-- Accounts with no university yet: first by email domain, which also moves a
-- @uwo.ca account created before Western existed into Western's portal.
UPDATE "users" "u"
SET "institution_id" = "d"."institution_id", "updated_at" = now()
FROM "institution_email_domains" "d"
WHERE "u"."institution_id" IS NULL
  AND ("u"."role" IS NULL OR "u"."role" <> 'admin')
  AND "d"."domain" = split_part(lower("u"."email"), '@', 2);
--> statement-breakpoint
-- Then everybody who has been using the single McMaster portal under another
-- address, such as a hospital email. Administrators stay unassigned: they see
-- every university.
UPDATE "users"
SET "institution_id" = (SELECT "institution_id" FROM "institution_email_domains" WHERE "domain" = 'mcmaster.ca'), "updated_at" = now()
WHERE "institution_id" IS NULL
  AND "role" IN ('student', 'researcher')
  AND EXISTS (SELECT 1 FROM "institution_email_domains" WHERE "domain" = 'mcmaster.ca');
--> statement-breakpoint
-- A posting belongs to the university of the researcher who posted it.
UPDATE "opportunities" "o"
SET "institution_id" = "u"."institution_id"
FROM "users" "u"
WHERE "o"."institution_id" IS NULL
  AND "u"."id" = "o"."researcher_id"
  AND "u"."institution_id" IS NOT NULL;
