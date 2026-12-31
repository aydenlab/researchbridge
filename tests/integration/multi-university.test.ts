import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  applications,
  db,
  institutionEmailDomains,
  institutionFaculties,
  institutions,
  opportunities,
  researcherProfiles,
  savedOpportunities,
  users,
} from "@/db";
import { resolveInstitutionForEmail } from "@/lib/auth/codes";
import type { SessionUser } from "@/lib/auth/session";
import { applyFacultyImport } from "@/lib/faculty/import";
import { GRADE_SCALES, institutionGradeScale, minimumGradeConfig } from "@/lib/gpa";
import { inPortal, listPortalInstitutions, portalScope } from "@/lib/institutions";
import { searchResearchers, searchStudents } from "@/lib/queries/directory";
import { canMessage } from "@/lib/queries/messages";
import { searchOpportunities } from "@/lib/queries/opportunities";
import { recommendOpportunities } from "@/lib/queries/recommendations";
import { loadStudentProfile } from "@/lib/queries/student";
import { suggestedPeopleIds } from "@/lib/queries/social";
import { createInstitution, createOpportunity, createResearcher, createStudent, ensureInstitution } from "../fixtures";

/**
 * Each university is its own portal on one deployment. These tests hold the
 * line between two of them: what is listed, who can be found, who can be
 * written to, and what the server actions accept when called directly.
 */
let signedIn: SessionUser | null = null;

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    const error = new Error(`REDIRECT:${url}`);
    (error as { digest?: string }).digest = `NEXT_REDIRECT;${url}`;
    throw error;
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

vi.mock("@/lib/auth/permissions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/permissions")>();
  const current = () => {
    if (!signedIn) throw new Error("nobody signed in");
    return signedIn;
  };
  return {
    ...actual,
    requireUser: async () => current(),
    requireStudent: async () => current(),
  };
});

const { startApplicationAction, toggleSavedAction } = await import("@/app/(app)/opportunities/actions");
const { chooseInstitutionAction } = await import("@/app/(app)/onboarding/university/actions");

function session(
  user: { id: string; email: string; institutionId: string | null },
  role: SessionUser["role"],
): SessionUser {
  return {
    id: user.id,
    email: user.email,
    role,
    accountStatus: "active",
    institutionId: user.institutionId,
    institutionName: null,
    institutionShortName: null,
    institutionSlug: null,
    emailVerifiedAt: new Date(),
    onboardingCompletedAt: new Date(),
    displayName: "Test User",
    researcherVerification: role === "researcher" ? "verified" : null,
    photoFileId: null,
  };
}

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

async function redirectOf(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    const match = String((error as Error).message).match(/^REDIRECT:(.*)$/);
    if (!match) throw error;
    return match[1];
  }
}

/** Two portals, each with a researcher, a student, and a published position. */
async function twoPortals() {
  const homeId = await ensureInstitution();
  const other = await createInstitution({ name: "Other Portal University" });
  const home = {
    institutionId: homeId,
    researcher: await createResearcher(true),
    student: await createStudent(),
  };
  const away = {
    institutionId: other.id,
    slug: other.slug,
    researcher: await createResearcher(true, { institutionId: other.id, domain: other.domain }),
    student: await createStudent({}, { institutionId: other.id, domain: other.domain }),
  };
  const homePosting = await createOpportunity(home.researcher.id, { title: `Home posting ${randomUUID().slice(0, 6)}` });
  const awayPosting = await createOpportunity(away.researcher.id, { title: `Away posting ${randomUUID().slice(0, 6)}` });
  return { home, away, homePosting, awayPosting };
}

beforeEach(() => {
  signedIn = null;
});

