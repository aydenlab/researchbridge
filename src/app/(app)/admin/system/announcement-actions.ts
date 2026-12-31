"use server";

import { revalidatePath } from "next/cache";
import { toActionError } from "@/lib/action-utils";
import { requireSendingManager } from "@/lib/auth/permissions";
import { loadGmailConnection, sendThroughGmail } from "@/lib/email/gmail";
import { env } from "@/lib/env";
import type { ActionResult } from "@/lib/errors";
import { recordAudit } from "@/lib/events";
import {
  announcementMessage,
  findAnnouncement,
  pauseAnnouncement,
  startAnnouncement,
} from "@/lib/notifications/announcements";

export async function announcementAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const user = await requireSendingManager();
  const item = findAnnouncement(String(formData.get("key") ?? ""));
  const step = String(formData.get("step") ?? "");
  if (!item) return { ok: false, error: "That announcement does not exist." };

  try {
    if (step === "test") {
      const connection = await loadGmailConnection();
      if (!connection) return { ok: false, error: "Connect Gmail first." };
      const message = announcementMessage(item, user.email, (user.displayName ?? "").split(" ")[0], `${env.APP_URL}/email-preferences`);
      const result = await sendThroughGmail(connection, message);
      return result.ok
        ? { ok: true, data: undefined, message: `Test sent to ${user.email}. Its unsubscribe link only works in real ones.` }
        : { ok: false, error: "Gmail did not accept the test." };
    }

    if (step === "start") {
      const problem = await startAnnouncement(item.key);
      if (problem) return { ok: false, error: problem };
    } else if (step === "pause") {
      await pauseAnnouncement(item.key);
    } else {
      return { ok: false, error: "Choose start, pause or test." };
    }
    await recordAudit({
      actorId: user.id,
      action: `announcement_${step}`,
      subjectType: "announcement",
      detail: { key: item.key },
    });
    revalidatePath("/admin/system");
    return { ok: true, data: undefined, message: step === "start" ? `${item.title} started.` : `${item.title} paused.` };
  } catch (error) {
    return toActionError(error, "announcement_action_failed");
  }
}
