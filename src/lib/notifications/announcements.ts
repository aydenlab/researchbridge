import { and, asc, count, eq, gte, isNull, lte, notExists, or, sql, type SQL } from "drizzle-orm";
import {
  announcementEmails,
  announcements,
  applications,
  db,
  institutionEmailDomains,
  institutions,
  opportunities,
  studentProfiles,
  users,
} from "@/db";
import { loadGmailConnection, sendThroughGmail } from "@/lib/email/gmail";
import { emailHtml } from "@/lib/email/html";
import type { EmailMessage } from "@/lib/email/types";
import { env } from "@/lib/env";
import { localDay } from "@/lib/format";
import { log } from "@/lib/log";
import { postingEmailsUrl } from "./posting-alerts";

const MINUTE_MS = 60 * 1000;
const MIN_GAP_MS = 25 * MINUTE_MS;
const MAX_GAP_MS = 45 * MINUTE_MS;
const FIRST_HOUR = 8;
const LAST_HOUR = 18;

export type AnnouncementKey = "western_welcome" | "mcmaster_open";

type Announcement = {
  key: AnnouncementKey;
  title: string;
  domain: string;
  perDay: number;
  /** Must have reached everyone before this one can start. */
  after?: AnnouncementKey;
  subject: string;
  body: string[];
};

/** In the order they are sent. */
export const ANNOUNCEMENTS: Announcement[] = [
  {
    key: "western_welcome",
    title: "Western welcome",
    domain: "uwo.ca",
    perDay: 10,
    subject: "Welcome to ResearchBridge!",
    body: [
      "Thanks for signing up, we're so glad you're here! We're piloting at McMaster right now, and Western is next.",
      "We'll email you as soon as the first Western positions open.",
      "Talk soon,\nThe ResearchBridge Team",
    ],
  },
  {
    key: "mcmaster_open",
    title: "McMaster open positions",
    domain: "mcmaster.ca",
    perDay: 15,
    after: "western_welcome",
    subject: "Research positions are open at McMaster",
    body: [
      "Thanks for being part of ResearchBridge! Research positions are open at McMaster right now, and you can apply with the profile you already have.",
      `Take a look: ${env.APP_URL.replace(/\/$/, "")}/opportunities`,
      "Good luck,\nThe ResearchBridge Team",
    ],
  },
];

export function findAnnouncement(key: string): Announcement | undefined {
  return ANNOUNCEMENTS.find((item) => item.key === key);
}

export function announcementMessage(item: Announcement, to: string, name: string, stopUrl: string): EmailMessage {
  const text = [`Hi ${name.trim() || "there"},`, ...item.body].join("\n\n");
  return {
    to,
    subject: item.subject,
    text: `${text}\n\nUnsubscribe: ${stopUrl}`,
    html: emailHtml(text, { label: "Unsubscribe", url: stopUrl }),
  };
}

const CLOCK = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  hour: "numeric",
  hourCycle: "h23",
  timeZone: "America/Toronto",
});

export function withinSendingHours(now: Date): boolean {
  const parts = Object.fromEntries(CLOCK.formatToParts(now).map((part) => [part.type, part.value]));
  const hour = Number(parts.hour);
  return parts.weekday !== "Sat" && parts.weekday !== "Sun" && hour >= FIRST_HOUR && hour < LAST_HOUR;
}

/** Students this email is for who have not been sent it. */
function audience(item: Announcement): SQL | undefined {
  return and(
    eq(institutionEmailDomains.domain, item.domain),
    eq(institutions.active, true),
    eq(users.role, "student"),
    eq(users.accountStatus, "active"),
    eq(studentProfiles.postingEmails, true),
    notExists(
      db
        .select({ one: sql`1` })
        .from(announcementEmails)
        .where(and(eq(announcementEmails.announcementKey, item.key), eq(announcementEmails.userId, users.id))),
    ),
    item.key === "western_welcome"
      ? eq(institutions.buildingFaculty, true)
      : notExists(
          db
            .select({ one: sql`1` })
            .from(applications)
            .where(and(eq(applications.studentId, users.id), sql`${applications.status} <> 'draft'`)),
        ),
  );
}

async function waiting(item: Announcement): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(users)
    .innerJoin(studentProfiles, eq(studentProfiles.userId, users.id))
    .innerJoin(institutions, eq(institutions.id, users.institutionId))
    .innerJoin(institutionEmailDomains, eq(institutionEmailDomains.institutionId, institutions.id))
    .where(audience(item));
  return row.total;
}

