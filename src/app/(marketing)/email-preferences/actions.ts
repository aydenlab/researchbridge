"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, studentProfiles } from "@/db";
import { validPostingEmailsKey } from "@/lib/notifications/posting-alerts";

export async function setPostingEmailsAction(formData: FormData): Promise<void> {
  const student = String(formData.get("student") ?? "");
  // The signed key is the permission: this has to work without signing in.
  if (!validPostingEmailsKey(student, String(formData.get("key") ?? ""))) return;
  await db
    .update(studentProfiles)
    .set({ postingEmails: formData.get("on") === "true" })
    .where(eq(studentProfiles.userId, student));
  revalidatePath("/email-preferences");
}
