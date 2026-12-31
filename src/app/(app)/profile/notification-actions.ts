"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, researcherProfiles } from "@/db";
import { requireResearcher } from "@/lib/auth/permissions";
import { optionalInt, toActionError } from "@/lib/action-utils";
import type { ActionResult } from "@/lib/errors";
import { isApplicantEmailOption } from "@/lib/notifications/applicant-batch";

export async function saveApplicantEmailSettingAction(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireResearcher();
  const every = optionalInt(formData, "applicantEmailEvery");
  if (every === null || !isApplicantEmailOption(every)) {
    return { ok: false as const, error: "Choose one of the listed options." };
  }

  try {
    await db
      .update(researcherProfiles)
      .set({
        applicantEmailEvery: every,
        ...(every === 0 ? { applicantsSinceEmail: 0 } : {}),
        updatedAt: new Date(),
      })
      .where(eq(researcherProfiles.userId, user.id));
    revalidatePath("/profile");
    return { ok: true as const, data: undefined, message: "Email setting saved" };
  } catch (error) {
    return toActionError(error, "save_applicant_email_setting_failed");
  }
}
