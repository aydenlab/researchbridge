import { env } from "@/lib/env";
import { sendEmail } from "./index";

const SIGNATURE = "ResearchBridge\nhello@myresearchbridge.com";

export async function sendVerificationCode(to: string, code: string) {
  return sendEmail({
    to,
    subject: "Your ResearchBridge verification code",
    text: [
      `Your ResearchBridge verification code is ${code}.`,
      "",
      "The code expires in 10 minutes and can be used once.",
      "If you did not request this code, you can ignore this message.",
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendApplicationReceived(to: string, projectTitle: string, researcherName: string) {
  return sendEmail({
    to,
    subject: `Application received: ${projectTitle}`,
    text: [
      `Your application to "${projectTitle}" has been sent to ${researcherName} for review.`,
      "",
      `You can track its status at ${env.APP_URL}/applications.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendApplicantBatchNotice(to: string, count: number, latestTitle: string) {
  return sendEmail({
    to,
    subject: count === 1 ? `New application for ${latestTitle}` : `${count} new applications on ResearchBridge`,
    text: [
      count === 1
        ? `A student has applied to "${latestTitle}".`
        : `You have ${count} new applications. The latest is for "${latestTitle}".`,
      "",
      `Review them at ${env.APP_URL}/researcher/applicants.`,
      "",
      `Change how often we send this at ${env.APP_URL}/profile#email-settings.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendStatusChange(to: string, projectTitle: string, statusLabel: string) {
  return sendEmail({
    to,
    subject: `Update on your application: ${projectTitle}`,
    text: [
      `Your application to "${projectTitle}" is now marked ${statusLabel}.`,
      "",
      `See details at ${env.APP_URL}/applications.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendApplicationAccepted(input: {
  to: string;
  applicationId: string;
  projectTitle: string;
  researcherName: string;
  researcherEmail: string | null;
  message: string | null;
}) {
  return sendEmail({
    to: input.to,
    replyTo: input.researcherEmail ?? undefined,
    subject: `You have been accepted: ${input.projectTitle}`,
    text: [
      `Congratulations. ${input.researcherName} has accepted you for "${input.projectTitle}".`,
      ...(input.message ? ["", input.message] : []),
      "",
      ...(input.researcherEmail ? [`You can reply to this email to reach ${input.researcherEmail}.`, ""] : []),
      `See the details at ${env.APP_URL}/applications/${input.applicationId}.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendResearcherContact(to: string, projectTitle: string, researcherName: string, researcherEmail: string, message: string, applicationId: string) {
  return sendEmail({
    to,
    replyTo: researcherEmail,
    subject: `${researcherName} would like to speak with you about ${projectTitle}`,
    text: [
      `${researcherName} has asked to move forward with your application to "${projectTitle}".`,
      "",
      message,
      "",
      `What to do next: reply to this email with a few times you are free. Your reply goes to ${researcherEmail}. This is not a final decision yet.`,
      "",
      `See where your application stands at ${env.APP_URL}/applications/${applicationId}.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendResearcherApproved(to: string, name: string) {
  return sendEmail({
    to,
    subject: "Your ResearchBridge researcher account is approved",
    text: [
      `${name}, your researcher account has been approved.`,
      "",
      `You can post a research opportunity at ${env.APP_URL}/researcher/opportunities/new.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendPilotInvite(to: string, firstName: string, token: string) {
  return sendEmail({
    to,
    subject: "Your ResearchBridge pilot invitation",
    text: [
      `${firstName}, the ResearchBridge pilot at Example University is open to you.`,
      "",
      `Create your account here: ${env.APP_URL}/signin?invite=${token}`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendReferenceRequest(input: {
  to: string;
  refereeName: string | null;
  studentName: string;
  projectTitle: string;
  relationship: string | null;
  url: string;
}) {
  const greeting = input.refereeName ? `Hello ${input.refereeName},` : "Hello,";
  return sendEmail({
    to: input.to,
    subject: `${input.studentName} listed you as a reference`,
    text: [
      greeting,
      "",
      `${input.studentName} has applied to "${input.projectTitle}" on ResearchBridge and listed you as a reference${
        input.relationship ? ` (${input.relationship})` : ""
      }.`,
      "",
      "Confirming takes one click and says only that you are willing to be named. You are not writing a letter and you are not rating anyone.",
      "",
      input.url,
      "",
      "If you do not know this person, decline on that page and we will record it. The link works once and then expires.",
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendReferenceResolved(input: {
  to: string;
  refereeLabel: string;
  projectTitle: string;
  approved: boolean;
}) {
  return sendEmail({
    to: input.to,
    subject: `${input.refereeLabel} ${input.approved ? "confirmed" : "declined"} your reference request`,
    text: [
      `${input.refereeLabel} has ${
        input.approved ? "confirmed they are willing to act as your reference" : "declined to act as your reference"
      } for "${input.projectTitle}".`,
      "",
      `You can see the current state of your references at ${env.APP_URL}/applications.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendNewFollowerNotice(to: string, followerName: string) {
  return sendEmail({
    to,
    subject: `${followerName} is now following you on ResearchBridge`,
    text: [
      `${followerName} started following you on ResearchBridge.`,
      "",
      `See who follows you at ${env.APP_URL}/connections.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendProfileReferenceRequest(input: {
  to: string;
  refereeName: string | null;
  personName: string;
  personDetail: string | null;
  relationship: string | null;
  url: string;
}) {
  const greeting = input.refereeName ? `Hello ${input.refereeName},` : "Hello,";
  return sendEmail({
    to: input.to,
    subject: `${input.personName} listed you as a reference`,
    text: [
      greeting,
      "",
      `${input.personName}${input.personDetail ? ` (${input.personDetail})` : ""} has asked to list you as a reference on their ResearchBridge profile${
        input.relationship ? `, as their ${input.relationship}` : ""
      }.`,
      "",
      "This is asked once, not for every position they apply to. Confirming says only that you know them and are willing to be named. You are not writing a letter and you are not rating anyone.",
      "",
      input.url,
      "",
      "If you do not know this person, decline on that page and we will record it. The link works once.",
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

/**
 * The weekly roll-up. It covers whatever the batched applicant emails have not,
 * and is the only applicant email for a researcher who has turned those off.
 */
export async function sendWeeklyApplicantDigest(input: {
  to: string;
  researcherName: string;
  newApplicants: number;
  awaitingReview: number;
  postings: { title: string; newApplicants: number; awaitingReview: number }[];
}) {
  const lines = input.postings.map(
    (posting) =>
      `  ${posting.title}: ${posting.newApplicants} new this week, ${posting.awaitingReview} waiting on you in total.`,
  );

  return sendEmail({
    to: input.to,
    subject: `${input.newApplicants} new ${input.newApplicants === 1 ? "application" : "applications"} this week`,
    text: [
      `${input.researcherName}, here is your week on ResearchBridge.`,
      "",
      `${input.newApplicants} new ${input.newApplicants === 1 ? "application" : "applications"} arrived, and ${input.awaitingReview} ${
        input.awaitingReview === 1 ? "is" : "are"
      } waiting for a first look.`,
      "",
      ...lines,
      "",
      `Review them at ${env.APP_URL}/researcher/applicants.`,
      "",
      `Choose how often we email you about new applications at ${env.APP_URL}/profile#email-settings.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

/**
 * Sent so that nobody is left guessing. It goes out when something moved, or
 * when something has been sitting untouched long enough that silence has itself
 * become information.
 */
export async function sendApplicationStatusDigest(input: {
  to: string;
  studentName: string;
  applications: { title: string; statusLabel: string; waitingDays: number; changed: boolean }[];
}) {
  const lines = input.applications.map((application) => {
    const suffix = application.changed
      ? " (changed this week)"
      : application.waitingDays >= 14
        ? ` (no change for ${application.waitingDays} days)`
        : "";
    return `  ${application.title}: ${application.statusLabel}${suffix}`;
  });

  return sendEmail({
    to: input.to,
    subject: "Where your research applications stand",
    text: [
      `${input.studentName}, here is where each of your open applications stands.`,
      "",
      ...lines,
      "",
      "An application sitting unopened usually means the researcher is busy, not that a decision has been made. You can withdraw at any time.",
      "",
      `See the detail at ${env.APP_URL}/applications.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

/** One email per student for everything that was posted, never one per position. */
export async function sendNewPositions(input: {
  to: string;
  studentName: string;
  universityName: string;
  positions: { title: string; slug: string; researcherName: string }[];
  stopUrl: string;
}) {
  const one = input.positions.length === 1;
  return sendEmail({
    to: input.to,
    subject: one
      ? `New research position at ${input.universityName}`
      : `${input.positions.length} new research positions at ${input.universityName}`,
    text: [
      `${input.studentName ? `Hi ${input.studentName},` : "Hi,"}`,
      "",
      one
        ? `A new research position is open at ${input.universityName}:`
        : `New research positions are open at ${input.universityName}:`,
      "",
      ...input.positions.flatMap((position) => [
        position.title,
        `Posted by ${position.researcherName}`,
        `${env.APP_URL}/opportunities/${position.slug}`,
        "",
      ]),
      `Stop getting these emails: ${input.stopUrl}`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendNewMessage(input: { to: string; senderName: string; senderId: string; body: string }) {
  return sendEmail({
    to: input.to,
    subject: `New message from ${input.senderName}`,
    text: [
      `${input.senderName} sent you a message on ResearchBridge:`,
      "",
      input.body,
      "",
      `Reply at ${env.APP_URL}/messages/${input.senderId}. Replies to this email do not reach ${input.senderName}.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendPositionClosed(to: string, projectTitle: string, applicationId: string) {
  return sendEmail({
    to,
    subject: `Closed to new applications: ${projectTitle}`,
    text: [
      `"${projectTitle}" is no longer taking new applications.`,
      "",
      "Your application is still with the researcher. This is not a decision on it, and we will email you if its status changes.",
      "",
      `See where it stands at ${env.APP_URL}/applications/${applicationId}.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendApplicantWithdrew(input: {
  to: string;
  studentName: string;
  projectTitle: string;
  opportunityId: string;
}) {
  return sendEmail({
    to: input.to,
    subject: `${input.studentName} withdrew from ${input.projectTitle}`,
    text: [
      `${input.studentName} has withdrawn their application to "${input.projectTitle}", so they are no longer available for it.`,
      "",
      `See your other applicants at ${env.APP_URL}/researcher/opportunities/${input.opportunityId}/applicants.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendListingApproved(to: string, projectTitle: string, slug: string) {
  return sendEmail({
    to,
    subject: `Your position is live: ${projectTitle}`,
    text: [
      `"${projectTitle}" has been approved. Students can see it and apply.`,
      "",
      `View it at ${env.APP_URL}/opportunities/${slug}.`,
      "",
      SIGNATURE,
    ].join("\n"),
  });
}

export async function sendResearcherReviewed(input: { to: string; name: string; rejected: boolean; notes: string | null }) {
  return sendEmail({
    to: input.to,
    subject: input.rejected ? "Your ResearchBridge researcher account" : "A question about your ResearchBridge account",
    text: [
      input.rejected
        ? `${input.name}, we were not able to approve your researcher account.`
        : `${input.name}, we need a little more information before we can approve your researcher account.`,
      ...(input.notes ? ["", input.notes] : []),
      "",
      input.rejected
        ? "If you believe this is a mistake, reply to this email and we will look again."
        : "Reply to this email with your answer.",
      "",
      SIGNATURE,
    ].join("\n"),
  });
}
