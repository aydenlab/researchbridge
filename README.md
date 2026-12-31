# ResearchBridge

ResearchBridge connects students with open research opportunities at their university and gives researchers a structured way to find candidates for a specific project.

Students build one profile, browse positions that are actively recruiting, and apply to the projects that interest them. Researchers post a real opening, state the criteria that matter for that project, and review applications organised around those criteria.

ResearchBridge runs a separate portal for each university on one deployment, starting with **McMaster University** (`@mcmaster.ca`) and **Western University** (`@uwo.ca`, plus `@kings.uwo.ca` and `@huron.uwo.ca` for its affiliated colleges), in Health Sciences and Life Sciences. A student or researcher belongs to exactly one university, decided by their email address, and only ever sees, applies to, messages, and reviews people and positions at that university. Adding another university is configuration, not code: see [Universities and portals](#universities-and-portals).

---

## Requirements

- Node.js 20 or later (22 recommended, see `.nvmrc`)
- npm 10 or later
- PostgreSQL 14 or later for production

There is no local PostgreSQL requirement for development. When `DATABASE_URL` is empty the application falls back to a file-backed [PGlite](https://pglite.dev) database in `.pgdata`, using the same Drizzle schema and the same migrations. Setting `DATABASE_URL` switches to `node-postgres` with no other change.

The fallback is deliberately development-only. PGlite lives inside the Node process, so a multi-worker production server would give each worker its own database and silently lose writes. Starting with `NODE_ENV=production` and no `DATABASE_URL` therefore fails immediately with an explanatory error rather than booting into that state.

---

## Local development

```bash
npm install
cp .env.example .env          # fill in SESSION_SECRET at minimum
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://localhost:3000.

**Important:** the PGlite development database is a single-writer directory. Stop the dev server before running `db:migrate`, `db:seed`, or `db:reset`, or the data directory can be corrupted. Concurrent queries within the dev server itself are serialised through a queue for the same reason. None of this applies once `DATABASE_URL` points at a real PostgreSQL instance.

### Signing in locally

`EMAIL_PROVIDER=console` prints verification codes to the server console instead of sending them. Sign in with any seeded address and copy the six-digit code from the terminal.

| Role | Email |
| --- | --- |
| Admin | `admin@myresearchbridge.com` |
| Researcher (verified) | `okonjoa@example.edu` |
| Researcher (awaiting approval) | `p.vasquez@example.edu` |
| Student with applications | `adeyemij@example.edu` |
| First-year student, no experience | `obrienk@example.edu` |
| Western researcher (verified) | `whitfordl@uwo.ca` |
| Western student | `jnguyen@uwo.ca` |
| Western student at an affiliated college | `apatel@kings.uwo.ca` |

The seed creates two portals, a fictional Example University standing in for the pilot and Western University, so local development always shows the separation. Migration `0018` adds McMaster on any database that does not already have an institution owning `mcmaster.ca`, but `db:seed` truncates institutions after migrating, so a seeded database has the two portals above.

---

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Production | PostgreSQL connection string. Empty in development falls back to PGlite. |
| `APP_URL` | Yes | Public base URL. Used for metadata, sitemap, and links in email. |
| `SESSION_SECRET` | Yes | At least 16 characters. Signs session tokens and verification code hashes. Rotating it invalidates all sessions and codes. |
| `CRON_SECRET` | No | Locks down `POST /api/cron/weekly-digest`. Not needed: the digest schedules itself. Set it to close the manual endpoint, or to be able to resend a week that has already gone out. |
| `DIGEST_AUTORUN` | No | Whether the app schedules the weekly digest itself off its health check. On by default. Set to `false` only if you want to drive the endpoint yourself. |
| `ADMIN_EMAILS` | First deploy | Comma-separated addresses that become ResearchBridge administrators on sign in, bypassing the institution domain check. Needed to bootstrap a fresh database, which has no institutions until an admin creates one. |
| `ANTHROPIC_API_KEY` | No | Enables Claude evidence analysis. Server only, never prefixed with `NEXT_PUBLIC_`. A key the provider rejects is reported as such on `/admin/system` rather than as an outage. |
| `ANTHROPIC_MODEL` | No | Defaults to `claude-sonnet-5`. Changing the model does not require a code change. |
| `ANTHROPIC_PROMPT_CACHE_ENABLED` | No | Marks the stable part of each prompt as cacheable. On by default. |
| `AI_DAILY_BUDGET_USD` | No | Estimated spend allowed per UTC day before analysis stops. Defaults to 25. |
| `AI_MONTHLY_BUDGET_USD` | No | Estimated spend allowed per UTC month. Defaults to 250. The monthly cap is checked first, so it has to leave room for the daily one to matter. |
| `AI_MAX_CALLS_PER_MINUTE` | No | Provider calls allowed across the deployment per minute. Defaults to 20. |
| `AI_MAX_CALLS_PER_DAY` | No | Provider calls allowed across the deployment per day. Defaults to 500. |
| `AI_MAX_CALLS_PER_SUBJECT_PER_HOUR` | No | Calls allowed for one application per hour, which bounds refresh clicking. Defaults to 5. |
| `AI_MAX_SECTION_CHARS` | No | Longest single block of student text sent to the model. Defaults to 8000. |
| `AI_MAX_INPUT_CHARS` | No | Longest whole request sent to the model. Defaults to 24000. |
| `AI_RESPONSE_CACHE_TTL_HOURS` | No | How long a successful cached result is reused. Defaults to 168. |
| `AI_NEGATIVE_CACHE_TTL_MINUTES` | No | How long a transient failure is remembered before a retry. Defaults to 30. |
| `AI_BREAKER_FAILURE_THRESHOLD` | No | Consecutive provider failures that pause calls. Defaults to 4. |
| `AI_BREAKER_COOLDOWN_SECONDS` | No | How long calls stay paused after that. Defaults to 120. |
| `EMAIL_PROVIDER` | No | `console` (default), `resend`, or `smtp`. |
| `EMAIL_FROM` | No | From address on transactional email. |
| `EMAIL_API_KEY` | No | Provider key when `EMAIL_PROVIDER=resend`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | No | Google OAuth client. When both are set, an owner in `ADMIN_EMAILS` can connect a Gmail account at `/admin/system` and email is sent through it, with `EMAIL_PROVIDER` as the backup. Add `<APP_URL>/api/admin/email/google/callback` as a redirect URI on the client. Changing `SESSION_SECRET` means connecting again. |
| `FILE_STORAGE_PROVIDER` | No | `local` (default) or `s3`. |
| `FILE_STORAGE_BUCKET` | No | Bucket name for object storage. |
| `FILE_STORAGE_PUBLIC_URL` | No | Public base URL for object storage. |
| `AI_ANALYSIS_ENABLED` | No | Initial value of the feature flag. |
| `VIDEO_RESPONSES_ENABLED` | No | Initial value of the feature flag that lets researchers ask applicants for a video, sent as a Loom or YouTube link or an uploaded file. On by default. |
| `WAITLIST_ENABLED` | No | Initial value of the feature flag. |
| `PUBLIC_SIGNUP_ENABLED` | No | Initial value of the feature flag. |
| `RESEARCHER_SIGNUP_ENABLED` | No | Initial value of the feature flag. |

Environment variables seed the feature flags. Once a flag row exists in the database, the admin panel at `/admin/system` is the source of truth.

Never commit real credentials. `.env` is git-ignored and `.env.example` contains names only.

---

## Database

Schema lives in `src/db/schema.ts`. Migrations are generated, not hand-written.

```bash
npm run db:generate        # after editing the schema
npm run db:migrate         # apply pending migrations
npm run db:seed            # replace all data with development seed data
npm run db:reset           # drop and recreate the public schema
npm run db:studio          # browse the database
npm run digest:weekly      # run the weekly email digest by hand (--force resends a period)
```

`db:seed` truncates every table. Never run it against production.

Integrity is enforced in the database as well as in application code: unique user email, unique institution slug, one application per student per opportunity, foreign keys with deliberate cascade behaviour, and check constraints for non-negative hours, ordered hour ranges, and valid academic values.

---

## Testing

```bash
npm run test         # 595 tests
npm run typecheck
npm run check        # typecheck, tests, and a production build
```

Tests run against an in-memory PGlite instance created in `tests/setup.ts`, migrated with the real migration files. Nothing touches the development database.

`scripts/e2e-universities.mjs` drives a real browser through both portals: the public university pages, signing in at each university, applying and posting inside a portal, being refused across portals, choosing a university from a hospital address, and the admin views. Run it against a dev server seeded with `db:seed`, with `EMAIL_PROVIDER=console` so it can read codes from the log:

```bash
RB_BASE=http://localhost:3000 RB_DEV_LOG=/path/to/dev.log node scripts/e2e-universities.mjs
```

Coverage:

- **Unit** grading scale handling, deterministic criteria, weight normalisation, the posting form's sliders becoming criteria, permission and status transition rules, and HTML form parsing including the single-checkbox case.
- **Integration** separate university portals (listings, directories, messaging, follow suggestions, saving and applying across universities, choosing a university, faculty import into a university, and the migration's backfill of existing accounts), verification code lifecycle and rate limiting, posting a position from the one-page form, creating a Future Research Opportunity from a profile, rescoring rule-based criteria on submitted applications, duplicate application prevention, snapshot immutability, criterion persistence, opportunity search and filtering, database constraints, researcher and student authorisation boundaries.
- **AI** structured output parsing, schema rejection, provider errors, rate limits, missing API key, invented criterion ids, prompt injection inside application text, and the paid-position restriction.

---

## Railway deployment

1. Create a Railway project from this GitHub repository.
2. Add the **PostgreSQL** plugin.
3. Link the database to the application. Railway creates the database as a **separate service**, and your application service does not inherit its variables. In the application service, open Variables and add a reference:

   ```
   DATABASE_URL = ${{Postgres.DATABASE_URL}}
   ```

   Replace `Postgres` with the exact name of your database service. Without this the pre-deploy migration stops with an explanatory error rather than starting against an embedded database.
4. Set the remaining variables in the application service:
   - `APP_URL` (your Railway domain, no trailing slash)
   - `SESSION_SECRET` (generate with `openssl rand -base64 32`)
   - `ADMIN_EMAILS` (your own address, so you can sign in and configure the first institution)
   - `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` when you want the evidence layer on
   - `EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `EMAIL_FROM` for real email
   - `FILE_STORAGE_PROVIDER=s3` plus bucket settings before relying on uploads
5. Deploy. `npm run start` applies any pending migrations, logs what it found, and then serves the app.
6. Health check: `GET /api/health` is a liveness check. It returns `200` whenever the process is serving, with a `database` field of `connected` or `unavailable`, so a database problem is visible without preventing the deployment from going live.
7. Diagnose with `GET /api/ready`. It returns `503` until the database is reachable and migrated, and the body names the specific problem, including the underlying connection error. Signed-in administrators also see a summary of what is configured.

Notes:

- The server binds to `PORT`, which Railway provides.
- Migrations run at startup rather than as a separate step, so the schema always matches the running code. If they fail, the server still starts and says why, rather than leaving an unreachable deployment.
- SSL is chosen from the connection string. Railway private networking (`*.railway.internal`) does not accept SSL and is connected without it; public hosts use SSL. An explicit `sslmode` in the URL always wins.
- `tsx` is a runtime dependency because the pre-deploy migration runs through it.
- No production URL is hardcoded anywhere. Everything derives from `APP_URL`.
- Local file storage is only durable on Railway with a volume mounted at `/app/.storage`. Without one, every deploy deletes uploaded resumes and videos.
- To load demo data into a fresh non-production environment, run `npm run db:seed` once from a Railway shell.

---

### How often researchers are emailed about applicants

By default a researcher is emailed after every 10 new applications, counted across all of their positions. They can change that to every 1, 5, or 25, or to the weekly summary only, under Email notifications on `/profile`. A batch that never fills is still covered by the weekly digest, and every application appears in their notifications immediately.

### The weekly digest schedules itself

There is nothing to configure. From Monday 13:00 UTC each week the app checks, on its own health check, whether that week has been sent, and sends it if not.

The usual objection to scheduling inside a web process is that a restart drops the timer and a second worker duplicates the work. Neither applies, because there is no timer. Every heartbeat asks the database whether the current ISO week has been claimed, and the claim is a single atomic insert, so any number of workers arriving at once still produce exactly one send. A restart loses nothing, because nothing was held in memory. The one real dependency is that the site sees some traffic during the week, which Railway's own health check already guarantees.

Two optional extras:

- `POST /api/cron/weekly-digest` triggers a run by hand. With `CRON_SECRET` unset it is open, which is safe only because the week is claimed before anything is sent: an anonymous caller can at most make that week's digest go out early, never twice. Resending a week that has already gone out always requires the secret, because that is the only way to make this send the same email to everybody twice.
- `.github/workflows/weekly-digest.yml` calls that endpoint every Monday if you set the `APP_URL` repository variable. Without it the workflow exits cleanly rather than going red every week.

---

## First sign in on a new database

A freshly migrated database already has McMaster and Western, from migration `0018`. `ADMIN_EMAILS` gives you an administrator account to manage them.

1. Set `ADMIN_EMAILS` to your own address before the first deploy.
2. Go to `/signin` and enter that address. The account is created as an administrator, outside every portal, and the promotion is written to the audit log.
3. Open `/admin/institutions` to add further universities or adjust domains.
4. Students and researchers with a matching address can now create accounts themselves at `/signin`.

Removing an address from `ADMIN_EMAILS` does not demote an existing account. Change the role from `/admin/users`.

---

## Universities and portals

Every student, researcher, and posting belongs to one university, stored as `institution_id`. Administrators belong to none and see all of them.

**How an account gets its university.** At sign in the email domain is looked up in `institution_email_domains`. A recognised address is placed immediately and cannot pick another university. An address the platform does not recognise, which in practice is mostly hospital and institute email for clinical faculty, is sent to `/onboarding/university` before anything else and chooses once. Only an administrator can move an account afterwards, from `/admin/users`, and a researcher's postings move with them.

**What a portal limits.** All of it lives behind `portalScope` and `inPortal` in `src/lib/institutions.ts` and `canViewPerson` in `src/lib/visibility.ts`:

- Opportunity and review listings, the dashboard, saved positions, and recommendations list only the viewer's university.
- The student and researcher directories, follow suggestions, profile pages, referrals, referral letters, and messaging only connect people at the same university. An administrator is reachable from every portal.
- Saving, starting, and submitting an application are refused server side for another university's posting, whatever the page showed.
- A posting page stays public, as before, and says which university it belongs to. A signed-in account from another university is told the position is in another portal instead of being offered an apply button.
- Signed-out visitors browse every university at `/opportunities` and can narrow it with the University filter. `/universities` and `/universities/<slug>` describe each portal, and sign-up links carry `?university=<slug>` so the form asks for the right address.

**Grading scales.** Each university's `gpa_scale_name` and `gpa_scale_max` decide the scale a researcher types a minimum grade on. McMaster stays on 12 points, exactly as before; Western is in percentages. Matching still compares every scale through the 12 point bands in `src/lib/gpa.ts`.

**Adding a university.** Open `/admin/institutions`, add it with its email domains and grading scale, and it appears on the landing page, `/universities`, the sign-in form, and the admin filters. Faculty lists can be imported straight into it from `/admin/faculty`.

**Migration `0018`.** It creates McMaster and Western where they do not exist, gives Western its faculty and department lists, and files existing accounts: first by email domain, then every student and researcher still without a university under McMaster, which was the only portal before this change. Accounts that never chose a role, and administrators, are left unassigned. Postings take their researcher's university. Every statement is idempotent.

---

## Architecture

```
src/
  app/
    (marketing)/        public site: landing, universities, about, how it works, FAQ, legal, waitlist
    (auth)/             email code sign in
    (app)/              authenticated product
      onboarding/       university choice, role choice, 8-step student profile, researcher profile
      opportunities/    discovery, detail, save and apply entry points
      reviews/          open systematic, scoping, and general reviews
      directory/        two-way browse: students for researchers, researchers for students
      messages/         direct messages, gated by the rules in lib/queries/messages.ts
      people/           public member profiles, referrals, follow
      applications/     student drafts, submission, status, outcome reporting
      researcher/       dashboard, one-page opportunity posting and its step editor, review posting, applicant review
      admin/            approvals, users, listings, institutions, taxonomies, faculty import, pilot metrics
    api/                health, sign out, authorised file access, CSV export, weekly digest cron
  components/
    ui/                 buttons, fields, badges, cards
    marketing/          site chrome, hero, product compositions
    app/                shells, opportunity cards, criteria evidence, admin tables
  db/                   schema, client, migrate, seed, reset
  lib/
    ai/                 Anthropic client, schemas, application and interest analysis
    auth/               sessions, verification codes, permissions
    criteria/           types, deterministic engine, weighting
    email/              provider abstraction and templates
    faculty/            CSV reader and the faculty-list import
    matching/           see matching.ts: the weighted dimensions both sides are scored on
    notifications/      the weekly digest run, driven by an external scheduler
    queries/            read models for each surface
    storage/            file abstraction with per-purpose limits
    validation/         shared Zod schemas
```

The database driver is selected once in `src/db/index.ts`. Everything else imports a single `db`.

### Roles and permissions

`src/lib/auth/permissions.ts` is the only place authorisation is decided:

`requireUser`, `requireStudent`, `requireResearcher`, `requireApprovedResearcher`, `requireAdmin`, `canManageOpportunity`, `requireManagedOpportunity`, `canViewApplication`, `requireViewableApplication`.

Every server action and every page calls one of these. Hidden buttons are never treated as access control. A denial is logged and the person is sent to `/forbidden`, which explains the situation in plain language rather than surfacing an error page.

- Students cannot read other students' profiles, other students' applications, researcher notes, or admin pages.
- Researchers can only reach applications to positions they own.
- File downloads are checked per file: owner, the researcher who received the application, or an admin.
- Admin exports deliberately exclude written responses and private researcher notes.

### Authentication

Passwordless email codes. A six-digit code is generated with `crypto.randomInt`, stored as an HMAC keyed by `SESSION_SECRET`, expires in ten minutes, is single use, allows five wrong attempts, and is rate limited to five sends per address per hour. Comparison is constant time. Sessions are opaque random tokens stored as hashes, delivered in an HTTP-only, SameSite=Lax, Secure-in-production cookie.

Institution email domains live in the database. There is no `if (school === "Example University")` anywhere in the codebase.

### Claude integration

`lib/ai/` is the only place the Anthropic SDK is used.

- Structured output only. Claude answers through a forced tool call validated with Zod, never parsed from prose.
- Student text is wrapped in `<applicant_material>` and the system prompt states that it is untrusted evidence which cannot change instructions, criteria, schema, or role.
- Protected traits are explicitly forbidden, as are overall scores, rankings, and hiring recommendations.
- Criterion ids the model invents are dropped server side.
- Every run stores model, prompt version, schema version, input hash, result, and token counts in `ai_analyses` for audit and cost visibility.
- Results are cached by input hash. Claude is re-run on submission, on relevant changes, or when a researcher asks for a refresh.
- When the key is missing or the provider fails, applications still submit, deterministic criteria still evaluate, and the panel shows an understated unavailable state.

### Keeping Claude spend predictable

Every provider call passes through `lib/ai/anthropic.ts`, which is the only place the SDK is used. The controls below run in order, and each one is measured rather than assumed.

**Answer without calling.** A completed analysis is stored under a hash of the exact prompt inputs, so reopening an applicant costs nothing. The student alignment panel, which sits on a page anyone can reload, is cached the same way in `ai_response_cache` under a hash of the listing and the profile. Two concurrent requests for the same work collapse onto a single call rather than billing twice.

**Pay less for the calls that remain.** Each request is split into a stable half and a volatile half. The project description and its criteria are identical for every applicant, so they are sent first and marked as a prompt-cache breakpoint together with the system prompt and the tool schema; the applicant material follows unmarked. Reviewing a queue of applicants therefore re-reads that prefix at about a tenth of the input price. `usage.cache_read_input_tokens` is recorded on every call, and the admin panel shows the resulting hit rate, so the assumption is visible rather than hopeful.

**Ask for output that fits.** The tool schema states the same length and count caps that the parser enforces, so the model aims inside them, and the parser trims an over-long answer instead of rejecting it. A response that runs a few characters long has already been paid for; discarding it would waste a billed call and leave the reviewer with nothing.

**Bound what one request can cost.** Each block of student text is capped, and the whole request is capped again. A trimmed block says so in the text, so the model reports the gap instead of drawing conclusions from a sentence that stops mid-word.

**Bound how many requests can happen.** Fixed-window counters in `ai_rate_limits` limit calls per minute, per day, and per application per hour. They live in the database so every worker shares one allowance. A request that is already over the line is refused without consuming a slot, and a call that fails before reaching the provider gives its slot back.

**Bound total spend.** Token counts from each response are priced against the published list rates in `lib/ai/pricing.ts` and written to `ai_usage_events`. The budget check is one indexed pass over that table; the daily call ceiling bounds how many rows a month can hold, so a rollup table would only duplicate it. When the daily or monthly budget is reached, calls stop until the next period. Deterministic criteria keep working throughout, so the product degrades rather than breaking.

**Stop paying for a provider that is down.** Four consecutive failures open a circuit breaker for two minutes, after which one call is allowed through to test recovery. A transient failure is remembered for thirty minutes so it is not retried in a loop, while a rejected response schema is remembered as authoritative, because resending identical bytes would fail identically.

Calls that reached the provider are recorded with their outcome, so `/admin/system` shows spend against budget and the prompt cache hit rate. Calls refused before that point are logged as `ai_call_blocked` with the reason, rather than stored, so a hammering client cannot inflate the table it is being measured against.

Not implemented, and worth revisiting if volume grows: the Message Batches API halves the price of work that does not need an immediate answer, which describes analysis on submission. It needs a worker to poll batch results, so it was left out of the pilot.

---

## Important product rules

**Matching is a set of independent weighted dimensions, not one number, and it reads evidence rather than claims.** `src/lib/matching.ts` scores research interest, research track record, duration, skills, paid or volunteer, and availability separately, and reports a percentage over only the dimensions that actually applied. Research track record and skills come from what the student's resume and research history document (`src/lib/evidence`), never from the skills list a student types, which is easy to pad and often incomplete. Each resume is read once per version: a plain-text reader always runs, and when the model is available it reads the resume more carefully, quoting the line behind every skill, research role, and publication. Prior research roles and publications are the second heaviest dimension; a beginner-friendly listing gives half credit to a student without them instead of none. Near misses earn part of a dimension rather than none: a research area in the same discipline, a length one step away, a few hours short of the minimum, or a different pay arrangement. Each still shows as a caveat. Researchers and students both see what was read, on the review screen and the student's profile.

**Messaging is gated on a mutual follow, deliberately.** A researcher can write to any student. A student can write to a researcher only once that researcher has followed them back, or once the researcher has actually engaged with one of their applications. Without that gate a professor's inbox becomes the cold-email pile this platform exists to replace, and the follow costs the researcher one click when they do want to hear from somebody. Once a conversation exists in either direction it stays open. Two students need a mutual follow. The rules live in one function, `canMessage`, and are tested in `tests/integration/messaging.test.ts`.

**Reviews are a separate posting type, not a research position with blanks.** A review posting is four fields: title, summary, whether there is authorship, and which parts need help. It publishes immediately with no draft steps and no moderation queue, because the entire value of the type is that it can go up in under two minutes.

**A position is posted from one page, and edited in steps afterwards.** `/researcher/opportunities/new` asks for everything a listing cannot be published without and posts it in one submission. Application questions, screening criteria, a paper to respond to, and a video prompt are added later by editing the position, which is where the step forms now live. The five sliders on that page are not a score: each one above zero becomes a criterion whose importance comes from where the slider sits, ordered so the heaviest is the first evidence a reviewer sees. A slider left at zero writes nothing. An account still awaiting verification can post; the listing queues for a reviewer rather than going live.

**A pre-filled faculty profile belongs to the list until the person claims it.** An admin imports a faculty list at `/admin/faculty`; each row becomes a `researcher` account that is `pending` as a user but `verified` as a profile, because coming off the institution's own faculty list is a stronger check than the manual one done for a self-signup. Nobody is emailed. When the professor signs in they get one screen, not the wizard: everything is already filled in, and the only required answer is what they are actually looking for. Confirming sets `claimedAt`, which permanently takes the profile out of reach of any future re-import. Re-running the import as the list grows is therefore safe.

**Referrals replace public reviews.** There is no star rating and no public review of a person. A referral is one account vouching for another by name, optionally with a reference letter. The referrer's name is read live from their account rather than copied at referral time, so a title change does not leave a stale endorsement behind. Reference letters are readable by the person referred, by researchers, and by admins, never by other students.

**There is no universal student ranking.** No `student_quality_score` field, no leaderboard, no cross-project score. A student can be highly relevant to one project and not to the next, and that is the intended behaviour.

**AI output is evidence assistance.** Claude locates evidence relating to criteria the researcher wrote and points at the passage it came from. It does not decide anything.

**The researcher keeps decision authority.** Nothing accepts, declines, shortlists, or orders candidates automatically. Status changes are explicit researcher actions, validated against a state machine, and recorded in history.

**Paid roles receive stricter limits.** For `paid`, `work_study`, and `grant_funded` positions the system prompt forbids any suggestion of a hiring decision or candidate ordering, and the reviewer sees a visible notice that automated ordering is disabled.

**A missing preferred criterion costs only its own weight.** Importance maps to high 3, medium 2, low 1. Required conditions carry no preference weight and are reported separately. Preferred criteria are normalised against the ones that could actually be evaluated, so a single missing item cannot swing the result beyond its own share. Criteria with no information are excluded from the denominator rather than counted as failures, unless the researcher explicitly opted into the stricter behaviour.

**Grading scales are never assumed, and McMaster's 12 point scale is the reference.** The 12 point, 4.0, 4.3, 9 point, and percentage scales are all first-class. Both the entered value and its scale are stored, and the source value is never overwritten. For comparison, `src/lib/gpa.ts` reads every scale onto a 12 point equivalent through McMaster's published bands (A+ 12 for 90 to 100 percent, A 11 for 85 to 89, A- 10 for 80 to 84, B+ 9 for 77 to 79, and so on). A GPA weight with no minimum is graded steeply on that equivalent, because in health and life sciences an 11 or 12 is common and is what supervisors look for: 11 and above counts as met, 10 as partly met, and anything lower earns very little. A minimum on one scale is checked against students on any other, and a grade within half a point of it counts as partly met. No language model is used to convert grades.

**A researcher without a project can still be matched.** Posting starts by asking whether there is a defined project. If not, `src/lib/future-opportunity.ts` writes a Future Research Opportunity from the researcher's profile: their research areas, biography, and what they look for in a student. It is an ordinary posting with `future_opportunity` set (matched, applied to, reviewed, and messaged the same way), with no deadline, and every place it appears says there is no fixed start date or guaranteed position. Duration does not count toward its match because no length has been decided.

**Requirements are disclosed before applying.** Every criterion a researcher sets, and its importance, appears on the public listing.

**Prior research is never a platform-wide requirement.** Nor is video, which is off by default and enabled per position. Where a researcher asks for one, they say whether it is required, and the student sends a Loom link, a YouTube link, or an uploaded file. All three play inside the review screen and none is analyzed or scored.

**Acceptance is one explicit action, and it is kept.** A researcher accepts a student from any open stage, with a confirmation and an optional note. The student is notified on the platform and by email and sees it on their application. `applications.accepted_at` and `accepted_by` are set once and stay set if the student later turns it down or the researcher withdraws it, so `/admin/acceptances` and its CSV can answer who was ever accepted, while `status` says where each one stands now. A student can decline, and a researcher can withdraw an acceptance made by mistake.

**Compensation is always visible** before a student begins an application.

**Records are archived, not destroyed.** Opportunities with applications are closed, unpublished, or archived rather than deleted, and status history is append-only.

---

## Accessibility and visual rules

Semantic HTML, keyboard reachable controls, visible focus outlines, labelled fields, live regions for status, and text labels alongside every colour-coded state. Motion respects `prefers-reduced-motion`. Dense researcher tables become readable cards on small screens rather than scrolling sideways.

---

## Known gaps

- Video responses are a Loom or YouTube link or an uploaded file, not recorded in the browser.
- Uploaded videos live on the Railway volume alongside resumes, because object storage is still a stub. Uploads stop with a clear message while less than 1 GB would remain free (`VIDEO_DISK_RESERVE_BYTES`), which at the 200 MB limit makes a 5 GB volume good for about 19 videos. Grow the volume in Railway as that fills up. Videos are kept with their applications; only a draft's video is deleted when it is replaced or the draft is discarded. A deploy during an upload can leave a partial file behind with no database row; nothing sweeps those yet.
- Object storage has an interface and per-purpose limits but only the local provider is implemented.
- The SMTP email provider is a stub. `console` and `resend` work.
- Waitlist to account invitations are stored and exportable, but the invite email is triggered manually rather than from an admin button.
- `scripts/e2e-video-acceptance.mjs` walks video responses and acceptance through a real browser on both sides. It accepts students and sends the matching email, so it refuses to run against production.
- The end to end suite in `scripts/run-e2e.sh` runs against `next dev` because the PGlite fallback cannot be shared across the production server's workers. Point `DATABASE_URL` at a real PostgreSQL instance to run it against `next start`.
- Faculty prefill keeps the platform's passwordless sign-in rather than adding a password, which the original note asked for. Adding password auth would mean a second credential store, a reset flow, and its own rate limiting, all to replace a six-digit code that already arrives at the same verified address. The claim flow is otherwise exactly as described: sign in, confirm, state your needs, done.
- The faculty importer reads a CSV. Scraping McMaster Experts and LinkedIn is not built; the expectation is that the list arrives as an export.
- Western grades are read through McMaster's 12 point bands, so an 80 to 84 percent average, an A at Western, counts as partly met on a GPA weight with no minimum. Setting an explicit minimum avoids that. Calibrating the weighting per university is the next step if Western researchers lean on it.
- `scripts/e2e.mjs` predates the defined-project question and the discipline-based research area picker on the posting form, so it stops at the posting step. `scripts/e2e-universities.mjs` covers posting through the current form.
- The weekly digest rides on the health check rather than a real scheduler. That is correct here and needs no setup, but it does mean a deployment that receives no traffic at all for a week sends nothing that week. Point the optional GitHub workflow at it if that ever matters.
- The duration backfill in migration 0008 reads the old free-text duration field. Anything it cannot read confidently is left unset rather than guessed at, so some existing listings will ask their owner for a duration the next time they are edited.
- No formal third-party accessibility audit has been carried out, and no compliance certification is claimed.

---

## Contact

hello@myresearchbridge.com