describe("the universities the migration opens", () => {
  it("opens McMaster and Western as separate portals with their own email domains", async () => {
    const mcmaster = await resolveInstitutionForEmail("someone@mcmaster.ca");
    const western = await resolveInstitutionForEmail("someone@uwo.ca");
    expect(mcmaster?.name).toBe("McMaster University");
    expect(western?.name).toBe("Western University");
    expect(mcmaster?.id).not.toBe(western?.id);
  });

  it("places Western's affiliated colleges in Western's portal", async () => {
    const western = await resolveInstitutionForEmail("someone@uwo.ca");
    expect((await resolveInstitutionForEmail("someone@kings.uwo.ca"))?.id).toBe(western?.id);
    expect((await resolveInstitutionForEmail("someone@huron.uwo.ca"))?.id).toBe(western?.id);
  });

  it("does not place an address it does not recognise", async () => {
    expect(await resolveInstitutionForEmail("someone@gmail.com")).toBeNull();
    expect(await resolveInstitutionForEmail("someone@notuwo.ca")).toBeNull();
  });

  it("grades McMaster on 12 points and Western in percentages", async () => {
    const [mcmaster] = await db.select().from(institutions).where(eq(institutions.slug, "mcmaster"));
    const [western] = await db.select().from(institutions).where(eq(institutions.slug, "western"));
    expect(institutionGradeScale(mcmaster).id).toBe("institution_12");
    expect(institutionGradeScale(western).id).toBe("percentage");
  });

  it("gives Western its faculty list", async () => {
    const western = await resolveInstitutionForEmail("someone@uwo.ca");
    const faculties = await db.select().from(institutionFaculties).where(eq(institutionFaculties.institutionId, western!.id));
    expect(faculties.map((row) => row.name)).toContain("Schulich School of Medicine & Dentistry");
  });

  it("files accounts and postings that predate the portals under McMaster, and leaves admins unassigned", async () => {
    const tag = randomUUID().slice(0, 8);
    const [legacyResearcher] = await db
      .insert(users)
      .values({ email: `doctor-${tag}@hospital.example`, role: "researcher", accountStatus: "active" })
      .returning();
    await db.insert(researcherProfiles).values({ userId: legacyResearcher.id, firstName: "Legacy", lastName: "Researcher" });
    const [legacyStudent] = await db
      .insert(users)
      .values({ email: `student-${tag}@gmail.com`, role: "student", accountStatus: "active" })
      .returning();
    const [earlyWestern] = await db
      .insert(users)
      .values({ email: `early-${tag}@uwo.ca`, role: "student", accountStatus: "active" })
      .returning();
    const [undecided] = await db.insert(users).values({ email: `undecided-${tag}@gmail.com`, accountStatus: "active" }).returning();
    const [admin] = await db
      .insert(users)
      .values({ email: `admin-${tag}@gmail.com`, role: "admin", accountStatus: "active" })
      .returning();
    const [posting] = await db
      .insert(opportunities)
      .values({ researcherId: legacyResearcher.id, title: "Legacy", slug: `legacy-${tag}`, summary: "x", status: "published" })
      .returning();

    // The migration is idempotent, so running it again is what a deploy does.
    const sqlText = fs.readFileSync(path.join(process.cwd(), "drizzle", "0018_multi_university.sql"), "utf8");
    for (const statement of sqlText.split("--> statement-breakpoint")) {
      if (statement.trim()) await db.execute(sql.raw(statement));
    }

    const mcmaster = await resolveInstitutionForEmail("x@mcmaster.ca");
    const western = await resolveInstitutionForEmail("x@uwo.ca");
    const institutionOf = async (id: string) =>
      (await db.select({ institutionId: users.institutionId }).from(users).where(eq(users.id, id)))[0].institutionId;

    expect(await institutionOf(legacyResearcher.id)).toBe(mcmaster!.id);
    expect(await institutionOf(legacyStudent.id)).toBe(mcmaster!.id);
    expect(await institutionOf(earlyWestern.id)).toBe(western!.id);
    expect(await institutionOf(undecided.id)).toBeNull();
    expect(await institutionOf(admin.id)).toBeNull();
    const [after] = await db.select().from(opportunities).where(eq(opportunities.id, posting.id));
    expect(after.institutionId).toBe(mcmaster!.id);

    // And the second run created nothing new.
    const domains = await db.select().from(institutionEmailDomains).where(eq(institutionEmailDomains.domain, "uwo.ca"));
    expect(domains).toHaveLength(1);
  });
});

