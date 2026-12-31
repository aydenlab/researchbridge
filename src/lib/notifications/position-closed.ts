import { and, eq, inArray } from "drizzle-orm";
import { after } from "next/server";
import { applications, db, notifications, users } from "@/db";
import { sendPositionClosed } from "@/lib/email";
import { log } from "@/lib/log";

/** Email providers refuse bursts, and a popular position can have many applicants. */
const PAUSE_MS = 600;

/**
 * Tells students who are still waiting to hear that a position has closed. The
 * notice on the site is written now; the emails go out after the response, so
 * whoever closed it does not wait on them.
 */
export async function notifyPositionClosed(opportunityId: string, title: string): Promise<void> {
  const waiting = await db
    .select({ id: applications.id, studentId: applications.studentId, email: users.email })
    .from(applications)
    .innerJoin(users, eq(users.id, applications.studentId))
    .where(
      and(
        eq(applications.opportunityId, opportunityId),
        inArray(applications.status, ["submitted", "under_review", "shortlisted"]),
      ),
    );
  if (waiting.length === 0) return;

  await db.insert(notifications).values(
    waiting.map((application) => ({
      userId: application.studentId,
      type: "opportunity_closed",
      title: "A position you applied to has closed",
      body: `${title} is no longer taking new applications. Yours is still with the researcher.`,
      link: `/applications/${application.id}`,
    })),
  );

  after(async () => {
    for (const [index, application] of waiting.entries()) {
      if (index > 0) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      try {
        await sendPositionClosed(application.email, title, application.id);
      } catch (error) {
        log.error("position_closed_email_failed", { applicationId: application.id, error: String(error) });
      }
    }
  });
}
