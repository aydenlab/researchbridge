"use server";

import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, institutions, users } from "@/db";
import { requireUser } from "@/lib/auth/permissions";
import { recordAudit } from "@/lib/events";
import type { ActionResult } from "@/lib/errors";
import { toActionError } from "@/lib/action-utils";

/**
 * Files an account under a university when its email domain did not. It only
 * ever fills an empty value: moving somebody between portals would carry their
 * applications and conversations across a line the rest of the product treats
 * as fixed, so that stays an admin decision.
 */
export async function chooseInstitutionAction(_prev: ActionResult | null, formData: FormData) {
  const user = await requireUser();
  if (user.role === "admin") redirect("/admin");
  if (user.institutionId) redirect("/onboarding");

  const institutionId = String(formData.get("institutionId") ?? "");
  if (!institutionId) {
    return { ok: false as const, error: "Choose the university you study or work at." };
  }

  try {
    const [institution] = await db
      .select({ id: institutions.id, name: institutions.name, active: institutions.active })
      .from(institutions)
      .where(eq(institutions.id, institutionId))
      .limit(1);
    if (!institution || !institution.active) {
      return { ok: false as const, error: "That university is not open on ResearchBridge yet." };
    }

    await db
      .update(users)
      .set({ institutionId: institution.id, updatedAt: new Date() })
      .where(and(eq(users.id, user.id), isNull(users.institutionId)));

    await recordAudit({
      actorId: user.id,
      action: "institution_selected",
      subjectType: "user",
      subjectId: user.id,
      detail: { institutionId: institution.id, institution: institution.name, email: user.email },
    });
  } catch (error) {
    return toActionError(error, "choose_institution_failed");
  }

  redirect("/onboarding");
}