describe("what each portal lists", () => {
  it("lists only the viewer's own university's positions", async () => {
    const { home, away, homePosting, awayPosting } = await twoPortals();

    const homeIds = (await searchOpportunities({ institutionId: home.institutionId, perPage: 100 })).items.map((item) => item.id);
    const awayIds = (await searchOpportunities({ institutionId: away.institutionId, perPage: 100 })).items.map((item) => item.id);

    expect(homeIds).toContain(homePosting.id);
    expect(homeIds).not.toContain(awayPosting.id);
    expect(awayIds).toEqual([awayPosting.id]);
  });

  it("lists every university for an admin or a signed-out visitor, and names each one", async () => {
    const { homePosting, awayPosting } = await twoPortals();
    const { items } = await searchOpportunities({ perPage: 100 });
    const ids = items.map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining([homePosting.id, awayPosting.id]));
    expect(items.find((item) => item.id === awayPosting.id)?.institutionName).toBe("Other Portal University");
  });

  it("lets a visitor narrow the public listing to one university", async () => {
    const { away, homePosting, awayPosting } = await twoPortals();
    const ids = (await searchOpportunities({ universities: [away.slug], perPage: 100 })).items.map((item) => item.id);
    expect(ids).toEqual([awayPosting.id]);
    expect(ids).not.toContain(homePosting.id);
  });

  it("lists nothing for a signed-in account with no university", async () => {
    await twoPortals();
    const { total } = await searchOpportunities({ institutionId: null, perPage: 100 });
    expect(total).toBe(0);
  });

  it("recommends only positions at the student's university", async () => {
    const { home, homePosting, awayPosting } = await twoPortals();
    const bundle = await loadStudentProfile(home.student.id);
    const recommendations = await recommendOpportunities(bundle!, { limit: 50, institutionId: home.institutionId });
    const ids = recommendations.map((entry) => entry.item.id);
    expect(ids).not.toContain(awayPosting.id);
    // The home posting may or may not score as a match, but nothing foreign ever does.
    expect(ids.every((id) => id !== awayPosting.id)).toBe(true);
    expect(homePosting.institutionId).toBe(home.institutionId);
  });

  it("counts open positions per university for the public pages", async () => {
    const { away } = await twoPortals();
    const portals = await listPortalInstitutions();
    const other = portals.find((portal) => portal.id === away.institutionId);
    expect(other?.openPositions).toBe(1);
    expect(other?.domains[0]).toMatch(/^second-/);
    const western = portals.find((portal) => portal.slug === "western");
    expect(western?.domains[0]).toBe("uwo.ca");
  });

  it("keeps an inactive university out of the public list", async () => {
    const closed = await createInstitution({ name: "Closed University", active: false });
    const portals = await listPortalInstitutions();
    expect(portals.map((portal) => portal.id)).not.toContain(closed.id);
  });
});

describe("who each portal can find and write to", () => {
  it("shows researchers only the students at their own university", async () => {
    const { home, away } = await twoPortals();
    const ids = (await searchStudents({ institutionId: home.institutionId, perPage: 200 })).items.map((row) => row.id);
    expect(ids).toContain(home.student.id);
    expect(ids).not.toContain(away.student.id);
  });

  it("shows students only the researchers at their own university", async () => {
    const { home, away } = await twoPortals();
    const ids = (await searchResearchers({ institutionId: away.institutionId, perPage: 200 })).items.map((row) => row.id);
    expect(ids).toContain(away.researcher.id);
    expect(ids).not.toContain(home.researcher.id);
  });

  it("refuses a message across universities, and allows one inside a university", async () => {
    const { home, away } = await twoPortals();
    const across = await canMessage({ id: home.researcher.id, role: "researcher", institutionId: home.institutionId }, away.student.id);
    expect(across.allowed).toBe(false);
    if (!across.allowed) expect(across.reason).toMatch(/another university/);

    const inside = await canMessage({ id: away.researcher.id, role: "researcher", institutionId: away.institutionId }, away.student.id);
    expect(inside.allowed).toBe(true);
  });

  it("suggests people to follow only from the viewer's own university", async () => {
    const { home, away } = await twoPortals();
    const suggested = await suggestedPeopleIds({ id: away.student.id, role: "student", institutionId: away.institutionId }, 200);
    expect(suggested).toContain(away.researcher.id);
    expect(suggested).not.toContain(home.researcher.id);
  });
});

describe("what the server accepts across universities", () => {
  it("refuses an application to another university's position", async () => {
    const { away, homePosting } = await twoPortals();
    signedIn = session(away.student, "student");

    const result = await startApplicationAction(null, form({ opportunityId: homePosting.id }));
    expect(result).toMatchObject({ ok: false });
    const rows = await db
      .select()
      .from(applications)
      .where(and(eq(applications.studentId, away.student.id), eq(applications.opportunityId, homePosting.id)));
    expect(rows).toHaveLength(0);
  });

  it("opens an application at the student's own university", async () => {
    const { away, awayPosting } = await twoPortals();
    signedIn = session(away.student, "student");

    const destination = await redirectOf(startApplicationAction(null, form({ opportunityId: awayPosting.id })));
    expect(destination).toMatch(/^\/applications\/.+\/edit$/);
  });

  it("refuses to save another university's position", async () => {
    const { home, awayPosting } = await twoPortals();
    signedIn = session(home.student, "student");

    const result = await toggleSavedAction(null, form({ opportunityId: awayPosting.id, slug: awayPosting.slug }));
    expect(result).toMatchObject({ ok: false });
    const saved = await db.select().from(savedOpportunities).where(eq(savedOpportunities.studentId, home.student.id));
    expect(saved).toHaveLength(0);
  });
});

