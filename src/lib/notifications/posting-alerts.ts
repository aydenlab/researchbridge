import crypto from "node:crypto";
import { and, eq, gte, inArray, isNull, lte, max, or } from "drizzle-orm";
import { db, institutions, notifications, opportunities, researcherProfiles, studentProfiles, users } from "@/db";
import { sendNewPositions } from "@/lib/email";
import { env } from "@/lib/env";
import { localDay } from "@/lib/format";
import { log } from "@/lib/log";

const HOUR_MS = 60 * 60 * 1000;
/** Time for a researcher to correct or withdraw a position before anyone is emailed. */
const SETTLE_MS = HOUR_MS;
/** Several positions in a day become one email. */
const MIN_GAP_MS = 20 * HOUR_MS;
/** Turning alerts on for a university must not announce its old postings. */
const MAX_AGE_MS = 7 * 24 * HOUR_MS;
/** Email providers refuse bursts. */
const PAUSE_MS = 600;

function signature(userId: string): string {
  return crypto.createHmac("sha256", env.SESSION_SECRET).update(`posting-emails:${userId}`).digest("base64url");
}

/** Works without signing in, because a student who never came back still has to be able to stop these. */
export function postingEmailsUrl(userId: string): string {
  return `${env.APP_URL.replace(/\/$/, "")}/email-preferences?student=${userId}&key=${signature(userId)}`;
}

export function validPostingEmailsKey(userId: string, key: string): boolean {
  const expected = Buffer.from(signature(userId));
  const given = Buffer.from(key);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

/**
 * Emails students about new positions, at universities marked as still building
 * faculty. Postings are claimed before anything is sent, so two processes
 * running at once cannot email a student twice about the same one.
 */
export async function sendPostingAlerts(options: { now?: Date; pauseMs?: number } = {}): Promise<{ sent: number }> {
  const now = options.now ?? new Date();
  const pauseMs = options.pauseMs ?? PAUSE_MS;
  let sent = 0;

  const universities = await db
    .select({ id: institutions.id, name: institutions.name })
    .from(institutions)
    .where(and(eq(institutions.active, true), eq(institutions.buildingFaculty, true)));

  for (const university of universities) {
    const [{ last }] = await db
      .select({ last: max(opportunities.studentsAlertedAt) })
      .from(opportunities)
      .where(eq(opportunities.institutionId, university.id));
    if (last && now.getTime() - last.getTime() < MIN_GAP_MS) continue;

    const claimed = await db
      .update(opportunities)
      .set({ studentsAlertedAt: now })
      .where(
        and(
          eq(opportunities.institutionId, university.id),
          eq(opportunities.status, "published"),
          isNull(opportunities.studentsAlertedAt),
          lte(opportunities.publishedAt, new Date(now.getTime() - SETTLE_MS)),
          gte(opportunities.publishedAt, new Date(now.getTime() - MAX_AGE_MS)),
          or(isNull(opportunities.deadline), gte(opportunities.deadline, localDay(now))),
        ),
      )
      .returning({ id: opportunities.id });
    if (claimed.length === 0) continue;

    const rows = await db
      .select({
        title: opportunities.title,
        slug: opportunities.slug,
        firstName: researcherProfiles.firstName,
        lastName: researcherProfiles.lastName,
      })
      .from(opportunities)
      .innerJoin(researcherProfiles, eq(researcherProfiles.userId, opportunities.researcherId))
      .where(inArray(opportunities.id, claimed.map((row) => row.id)));
    const positions = rows.map((row) => ({
      title: row.title,
      slug: row.slug,
      researcherName: `${row.firstName} ${row.lastName}`.trim(),
    }));
    if (positions.length === 0) continue;

    const students = await db
      .select({
        id: users.id,
        email: users.email,
        firstName: studentProfiles.firstName,
        preferredName: studentProfiles.preferredName,
      })
      .from(users)
      .innerJoin(studentProfiles, eq(studentProfiles.userId, users.id))
      .where(
        and(
          eq(users.institutionId, university.id),
          eq(users.role, "student"),
          eq(users.accountStatus, "active"),
          eq(studentProfiles.postingEmails, true),
        ),
      );

    for (const student of students) {
      try {
        await db.insert(notifications).values({
          userId: student.id,
          type: "new_positions",
          title: positions.length === 1 ? "A new position was posted" : `${positions.length} new positions were posted`,
          body: positions.map((position) => position.title).join(", "),
          link: positions.length === 1 ? `/opportunities/${positions[0].slug}` : "/opportunities",
        });
        const result = await sendNewPositions({
          to: student.email,
          studentName: student.preferredName || student.firstName,
          universityName: university.name,
          positions,
          stopUrl: postingEmailsUrl(student.id),
        });
        if (result.ok) sent += 1;
      } catch (error) {
        log.error("posting_alert_failed", { studentId: student.id, error: String(error) });
      }
      if (pauseMs > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs));
    }
    log.info("posting_alerts_sent", { institutionId: university.id, positions: positions.length, students: students.length });
  }

  return { sent };
}
