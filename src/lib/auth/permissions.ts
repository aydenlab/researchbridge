import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { applications, db, opportunities, researcherProfiles } from "@/db";
import { isBootstrapAdmin } from "@/lib/env";
import { NotFoundError } from "@/lib/errors";
import { log } from "@/lib/log";
import { getSessionUser, type SessionUser } from "./session";

export type Role = "student" | "researcher" | "admin";

function deny(user: SessionUser | null, action: string): never {
  log.warn("authorization_denied", { action, userId: user?.id ?? null, role: user?.role ?? null });
  redirect("/forbidden");
}

export async function currentUser(): Promise<SessionUser | null> {
  return getSessionUser();
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/signin");
  return user;
}

/**
 * Every student and researcher works inside one university's portal. Most
 * accounts get theirs from their email domain at sign in; an address the
 * platform does not recognise, such as a hospital email, chooses it once
 * before anything else. Admins are not tied to a university.
 */
export function needsInstitution(user: SessionUser): boolean {
  return user.role !== "admin" && !user.institutionId;
}

export function requireInstitutionChosen(user: SessionUser): void {
  if (needsInstitution(user)) redirect("/onboarding/university");
}

export async function requireOnboardedUser(): Promise<SessionUser> {
  const user = await requireUser();
  requireInstitutionChosen(user);
  if (!user.role) redirect("/onboarding");
  if (!user.onboardingCompletedAt) {
    redirect(user.role === "researcher" ? "/onboarding/researcher" : "/onboarding/student");
  }
  return user;
}

export async function requireStudent(): Promise<SessionUser> {
  const user = await requireUser();
  requireInstitutionChosen(user);
  if (user.role !== "student") {
    if (!user.role) redirect("/onboarding");
    deny(user, "require_student");
  }
  if (!user.onboardingCompletedAt) redirect("/onboarding/student");
  return user;
}

export async function requireResearcher(): Promise<SessionUser> {
  const user = await requireUser();
  requireInstitutionChosen(user);
  if (user.role !== "researcher") {
    if (!user.role) redirect("/onboarding");
    deny(user, "require_researcher");
  }
  if (!user.onboardingCompletedAt) redirect("/onboarding/researcher");
  return user;
}

/**
 * A page that belongs to one side of the platform. Students browse researchers,
 * researchers browse students, and neither browses their own side. Admins get
 * through to both because moderation means looking at everything.
 */
export async function requireRoleOrAdmin(role: "student" | "researcher"): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role === "admin") return user;
  requireInstitutionChosen(user);
  if (user.role !== role) {
    if (!user.role) redirect("/onboarding");
    deny(user, `require_${role}`);
  }
  if (!user.onboardingCompletedAt) redirect(`/onboarding/${role}`);
  return user;
}

/**
 * Whether an account may put something in front of students. Verification is
 * what separates a claimed faculty account from a real one, so anything that
 * publishes has to ask, and the page-level redirect is not enough on its own:
 * a server action can be called directly, without ever loading the page that
 * guards it. Admins pass because moderating means acting on other people's
 * listings.
 */
export function isVerifiedResearcher(user: SessionUser): boolean {
  if (user.role === "admin") return true;
  return user.role === "researcher" && user.researcherVerification === "verified";
}

export const UNVERIFIED_RESEARCHER_MESSAGE =
  "Your researcher account is still being verified. You can keep drafting, but nothing goes live until that is approved.";

export async function requireVerifiedResearcher(): Promise<SessionUser> {
  const user = await requireResearcher();
  if (!isVerifiedResearcher(user)) deny(user, "require_verified_researcher");
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "admin") deny(user, "require_admin");
  return user;
}

/**
 * The mailbox that sends ResearchBridge mail also keeps a copy of every sign-in
 * code, so choosing it is limited to the owners named in ADMIN_EMAILS.
 */
export function canManageSending(user: SessionUser): boolean {
  return user.role === "admin" && isBootstrapAdmin(user.email);
}

export async function requireSendingManager(): Promise<SessionUser> {
  const user = await requireAdmin();
  if (!canManageSending(user)) deny(user, "require_sending_manager");
  return user;
}

/**
 * Admins see applications only in aggregate. These accounts, the people running
 * the pilot, may also open a submitted application and read it in full, apart
 * from researcher notes, which stay with the researcher who wrote them. They
 * must hold the admin role as well, so revoking admin revokes this.
 */
const APPLICATION_READER_EMAILS: ReadonlySet<string> = new Set(["ayden.hwang1@gmail.com"]);

export function canReadAllApplications(user: SessionUser): boolean {
  return user.role === "admin" && APPLICATION_READER_EMAILS.has(user.email.trim().toLowerCase());
}

export async function requireApplicationReader(): Promise<SessionUser> {
  const user = await requireUser();
  if (!canReadAllApplications(user)) deny(user, "read_all_applications");
  return user;
}

export async function canManageOpportunity(user: SessionUser, opportunityId: string): Promise<boolean> {
  if (user.role === "admin") return true;
  if (user.role !== "researcher") return false;
  const rows = await db
    .select({ id: opportunities.id })
    .from(opportunities)
    .where(and(eq(opportunities.id, opportunityId), eq(opportunities.researcherId, user.id)))
    .limit(1);
  return rows.length > 0;
}

export async function requireManagedOpportunity(opportunityId: string) {
  const user = await requireUser();
  const allowed = await canManageOpportunity(user, opportunityId);
  if (!allowed) deny(user, "manage_opportunity");
  const rows = await db.select().from(opportunities).where(eq(opportunities.id, opportunityId)).limit(1);
  const opportunity = rows[0];
  if (!opportunity) throw new NotFoundError("That opportunity could not be found.");
  return { user, opportunity };
}

export async function canViewApplication(user: SessionUser, applicationId: string): Promise<boolean> {
  if (user.role === "admin") return true;
  const rows = await db
    .select({ studentId: applications.studentId, researcherId: opportunities.researcherId })
    .from(applications)
    .innerJoin(opportunities, eq(opportunities.id, applications.opportunityId))
    .where(eq(applications.id, applicationId))
    .limit(1);
  const row = rows[0];
  if (!row) return false;
  if (user.role === "student") return row.studentId === user.id;
  if (user.role === "researcher") return row.researcherId === user.id;
  return false;
}

export async function requireViewableApplication(applicationId: string) {
  const user = await requireUser();
  const allowed = await canViewApplication(user, applicationId);
  if (!allowed) deny(user, "view_application");
  return user;
}

export async function researcherVerificationOf(userId: string) {
  const rows = await db
    .select({ status: researcherProfiles.verificationStatus })
    .from(researcherProfiles)
    .where(eq(researcherProfiles.userId, userId))
    .limit(1);
  return rows[0]?.status ?? null;
}

export { getSessionUser, type SessionUser };