describe("choosing a university when the email does not say", () => {
  it("files the account under the chosen university once", async () => {
    const other = await createInstitution({ name: "Chosen University" });
    const [account] = await db
      .insert(users)
      .values({ email: `pi-${randomUUID().slice(0, 8)}@hospital.example`, accountStatus: "active" })
      .returning();
    signedIn = session(account, null);

    const destination = await redirectOf(chooseInstitutionAction(null, form({ institutionId: other.id })));
    expect(destination).toBe("/onboarding");
    const [after] = await db.select().from(users).where(eq(users.id, account.id));
    expect(after.institutionId).toBe(other.id);
  });

  it("never moves an account that already has a university", async () => {
    const other = await createInstitution();
    const student = await createStudent();
    signedIn = session(student, "student");

    const destination = await redirectOf(chooseInstitutionAction(null, form({ institutionId: other.id })));
    expect(destination).toBe("/onboarding");
    const [after] = await db.select().from(users).where(eq(users.id, student.id));
    expect(after.institutionId).toBe(student.institutionId);
  });

  it("refuses a university that is not open", async () => {
    const closed = await createInstitution({ active: false });
    const [account] = await db
      .insert(users)
      .values({ email: `pi-${randomUUID().slice(0, 8)}@hospital.example`, accountStatus: "active" })
      .returning();
    signedIn = session(account, null);

    const result = await chooseInstitutionAction(null, form({ institutionId: closed.id }));
    expect(result).toMatchObject({ ok: false });
  });
});

describe("portal rules", () => {
  it("scopes students and researchers to their university, and nobody else", () => {
    expect(portalScope(null)).toBeUndefined();
    expect(portalScope({ role: "admin", institutionId: null })).toBeUndefined();
    expect(portalScope({ role: "student", institutionId: "a" })).toBe("a");
    expect(portalScope({ role: "researcher", institutionId: null })).toBeNull();
  });

  it("lets an account act only inside its own portal", () => {
    expect(inPortal({ role: "student", institutionId: "a" }, "a")).toBe(true);
    expect(inPortal({ role: "student", institutionId: "a" }, "b")).toBe(false);
    expect(inPortal({ role: "student", institutionId: null }, null)).toBe(false);
    expect(inPortal({ role: "admin", institutionId: null }, "b")).toBe(true);
  });

  it("stores a McMaster minimum on 12 points exactly as before, and a Western one as a percentage", () => {
    expect(minimumGradeConfig(GRADE_SCALES[0], 9)).toEqual({ minValue: 9, metricType: "institution_scale", scaleMax: 12 });
    expect(minimumGradeConfig(institutionGradeScale({ gpaScaleName: "percentage", gpaScaleMax: "100" }), 80)).toEqual({
      minValue: 80,
      metricType: "percentage",
      scaleMax: null,
    });
    expect(institutionGradeScale(null).id).toBe("institution_12");
    expect(institutionGradeScale({ gpaScaleName: "4.0 scale", gpaScaleMax: "4" }).id).toBe("gpa_4");
  });
});

describe("importing a faculty list into a university", () => {
  it("files every imported professor under the chosen university", async () => {
    const other = await createInstitution({ name: "Import University" });
    const email = `prof-${randomUUID().slice(0, 8)}@hospital.example`;
    const result = await applyFacultyImport(`email,first name,last name\n${email},Ada,Lovelace`, {
      source: "test_list",
      institutionId: other.id,
    });
    expect(result.created).toBe(1);
    const [row] = await db.select().from(users).where(eq(users.email, email));
    expect(row.institutionId).toBe(other.id);
  });

  it("keeps a professor's university when a later import cannot place them", async () => {
    const other = await createInstitution();
    const email = `prof-${randomUUID().slice(0, 8)}@hospital.example`;
    await applyFacultyImport(`email,first name,last name\n${email},Grace,Hopper`, { source: "test_list", institutionId: other.id });
    await applyFacultyImport(`email,first name,last name\n${email},Grace,Hopper`, { source: "test_list" });
    const [row] = await db.select().from(users).where(eq(users.email, email));
    expect(row.institutionId).toBe(other.id);
  });
});
