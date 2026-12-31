import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { announcementEmails, announcements, db, emailConnections, institutionEmailDomains, institutions, opportunities, studentProfiles, users } from "@/db";
import { createApplication, createInstitution, createOpportunity, createResearcher, createStudent } from "../fixtures";

vi.mock("@/lib/env", async (original) => {
  const actual = await original<typeof import("@/lib/env")>();
  return { ...actual, env: { ...actual.env, GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" } };
});

const { encryptToken } = await import("@/lib/email/gmail");
const { announcementStates, sendNextAnnouncement, startAnnouncement, pauseAnnouncement, withinSendingHours } = await import(
  "@/lib/notifications/announcements"
);

const MINUTE = 60 * 1000;
const MONDAY_10AM = new Date("2027-01-04T15:00:00Z");
const at = (minutes: number) => new Date(MONDAY_10AM.getTime() + minutes * MINUTE);

let mail: string[] = [];
let answer: () => Response;

async function portal(domain: string, buildingFaculty: boolean) {
  const university = await createInstitution();
  await db.update(institutions).set({ buildingFaculty }).where(eq(institutions.id, university.id));
  await db.delete(institutionEmailDomains).where(eq(institutionEmailDomains.domain, domain));
  await db.insert(institutionEmailDomains).values({ institutionId: university.id, domain });
  return { institutionId: university.id, domain };
}

async function students(where: { institutionId: string; domain: string }, howMany: number) {
  const made = [];
  for (let i = 0; i < howMany; i += 1) made.push(await createStudent({ firstName: "Sam" }, where));
  return made;
}

const state = async (key: string) => (await announcementStates()).find((item) => item.key === key)!;

beforeEach(async () => {
  mail = [];
  answer = () => new Response(JSON.stringify({ id: "1" }));
  await db.delete(announcementEmails);
  await db.update(announcements).set({ status: "idle", nextSendAt: null, lastError: null, startedAt: null });
  await db.delete(emailConnections);
  await db.insert(emailConnections).values({ googleEmail: "hello@myresearchbridge.com", encryptedRefreshToken: encryptToken("r") });
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    if (String(input).includes("/token")) return new Response(JSON.stringify({ access_token: "a", expires_in: 3600 }));
    const response = answer();
    if (response.ok) mail.push(Buffer.from(JSON.parse(String(init?.body)).raw, "base64url").toString());
    return response;
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("sending hours", () => {
  it.each([
    ["2027-01-04T12:59:00Z", false], // Monday 7:59 am
    ["2027-01-04T13:00:00Z", true],
    ["2027-01-04T22:59:00Z", true],
    ["2027-01-04T23:00:00Z", false], // Monday 6 pm
    ["2027-01-09T17:00:00Z", false], // Saturday
    ["2027-07-05T12:00:00Z", true], // 8 am in summer time
    ["2027-07-05T22:00:00Z", false],
  ])("%s is %s", (when, expected) => expect(withinSendingHours(new Date(when))).toBe(expected));
});

describe("announcements", () => {
  it("send nothing until started, and nothing while paused", async () => {
    await students(await portal("uwo.ca", true), 2);
    expect(await sendNextAnnouncement({ now: at(0) })).toBe(false);
    expect(await startAnnouncement("western_welcome")).toBeNull();
    expect(await sendNextAnnouncement({ now: at(0) })).toBe(true);
    await pauseAnnouncement("western_welcome");
    expect(await sendNextAnnouncement({ now: at(60) })).toBe(false);
    expect(mail).toHaveLength(1);
  });

  it("leave at least 25 minutes between emails, even when two processes ask at once", async () => {
    await students(await portal("uwo.ca", true), 5);
    await startAnnouncement("western_welcome");
    const both = await Promise.all([1, 2].map(() => sendNextAnnouncement({ now: at(0), random: () => 0 })));
    expect(both.filter(Boolean)).toHaveLength(1);
    expect(await sendNextAnnouncement({ now: at(24), random: () => 0 })).toBe(false);
    expect(await sendNextAnnouncement({ now: at(25), random: () => 1 })).toBe(true);
    expect(await sendNextAnnouncement({ now: at(69) })).toBe(false);
    expect(await sendNextAnnouncement({ now: at(70) })).toBe(true);
    expect(new Set(mail.map((raw) => /To: (.*)/.exec(raw)![1])).size).toBe(3);
  });

  it("stop at the daily limit and carry on the next day", async () => {
    await students(await portal("uwo.ca", true), 12);
    await startAnnouncement("western_welcome");
    for (let i = 0; i < 14; i += 1) await sendNextAnnouncement({ now: at(i * 30), random: () => 0 });
    expect(mail).toHaveLength(10);
    for (let i = 0; i < 4; i += 1) await sendNextAnnouncement({ now: at(24 * 60 + i * 30), random: () => 0 });
    expect(mail).toHaveLength(12);
    expect(await state("western_welcome")).toMatchObject({ sent: 12, left: 0 });
  });

  it("skip students who unsubscribed or whose account is not active", async () => {
    const [stopped, disabled, included] = await students(await portal("uwo.ca", true), 3);
    await db.update(studentProfiles).set({ postingEmails: false }).where(eq(studentProfiles.userId, stopped.id));
    await db.update(users).set({ accountStatus: "disabled" }).where(eq(users.id, disabled.id));
    await startAnnouncement("western_welcome");
    for (let i = 0; i < 3; i += 1) await sendNextAnnouncement({ now: at(i * 60) });
    expect(mail).toHaveLength(1);
    expect(mail[0]).toContain(`To: ${included.email}`);
    const html = Buffer.from(mail[0].split("text/html")[1].split("\r\n\r\n")[1].split("\r\n--")[0], "base64").toString();
    expect(html).toContain("Hi Sam,");
    expect(html).toContain(">Unsubscribe</a>");
  });

  it("stop when Gmail refuses, and still owe that student the email", async () => {
    await students(await portal("uwo.ca", true), 1);
    await startAnnouncement("western_welcome");
    answer = () => new Response("{}", { status: 429 });
    await sendNextAnnouncement({ now: at(0) });
    expect(await state("western_welcome")).toMatchObject({ status: "paused", stopped: true, sent: 0, left: 1 });
  });

  it("never send again when nobody can tell whether it arrived", async () => {
    await students(await portal("uwo.ca", true), 1);
    await startAnnouncement("western_welcome");
    answer = () => {
      throw new Error("timeout");
    };
    await sendNextAnnouncement({ now: at(0) });
    expect(await state("western_welcome")).toMatchObject({ status: "paused", failed: 1, left: 0 });
  });

  it("keep McMaster waiting for Western, then skip students who have applied", async () => {
    const western = await portal("uwo.ca", true);
    const mcmaster = await portal("mcmaster.ca", false);
    await students(western, 1);
    const [applied, fresh] = await students(mcmaster, 2);
    const researcher = await createResearcher(true, mcmaster);
    const position = await createOpportunity(researcher.id);
    await createApplication(position.id, applied.id, { status: "submitted" });

    expect(await startAnnouncement("mcmaster_open")).toContain("has to finish first");
    await startAnnouncement("western_welcome");
    expect(await startAnnouncement("mcmaster_open")).toContain("has to finish first");
    await sendNextAnnouncement({ now: at(0) });
    expect(await startAnnouncement("mcmaster_open")).toBeNull();

    await db.update(opportunities).set({ status: "closed" }).where(eq(opportunities.id, position.id));
    expect(await sendNextAnnouncement({ now: at(60) })).toBe(false);
    await db.update(opportunities).set({ status: "published", deadline: sql`'2027-12-01'` }).where(eq(opportunities.id, position.id));
    expect(await sendNextAnnouncement({ now: at(120) })).toBe(true);
    expect(mail[1]).toContain(`To: ${fresh.email}`);
    expect(await sendNextAnnouncement({ now: at(180) })).toBe(false);
  });
});
