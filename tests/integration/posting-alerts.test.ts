import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, institutions, notifications, opportunities, studentProfiles, users } from "@/db";
import type { EmailMessage } from "@/lib/email/types";
import { createInstitution, createOpportunity, createResearcher, createStudent } from "../fixtures";

const sent: EmailMessage[] = [];
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/email/providers", () => ({
  resolveProvider: () => ({
    name: "test",
    send: async (message: EmailMessage) => {
      sent.push(message);
      return { ok: true };
    },
  }),
}));

const { postingEmailsUrl, sendPostingAlerts, validPostingEmailsKey } = await import("@/lib/notifications/posting-alerts");
const { setPostingEmailsAction } = await import("@/app/(marketing)/email-preferences/actions");

const HOUR = 60 * 60 * 1000;
const run = (now = new Date()) => sendPostingAlerts({ now, pauseMs: 0 });

async function university(buildingFaculty = true) {
  const row = await createInstitution();
  await db.update(institutions).set({ buildingFaculty }).where(eq(institutions.id, row.id));
  const portal = { institutionId: row.id, domain: row.domain };
  return { portal, researcher: await createResearcher(true, portal), student: await createStudent({}, portal) };
}

async function post(researcherId: string, institutionId: string, hoursAgo: number, values = {}) {
  const row = await createOpportunity(researcherId);
  await db
    .update(opportunities)
    .set({ institutionId, status: "published", deadline: null, publishedAt: new Date(Date.now() - hoursAgo * HOUR), ...values })
    .where(eq(opportunities.id, row.id));
  return row;
}

describe("emails about new positions", () => {
  beforeEach(async () => {
    sent.length = 0;
    await db.update(institutions).set({ buildingFaculty: false });
  });

  it("sends one email covering every new position, and never repeats it", async () => {
    const { portal, researcher, student } = await university();
    await post(researcher.id, portal.institutionId, 2);
    await post(researcher.id, portal.institutionId, 3);
    await Promise.all([run(), run()]);
    await run(new Date(Date.now() + 48 * HOUR));
    expect(sent.map((message) => message.to)).toEqual([student.email]);
    expect(sent[0].subject).toContain("2 new research positions");
    expect(sent[0].text).toContain("/email-preferences?");
    expect(await db.select().from(notifications).where(eq(notifications.userId, student.id))).toHaveLength(1);
  });

  it("includes students who have not finished their profile", async () => {
    const { portal, researcher, student } = await university();
    await db.update(users).set({ onboardingCompletedAt: null }).where(eq(users.id, student.id));
    await post(researcher.id, portal.institutionId, 2);
    await run();
    expect(sent).toHaveLength(1);
  });

  it("waits before announcing, and keeps to one email a day", async () => {
    const { portal, researcher } = await university();
    await post(researcher.id, portal.institutionId, 0.2);
    await run();
    expect(sent).toHaveLength(0);
    await post(researcher.id, portal.institutionId, 2);
    await run();
    expect(sent).toHaveLength(1);
    await run(new Date(Date.now() + 2 * HOUR));
    expect(sent).toHaveLength(1);
    await run(new Date(Date.now() + 24 * HOUR));
    expect(sent).toHaveLength(2);
  });

  it("skips old, closed and expired positions", async () => {
    const { portal, researcher } = await university();
    await post(researcher.id, portal.institutionId, 24 * 30);
    await post(researcher.id, portal.institutionId, 2, { status: "closed" });
    await post(researcher.id, portal.institutionId, 2, { deadline: "2020-01-01" });
    await run();
    expect(sent).toHaveLength(0);
  });

  it("leaves other universities, disabled accounts and opted-out students alone", async () => {
    const established = await university(false);
    await post(established.researcher.id, established.portal.institutionId, 2);
    const { portal, researcher, student } = await university();
    const disabled = await createStudent({}, portal);
    await db.update(users).set({ accountStatus: "disabled" }).where(eq(users.id, disabled.id));
    await db.update(studentProfiles).set({ postingEmails: false }).where(eq(studentProfiles.userId, student.id));
    await post(researcher.id, portal.institutionId, 2);
    await run();
    expect(sent).toHaveLength(0);
  });

  it("only changes the setting with that student's own link", async () => {
    const { student, portal } = await university();
    const other = await createStudent({}, portal);
    const key = new URL(postingEmailsUrl(student.id)).searchParams.get("key") ?? "";
    expect(validPostingEmailsKey(other.id, key)).toBe(false);
    const submit = (id: string) => {
      const data = new FormData();
      data.set("student", id);
      data.set("key", key);
      data.set("on", "false");
      return setPostingEmailsAction(data);
    };
    await submit(other.id);
    await submit(student.id);
    const setting = async (id: string) =>
      (await db.select().from(studentProfiles).where(eq(studentProfiles.userId, id)))[0].postingEmails;
    expect(await setting(other.id)).toBe(true);
    expect(await setting(student.id)).toBe(false);
  });
});
