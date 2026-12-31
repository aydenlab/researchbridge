import { and, eq } from "drizzle-orm";
import { applications, applicationStatusHistory, db } from "@/db";

/**
 * Records that a researcher opened a submitted application.
 *
 * Deliberately not in a "use server" file. Everything exported from one of those
 * is an endpoint anybody can call, and this trusts its caller to have checked
 * that the researcher owns the position.
 */
export async function markApplicationOpened(applicationId: string, researcherId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const now = new Date();
    const moved = await tx
      .update(applications)
      .set({ status: "under_review", reviewedAt: now, updatedAt: now })
      .where(and(eq(applications.id, applicationId), eq(applications.status, "submitted")))
      .returning({ id: applications.id });
    if (moved.length === 0) return;

    await tx.insert(applicationStatusHistory).values({
      applicationId,
      previousStatus: "submitted",
      newStatus: "under_review",
      changedBy: researcherId,
    });
  });
}
