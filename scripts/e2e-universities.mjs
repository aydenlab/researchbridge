import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

/**
 * End to end checks for separate university portals, against a dev server
 * seeded with `db:seed` and then migration 0018 (which adds McMaster).
 *
 *   RB_BASE=http://localhost:3100 RB_DEV_LOG=<dev server log> node scripts/e2e-universities.mjs
 *
 * Verification codes are read from the dev server log, so EMAIL_PROVIDER must
 * be console. RB_SHOTS, when set, is a folder that receives screenshots.
 */
const BASE = process.env.RB_BASE ?? "http://localhost:3000";
const LOG = process.env.RB_DEV_LOG;
const SHOTS = process.env.RB_SHOTS;
const results = [];
const errors = [];
const run = Date.now().toString(36);

if (!LOG) throw new Error("Set RB_DEV_LOG to the dev server's log file.");
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

function step(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` :: ${detail}` : ""}`);
}

async function shot(page, name) {
  if (!SHOTS) return;
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false });
}

const browser = await chromium.launch();

async function fresh(viewport = { width: 1440, height: 960 }) {
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(90000);
  context.setDefaultNavigationTimeout(240000);
  context.on("page", (p) => {
    p.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
    p.on("response", (r) => {
      if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
    });
  });
  return context;
}

async function requestCode(page, email, entry = "/signin") {
  const before = fs.existsSync(LOG) ? fs.readFileSync(LOG, "utf8").length : 0;
  await page.goto(`${BASE}${entry}`, { waitUntil: "domcontentloaded" });
  await page.fill("#email", email);
  await page.click('form:has(#email) button[type="submit"]');
  await page.waitForSelector("#code", { timeout: 90000 });
  await page.waitForTimeout(900);
  const log = fs.readFileSync(LOG, "utf8").slice(before);
  const code = [...log.matchAll(/verification code is (\d{6})/g)].pop()?.[1];
  if (!code) throw new Error(`no code for ${email}`);
  return code;
}

async function enterCode(page, code) {
  await page.fill("#code", code);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/signin") && !url.pathname.startsWith("/signup"), {
      timeout: 90000,
    }),
    page.click('form:has(#code) button[type="submit"]'),
  ]);
  await page.waitForTimeout(600);
}

async function signIn(context, email, entry = "/signin") {
  const page = await context.newPage();
  await enterCode(page, await requestCode(page, email, entry));
  return page;
}

async function cardTitles(page) {
  return page.locator("article h3").allInnerTexts();
}

try {
  // ---------------------------------------------------------------- public
  const visitor = await (await fresh()).newPage();
  await visitor.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  const section = visitor.locator("#universities");
  step("landing page has a choose-your-university section", (await section.count()) === 1);
  const sectionText = await section.innerText();
  step(
    "the section lists McMaster and Western with their email domains",
    sectionText.includes("McMaster University") &&
      sectionText.includes("Western University") &&
      sectionText.includes("@mcmaster.ca") &&
      sectionText.includes("@uwo.ca"),
  );
  const badge = await visitor.locator("text=/Now open at/").first().innerText();
  step("the hero names the open universities", /McMaster/.test(badge) && /Western/.test(badge), badge);
  await section.scrollIntoViewIfNeeded();
  await visitor.waitForTimeout(800);
  await shot(visitor, "01-landing-universities");

  await visitor.goto(`${BASE}/universities`, { waitUntil: "domcontentloaded" });
  const cards = await visitor.locator("article h3").allInnerTexts();
  step("the universities page has a card per portal", cards.includes("Western University") && cards.includes("McMaster University"), cards.join(" | "));
  await shot(visitor, "02-universities");

  await visitor.goto(`${BASE}/universities/western`, { waitUntil: "domcontentloaded" });
  const westernHeading = await visitor.locator("h1").innerText();
  const westernBody = await visitor.locator("main").innerText();
  step("Western has its own page", westernHeading.includes("Western University"), westernHeading);
  step("Western's page lists its open positions", /\b([2-9]|\d{2,}) open positions at Western/.test(westernBody));
  await shot(visitor, "03-western-page");

  const missing = await visitor.goto(`${BASE}/universities/nowhere`, { waitUntil: "domcontentloaded" });
  step("an unknown university is a not-found page", missing?.status() === 404, String(missing?.status()));

  await visitor.goto(`${BASE}/opportunities?university=western`, { waitUntil: "domcontentloaded" });
  const publicWestern = await cardTitles(visitor);
  const labelled = await visitor.locator("article", { hasText: "Western University" }).count();
  step("the public listing narrows to Western", publicWestern.length >= 2 && publicWestern.some((t) => /Sleep and Memory/.test(t)), publicWestern.join(" | "));
  step("each card in the public listing names its university", labelled === publicWestern.length);
  await shot(visitor, "04-public-listing-western");

  await visitor.goto(`${BASE}/opportunities`, { waitUntil: "domcontentloaded" });
  const allPublic = await cardTitles(visitor);
  step("the unfiltered public listing spans universities", allPublic.length > 2, `${allPublic.length} cards`);
  // Titles that belong to the original portal, for checking Western never sees them.
  const homeOnly = new Set(
    await visitor.locator("article", { hasText: "Example University" }).locator("h3").allInnerTexts(),
  );

  await visitor.goto(`${BASE}/signup?university=western`, { waitUntil: "domcontentloaded" });
  const placeholder = await visitor.getAttribute("#email", "placeholder");
  const signupText = await visitor.locator("main, body").first().innerText();
  step("sign up from Western's page asks for a Western address", placeholder === "name@uwo.ca" && signupText.includes("Western University"), placeholder ?? "");
  await shot(visitor, "05-signup-western");

  // ------------------------------------------------- Western student (seeded)
  const westernStudentCtx = await fresh();
  const westernStudent = await signIn(westernStudentCtx, "jnguyen@uwo.ca");
  step("a Western student lands on the dashboard", westernStudent.url().includes("/dashboard"), westernStudent.url());
  const pill = await westernStudent.locator("header").first().innerText();
  step("the header says which portal they are in", pill.includes("Western"));
  await shot(westernStudent, "06-western-student-dashboard");

  await westernStudent.goto(`${BASE}/opportunities`, { waitUntil: "domcontentloaded" });
  const westernTitles = await cardTitles(westernStudent);
  const westernH1 = await westernStudent.locator("h1").innerText();
  step(
    "a Western student only sees Western positions",
    westernTitles.length >= 2 && westernTitles.some((t) => /Sleep and Memory/.test(t)) && !westernTitles.some((t) => homeOnly.has(t)),
    westernTitles.join(" | "),
  );
  step("the listing is titled with their university", westernH1.includes("Western University"), westernH1);
  await shot(westernStudent, "07-western-student-listing");

  await westernStudent.goto(`${BASE}/directory/researchers`, { waitUntil: "domcontentloaded" });
  const directory = await westernStudent.locator("main").innerText();
  step("a Western student's researcher directory is Western only", directory.includes("Whitford") && directory.includes("Osei") && !directory.includes("Okonjo"));

  // A McMaster-side posting, opened by URL, is visible but not actionable.
  await visitor.goto(`${BASE}/opportunities`, { waitUntil: "domcontentloaded" });
  const foreignHref = await visitor
    .locator("article", { hasText: "Example University" })
    .first()
    .locator("h3 a")
    .getAttribute("href");
  await westernStudent.goto(BASE + foreignHref, { waitUntil: "domcontentloaded" });
  const foreignApply = await westernStudent.locator('button:has-text("Apply to this project"), button:has-text("Express interest")').count();
  const foreignNotice = await westernStudent.locator("text=/has its own portal/").count();
  step("another university's posting cannot be applied to", foreignApply === 0 && foreignNotice > 0, foreignHref ?? "");
  await shot(westernStudent, "08-foreign-posting-notice");

  // Apply to a Western position, all the way through submission.
  await westernStudent.goto(`${BASE}/opportunities`, { waitUntil: "domcontentloaded" });
  const sleepHref = await westernStudent.locator("article", { hasText: "Sleep and Memory" }).locator("h3 a").getAttribute("href");
  const westernHrefs = await westernStudent.locator("article h3 a").evaluateAll((links) => links.map((a) => a.getAttribute("href")));
  // A repeat run has already applied to some of these, so take one still open to this student.
  let applyHref = null;
  for (const href of [sleepHref, ...westernHrefs.filter((entry) => entry !== sleepHref)]) {
    await westernStudent.goto(BASE + href, { waitUntil: "domcontentloaded" });
    if ((await westernStudent.locator('button:has-text("Apply to this project")').count()) > 0) {
      applyHref = href;
      break;
    }
  }
  if (!applyHref) throw new Error("no Western posting left for this student to apply to; reseed the database");
  const shownUniversity = await westernStudent.locator("text=Western University").count();
  step("a posting page names its university", shownUniversity > 0);
  await Promise.all([
    westernStudent.waitForURL(/\/applications\/.*\/edit/, { timeout: 90000 }),
    westernStudent.click('button:has-text("Apply to this project")'),
  ]);
  step("a Western student can start a Western application", westernStudent.url().includes("/edit"), westernStudent.url());
  const textareas = westernStudent.locator('form textarea[name^="q_"]');
  for (let i = 0; i < (await textareas.count()); i += 1) {
    await textareas.nth(i).fill(
      "I want to learn how sleep recordings are scored before drawing any conclusion from them, and this lab trains students on exactly that before they work on their own question.",
    );
  }
  if ((await westernStudent.locator("#applicationResume").count()) > 0) {
    await westernStudent.setInputFiles("#applicationResume", {
      name: "western-resume.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 minimal fixture used only by the end to end suite. %%EOF"),
    });
    await westernStudent.click('button:has-text("Upload resume")');
    await westernStudent.waitForSelector("text=Resume attached", { timeout: 90000 });
  }
  await westernStudent.waitForTimeout(1500);
  await Promise.all([
    westernStudent.waitForURL(/\/applications\/[^/]+\?submitted=1/, { timeout: 90000 }),
    westernStudent.click('button:has-text("Submit application")'),
  ]);
  step("a Western student can submit a Western application", (await westernStudent.locator("text=Application submitted").count()) > 0);

  // ----------------------------------------------- Western researcher (seeded)
  const westernResearcherCtx = await fresh();
  const westernResearcher = await signIn(westernResearcherCtx, "whitfordl@uwo.ca");
  step("a Western researcher lands on the researcher home", westernResearcher.url().includes("/researcher"), westernResearcher.url());
  await westernResearcher.goto(`${BASE}/directory/students`, { waitUntil: "domcontentloaded" });
  const students = await westernResearcher.locator("main").innerText();
  step("a Western researcher only finds Western students", students.includes("Jordan") && students.includes("Anika") && !students.includes("Keira"));
  await shot(westernResearcher, "09-western-researcher-students");

  await westernResearcher.goto(`${BASE}/researcher/applicants`, { waitUntil: "domcontentloaded" });
  const applicants = await westernResearcher.locator("main").innerText();
  step("the Western researcher receives the Western application", applicants.includes("Jordan"));
  await shot(westernResearcher, "10-western-researcher-applicants");

  // Posting through the real one-page form puts the position in Western's portal.
  const postingTitle = `Western Imaging Assistant ${run}`;
  await westernResearcher.goto(`${BASE}/researcher/opportunities/new?project=defined`, { waitUntil: "networkidle" });
  // Research areas only render once a discipline is chosen, and a click that
  // lands before the page hydrates does nothing, so retry until they appear.
  const areas = westernResearcher.locator('input[name="researchFieldId"]:not([value="other"])');
  const discipline = westernResearcher.locator('input[name="disciplines"]').first();
  for (let attempt = 0; attempt < 5 && (await areas.count()) === 0; attempt += 1) {
    if (await discipline.isChecked()) await discipline.uncheck({ force: true });
    await discipline.check({ force: true });
    await westernResearcher.waitForTimeout(2500);
  }
  await westernResearcher.fill("#title", postingTitle);
  await westernResearcher.fill("#summary", "Help preprocess and quality-check hippocampal imaging data for a sleep study.");
  if (!(await westernResearcher.inputValue("#department"))) {
    await westernResearcher.fill("#department", "Department of Physiology and Pharmacology");
  }
  await westernResearcher.fill("#deadline", new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10));
  await areas.first().check({ force: true });
  await westernResearcher.locator('input[name="preferredDurations"]').first().check({ force: true });
  await westernResearcher.locator('input[name="compensation"]').first().check({ force: true });
  await westernResearcher.locator('input[name="locationMode"]').first().check({ force: true });
  await Promise.all([
    westernResearcher.waitForURL(/\/opportunities\/[^/?]+$/, { timeout: 90000 }),
    westernResearcher.click('button[type="submit"]:has-text("Post opportunity")'),
  ]);
  const posted = await westernResearcher.locator("main").innerText();
  step("a Western researcher can post a position", posted.includes(postingTitle) && posted.includes("Western University"), westernResearcher.url());

  await westernStudent.goto(`${BASE}/opportunities`, { waitUntil: "domcontentloaded" });
  step("the new posting reaches Western students", (await cardTitles(westernStudent)).includes(postingTitle));

  // ------------------------------------- the original portal, unchanged
  const homeStudentCtx = await fresh();
  const homeStudent = await signIn(homeStudentCtx, "obrienk@example.edu");
  await homeStudent.goto(`${BASE}/opportunities`, { waitUntil: "domcontentloaded" });
  const homeTitles = await cardTitles(homeStudent);
  step(
    "the original portal still lists its own positions and none of Western's",
    homeTitles.length > 0 && !homeTitles.some((t) => /Sleep and Memory|Older Adults|Western Imaging/.test(t)),
    `${homeTitles.length} cards`,
  );
  await homeStudent.goto(`${BASE}/directory/researchers`, { waitUntil: "domcontentloaded" });
  const homeDirectory = await homeStudent.locator("main").innerText();
  step("the original portal's directory has no Western researchers", homeDirectory.includes("Okonjo") && !homeDirectory.includes("Whitford"));
  await homeStudent.goto(BASE + sleepHref, { waitUntil: "domcontentloaded" });
  step("a Western posting cannot be applied to from the original portal", (await homeStudent.locator('button:has-text("Apply to this project")').count()) === 0);

  // ------------------------------------------------------- new sign ups
  const mcmasterCtx = await fresh();
  const mcmasterPage = await mcmasterCtx.newPage();
  const mcmasterCode = await requestCode(mcmasterPage, `new.student.${run}@mcmaster.ca`, "/signup?university=mcmaster");
  const portalLine = await mcmasterPage.locator("text=/signing in to the/").innerText();
  step("the code screen names the McMaster portal", portalLine.includes("McMaster University"), portalLine);
  await enterCode(mcmasterPage, mcmasterCode);
  step("a new McMaster student goes straight into the student profile", mcmasterPage.url().includes("/onboarding/student"), mcmasterPage.url());
  step("the new McMaster account is in the McMaster portal", (await mcmasterPage.locator("header").first().innerText()).includes("McMaster"));

  const westernProfCtx = await fresh();
  const westernProf = await signIn(westernProfCtx, `new.prof.${run}@uwo.ca`);
  step("a new Western researcher chooses a role next", westernProf.url().endsWith("/onboarding"), westernProf.url());
  await westernProf.check("#role-researcher");
  await Promise.all([westernProf.waitForURL(/\/onboarding\/researcher/), westernProf.click('button:has-text("Continue")')]);
  step("a new Western researcher reaches researcher onboarding", westernProf.url().includes("/onboarding/researcher"));
  step("the new researcher is in the Western portal", (await westernProf.locator("header").first().innerText()).includes("Western"));

  const hospitalCtx = await fresh();
  const hospital = await signIn(hospitalCtx, `dr.${run}@hospital-example.ca`);
  await hospital.waitForURL(/\/onboarding\/university/, { timeout: 30000 }).catch(() => {});
  step("an unrecognised address is asked for its university first", hospital.url().includes("/onboarding/university"), hospital.url());
  await shot(hospital, "11-choose-university");
  const westernOption = hospital.locator("label", { hasText: "Western University" }).locator('input[type="radio"]');
  await westernOption.check();
  await Promise.all([hospital.waitForURL((url) => url.pathname === "/onboarding"), hospital.click('button:has-text("Continue")')]);
  step("after choosing, the role choice follows", hospital.url().endsWith("/onboarding"), hospital.url());
  await hospital.goto(`${BASE}/onboarding/university`, { waitUntil: "domcontentloaded" });
  step("the university cannot be chosen twice", !hospital.url().includes("/onboarding/university"), hospital.url());

  // ---------------------------------------------------------------- admin
  const adminCtx = await fresh();
  const admin = await signIn(adminCtx, "admin@myresearchbridge.com");
  const overview = await admin.locator("main").innerText();
  step("the admin overview breaks the pilot down by university", overview.includes("By university") && overview.includes("Western University") && overview.includes("McMaster University"));
  await shot(admin, "12-admin-overview");
  await admin.goto(`${BASE}/admin/users?university=western`, { waitUntil: "domcontentloaded" });
  const westernUsers = await admin.locator("main").innerText();
  step("admins can list one university's accounts", westernUsers.includes("jnguyen@uwo.ca") && !westernUsers.includes("obrienk@example.edu"));
  await shot(admin, "13-admin-users-western");
  await admin.goto(`${BASE}/admin/opportunities?university=western`, { waitUntil: "domcontentloaded" });
  const westernListings = await admin.locator("main").innerText();
  step("admins can list one university's postings", westernListings.includes("Sleep and Memory") && !westernListings.includes("Cardiovascular"));
  await admin.goto(`${BASE}/opportunities`, { waitUntil: "domcontentloaded" });
  const adminTitles = await cardTitles(admin);
  step("admins browse every university", adminTitles.some((t) => /Sleep and Memory/.test(t)) && adminTitles.length > 2);

  // ------------------------------------------------------- phone width
  const phone = await (await fresh({ width: 390, height: 844 })).newPage();
  await phone.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await phone.locator("#universities").scrollIntoViewIfNeeded();
  await phone.waitForTimeout(800);
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  step("the landing page fits a phone without sideways scroll", overflow <= 1, `${overflow}px`);
  await shot(phone, "14-phone-universities");
} catch (error) {
  step("suite ran to completion", false, String(error).slice(0, 300));
} finally {
  await browser.close();
}

const unique = [...new Set(errors)];
step("no server errors or page exceptions", unique.length === 0, unique.slice(0, 5).join(" | "));

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length > 0 ? 1 : 0);
