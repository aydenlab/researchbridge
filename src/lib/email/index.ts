import { log } from "@/lib/log";
import { loadGmailConnection, sendThroughGmail } from "./gmail";
import { emailHtml } from "./html";
import { resolveProvider } from "./providers";
import type { EmailMessage, EmailResult } from "./types";

/**
 * Sends through the connected Gmail account when there is one. Sign in depends
 * on email arriving, so a message Gmail does not take goes to the configured
 * provider instead. The console provider only prints, so it is no backup.
 */
export async function sendEmail(input: EmailMessage): Promise<EmailResult> {
  const message = { ...input, html: input.html ?? emailHtml(input.text) };
  const connection = await loadGmailConnection();
  const provider = resolveProvider();

  if (connection) {
    const result = await sendThroughGmail(connection, message);
    if (result.ok) return result;
    if (provider.name === "console") {
      log.error("email_delivery_failed", { provider: "gmail", to: message.to, subject: message.subject, reason: result.error });
      return result;
    }
    log.warn("email_gmail_fallback", { provider: provider.name, reason: result.error });
  }

  const result = await provider.send(message);
  if (!result.ok) {
    log.error("email_delivery_failed", { provider: provider.name, to: message.to, subject: message.subject, reason: result.error });
  }
  return result;
}

export * from "./templates";
export type { EmailMessage, EmailResult };