async function hasOpenPositions(domain: string, now: Date): Promise<boolean> {
  const rows = await db
    .select({ id: opportunities.id })
    .from(opportunities)
    .innerJoin(institutionEmailDomains, eq(institutionEmailDomains.institutionId, opportunities.institutionId))
    .where(
      and(
        eq(institutionEmailDomains.domain, domain),
        eq(opportunities.status, "published"),
        or(isNull(opportunities.deadline), gte(opportunities.deadline, localDay(now))),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

async function sentToday(key: AnnouncementKey, now: Date): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(announcementEmails)
    .where(
      and(
        eq(announcementEmails.announcementKey, key),
        sql`to_char(${announcementEmails.createdAt} at time zone 'America/Toronto', 'YYYY-MM-DD') = ${localDay(now)}`,
      ),
    );
  return row.total;
}

/**
 * Sends at most one email. Called every minute; the shared clock in the
 * database decides whether it is time, so restarts and second processes cannot
 * bring two emails closer together.
 */
export async function sendNextAnnouncement(options: { now?: Date; random?: () => number } = {}): Promise<boolean> {
  const now = options.now ?? new Date();
  if (!withinSendingHours(now)) return false;

  const running = await db.select({ key: announcements.key }).from(announcements).where(eq(announcements.status, "running"));
  if (running.length === 0) return false;
  const connection = await loadGmailConnection();
  if (!connection) return false;

  const gap = MIN_GAP_MS + (options.random ?? Math.random)() * (MAX_GAP_MS - MIN_GAP_MS);
  const claimed = await db
    .update(announcements)
    .set({ nextSendAt: new Date(now.getTime() + gap) })
    .where(or(isNull(announcements.nextSendAt), lte(announcements.nextSendAt, now)))
    .returning({ key: announcements.key, status: announcements.status });

  for (const item of ANNOUNCEMENTS) {
    if (!claimed.some((row) => row.key === item.key && row.status === "running")) continue;
    if ((await sentToday(item.key, now)) >= item.perDay) continue;
    if (item.key === "mcmaster_open" && !(await hasOpenPositions(item.domain, now))) continue;

    const [student] = await db
      .select({
        id: users.id,
        email: users.email,
        firstName: studentProfiles.firstName,
        preferredName: studentProfiles.preferredName,
      })
      .from(users)
      .innerJoin(studentProfiles, eq(studentProfiles.userId, users.id))
      .innerJoin(institutions, eq(institutions.id, users.institutionId))
      .innerJoin(institutionEmailDomains, eq(institutionEmailDomains.institutionId, institutions.id))
      .where(audience(item))
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(1);
    if (!student) continue;

    const recorded = await db
      .insert(announcementEmails)
      .values({ announcementKey: item.key, userId: student.id, createdAt: now })
      .onConflictDoNothing()
      .returning({ userId: announcementEmails.userId });
    if (recorded.length === 0) return false;

    // Straight to Gmail: the backup exists for email people are waiting on.
    const message = announcementMessage(
      item,
      student.email,
      student.preferredName || student.firstName,
      postingEmailsUrl(student.id),
    );
    const result = await sendThroughGmail(connection, message);
    const mine = and(eq(announcementEmails.announcementKey, item.key), eq(announcementEmails.userId, student.id));
    if (result.ok) {
      await db.update(announcementEmails).set({ status: "sent" }).where(mine);
      return true;
    }

    // Refused outright means it was not sent, so this student is still owed it.
    // After a timeout nobody can tell, and missing one is better than sending two.
    if (["gmail_disconnected", "gmail_status_401", "gmail_status_403", "gmail_status_429"].includes(result.error)) {
      await db.delete(announcementEmails).where(mine);
    } else {
      await db.update(announcementEmails).set({ status: "failed" }).where(mine);
    }
    await db
      .update(announcements)
      .set({ status: "paused", lastError: result.error })
      .where(eq(announcements.status, "running"));
    log.error("announcement_paused", { key: item.key, reason: result.error });
    return false;
  }
  return false;
}

export type AnnouncementState = {
  key: AnnouncementKey;
  title: string;
  subject: string;
  preview: string;
  perDay: number;
  status: string;
  stopped: boolean;
  sent: number;
  failed: number;
  left: number;
  /** Set when this one has to wait for another to finish. */
  waitingFor: string | null;
};

export async function announcementStates(): Promise<AnnouncementState[]> {
  const [rows, totals, left] = await Promise.all([
    db.select().from(announcements),
    db
      .select({ key: announcementEmails.announcementKey, status: announcementEmails.status, total: count() })
      .from(announcementEmails)
      .groupBy(announcementEmails.announcementKey, announcementEmails.status),
    Promise.all(ANNOUNCEMENTS.map(waiting)),
  ]);
  const total = (key: string, status: string) =>
    totals.find((row) => row.key === key && row.status === status)?.total ?? 0;
  const statusOf = (key: string) => rows.find((row) => row.key === key)?.status ?? "idle";

  return ANNOUNCEMENTS.map((item, index) => {
    const before = ANNOUNCEMENTS.findIndex((other) => other.key === item.after);
    const blocked = before >= 0 && (statusOf(ANNOUNCEMENTS[before].key) === "idle" || left[before] > 0);
    return {
      key: item.key,
      title: item.title,
      subject: item.subject,
      preview: ["Hi [name],", ...item.body].join("\n\n"),
      perDay: item.perDay,
      status: statusOf(item.key),
      stopped: Boolean(rows.find((row) => row.key === item.key)?.lastError),
      sent: total(item.key, "sent"),
      failed: total(item.key, "failed") + total(item.key, "sending"),
      left: left[index],
      waitingFor: blocked && statusOf(item.key) === "idle" ? ANNOUNCEMENTS[before].title : null,
    };
  });
}

export async function startAnnouncement(key: AnnouncementKey): Promise<string | null> {
  const state = (await announcementStates()).find((item) => item.key === key);
  if (!state) return "That announcement does not exist.";
  if (state.waitingFor) return `${state.waitingFor} has to finish first.`;
  if (!(await loadGmailConnection())) return "Connect Gmail first.";
  await db
    .update(announcements)
    .set({ status: "running", lastError: null, startedAt: sql`coalesce(${announcements.startedAt}, now())` })
    .where(eq(announcements.key, key));
  return null;
}

export async function pauseAnnouncement(key: AnnouncementKey): Promise<void> {
  await db
    .update(announcements)
    .set({ status: "paused" })
    .where(and(eq(announcements.key, key), eq(announcements.status, "running")));
}
