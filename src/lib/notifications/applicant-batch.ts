import { eq, sql } from "drizzle-orm";
import { db, researcherProfiles, users } from "@/db";
import { sendApplicantBatchNotice } from "@/lib/email";
import { log } from "@/lib/log";

/**
 * How many applications arrive before a researcher is emailed about them. Zero
 * means no batch email at all, leaving only the weekly summary.
 */
export const APPLICANT_EMAIL_OPTIONS = [
  { value: 1, label: "Every application" },
  { value: 5, label: "Every 5 applications" },
  { value: 10, label: "Every 10 applications" },
  { value: 25, label: "Every 25 applications" },
  { value: 0, label: "Weekly summary only" },
] as const;

export const DEFAULT_APPLICANT_EMAIL_EVERY = 10;

export function isApplicantEmailOption(value: number): boolean {
  return APPLICANT_EMAIL_OPTIONS.some((option) => option.value === value);
}

/**
 * Counts one submitted application towards the researcher's next email, across
 * all of their positions, and sends that email once enough have arrived.
 *
 * The row is locked while it is counted, so two students submitting at the same
 * moment cannot both trigger the email or both miss it. Anything short of a full
 * batch is still covered by the weekly digest.
 */
export async function countApplicantTowardsEmail(researcherId: string, latestTitle: string): Promise<boolean> {
  const due = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        every: researcherProfiles.applicantEmailEvery,
        waiting: researcherProfiles.applicantsSinceEmail,
        email: users.email,
      })
      .from(researcherProfiles)
      .innerJoin(users, eq(users.id, researcherProfiles.userId))
      .where(eq(researcherProfiles.userId, researcherId))
      .for("update", { of: researcherProfiles });
    if (!row || row.every === 0) return null;

    const waiting = row.waiting + 1;
    const reached = waiting >= row.every;
    await tx
      .update(researcherProfiles)
      .set({ applicantsSinceEmail: reached ? 0 : waiting })
      .where(eq(researcherProfiles.userId, researcherId));
    return reached ? { email: row.email, count: waiting } : null;
  });
  if (!due) return false;

  const delivery = await sendApplicantBatchNotice(due.email, due.count, latestTitle);
  if (!delivery.ok) {
    // Put the batch back so the next application tries again.
    await db
      .update(researcherProfiles)
      .set({ applicantsSinceEmail: sql`${researcherProfiles.applicantsSinceEmail} + ${due.count}` })
      .where(eq(researcherProfiles.userId, researcherId));
    log.warn("applicant_batch_email_requeued", { researcherId, count: due.count });
    return false;
  }
  return true;
}
