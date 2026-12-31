"use server";

import { revalidatePath } from "next/cache";
import { requireSendingManager } from "@/lib/auth/permissions";
import { toActionError } from "@/lib/action-utils";
import { disconnectGmail, loadGmailConnection, sendThroughGmail } from "@/lib/email/gmail";
import type { ActionResult } from "@/lib/errors";
import { recordAudit } from "@/lib/events";

export async function sendGmailTestAction(_prev: ActionResult | null, _formData: FormData): Promise<ActionResult> {
  const user = await requireSendingManager();
  try {
    const connection = await loadGmailConnection();
    if (!connection) return { ok: false, error: "No Gmail account is connected." };
    // Straight to Gmail, so the backup cannot make a broken connection look fine.
    const result = await sendThroughGmail(connection, {
      to: user.email,
      subject: "ResearchBridge test email",
      text: "This is a test from ResearchBridge. If you can read it, sending through Gmail works.",
    });
    revalidatePath("/admin/system");
    if (!result.ok) return { ok: false, error: "Gmail did not accept the test. Try connecting the account again." };
    return { ok: true, data: undefined, message: `Test sent to ${user.email}.` };
  } catch (error) {
    return toActionError(error, "gmail_test_failed");
  }
}

export async function disconnectGmailAction(_prev: ActionResult | null, _formData: FormData): Promise<ActionResult> {
  const user = await requireSendingManager();
  try {
    await disconnectGmail();
    await recordAudit({ actorId: user.id, action: "gmail_disconnected", subjectType: "email" });
    revalidatePath("/admin/system");
    return { ok: true, data: undefined, message: "Gmail disconnected." };
  } catch (error) {
    return toActionError(error, "gmail_disconnect_failed");
  }
}
