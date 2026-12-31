"use server";

import { and, eq, gte, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, directMessages, notifications, users } from "@/db";
import { requireOnboardedUser } from "@/lib/auth/permissions";
import { parseForm, toActionError } from "@/lib/action-utils";
import { sendNewMessage } from "@/lib/email";
import type { ActionResult } from "@/lib/errors";
import { recordEvent } from "@/lib/events";
import { log } from "@/lib/log";
import { canMessage } from "@/lib/queries/messages";
import { loadPeople } from "@/lib/queries/social";
import { directMessageSchema } from "@/lib/validation/profile";

/** Several messages in a row become one email, unless the earlier ones have been read. */
const EMAIL_GAP_MS = 60 * 60 * 1000;

export async function sendMessageAction(_prev: ActionResult | null, formData: FormData) {
  const parsed = parseForm(directMessageSchema, formData);
  if (!parsed.ok) return parsed.result;

  try {
    const user = await requireOnboardedUser();
    const permission = await canMessage(user, parsed.data.recipientId);
    if (!permission.allowed) return { ok: false as const, error: permission.reason };

    const [recentUnread] = await db
      .select({ id: directMessages.id })
      .from(directMessages)
      .where(
        and(
          eq(directMessages.senderId, user.id),
          eq(directMessages.recipientId, parsed.data.recipientId),
          isNull(directMessages.readAt),
          gte(directMessages.createdAt, new Date(Date.now() - EMAIL_GAP_MS)),
        ),
      )
      .limit(1);

    await db.insert(directMessages).values({
      senderId: user.id,
      recipientId: parsed.data.recipientId,
      body: parsed.data.body,
    });

    const people = await loadPeople([user.id]);
    const senderName = people.get(user.id)?.displayName ?? "Someone";

    await db.insert(notifications).values({
      userId: parsed.data.recipientId,
      type: "direct_message",
      title: `New message from ${senderName}`,
      body: parsed.data.body.slice(0, 140),
      link: `/messages/${user.id}`,
    });

    await recordEvent({
      name: "direct_message_sent",
      userId: user.id,
      institutionId: user.institutionId,
      subjectType: "user",
      subjectId: parsed.data.recipientId,
    });

    if (!recentUnread) {
      const [recipient] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, parsed.data.recipientId))
        .limit(1);
      // The message is already in their inbox here, so a failed email is logged
      // rather than reported as if the message had not been sent.
      await sendNewMessage({ to: recipient.email, senderName, senderId: user.id, body: parsed.data.body }).catch((error) =>
        log.error("new_message_email_failed", { recipientId: parsed.data.recipientId, error: String(error) }),
      );
    }

    revalidatePath(`/messages/${parsed.data.recipientId}`);
    revalidatePath("/messages");
    return { ok: true as const, data: undefined, message: "Sent" };
  } catch (error) {
    return toActionError(error, "send_message_failed");
  }
}
