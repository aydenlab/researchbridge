import { beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { applications, db, notifications, opportunities, opportunityDurations } from "@/db";
import type { SessionUser } from "@/lib/auth/session";
import type { EmailMessage } from "@/lib/email/types";
import { deadlineNote, deadlinePassed } from "@/lib/format";
import { createApplicationGraph, createOpportunity, createResearcher } from "../fixtures";

let signedIn: SessionUser | null = null;
let background: Promise<unknown>[] = [];
const sent: EmailMessage[] = [];

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    const error = new Error(`REDIRECT:${url}`);
    (error as { digest?: string }).digest = `NEXT_REDIRECT;${url}`;
    throw error;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (work: () => Promise<unknown>) => void background.push(work()),
}));
vi.mock("@/lib/auth/permissions", async (original) => ({
  ...(await original<typeof import("@/lib/auth/permissions")>()),
  requireAdmin: async () => signedIn,
  requireStudent: async () => signedIn,
  requireManagedOpportunity: async (id: string) => ({ user: signedIn, opportunity: await load(id) }),
}));
vi.mock("@/lib/email/providers", () => ({
  resolveProvider: () => ({
    name: "test",
    send: async (message: EmailMessage) => {
      sent.push(message);
      return { ok: true };
    },
  }),
}));

const { changeOpportunityStatusAction, publishOpportunityAction } = await import(
  "@/app/(app)/researcher/opportunities/actions"
);
const { moderateOpportunityAction, reviewResearcherAction } = await import("@/app/(app)/admin/actions");
const { withdrawApplicationAction } = await import("@/app/(app)/applications/actions");

async function load(id: string) {
  const [row] = await db.select().from(opportunities).where(eq(opportunities.id, id));
  return row;
}

function signInAs(user: object, role: string, verification = "verified") {
  signedIn = { ...user, role, researcherVerification: verification } as unknown as SessionUser;
}

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

beforeEach(() => {
  sent.length = 0;
  background = [];
});

describe("deadlines", () => {
  it("last until midnight in Ontario", () => {
    const evening = new Date("2027-01-16T02:00:00Z"); // 9 pm on the 15th
    expect(deadlinePassed("2027-01-15", evening)).toBe(false);
    expect(deadlineNote("2027-01-15", evening).text).toBe("Closes today");
    expect(deadlinePassed("2027-01-15", new Date("2027-01-16T05:01:00Z"))).toBe(true);
    expect(deadlinePassed(null, evening)).toBe(false);
  });

  it("read as today from the morning of the day itself", () => {
    expect(deadlineNote("2027-01-15", new Date("2027-01-15T10:00:00Z")).text).toBe("Closes today");
    expect(deadlineNote("2027-01-15", new Date("2027-01-14T22:00:00Z")).text).toBe("Closes tomorrow");
  });
});

describe("a listing going live", () => {
  it("gets a publish date and tells the researcher when an administrator approves it", async () => {
    const researcher = await createResearcher();
    const listing = await createOpportunity(researcher.id, { status: "pending_review", publishedAt: null });
    signInAs(await createResearcher(), "admin");
    const result = await moderateOpportunityAction(null, form({ opportunityId: listing.id, status: "published" }));
    expect(result.ok).toBe(true);
    expect((await load(listing.id)).publishedAt).not.toBeNull();
    expect(sent.map((message) => message.to)).toEqual([researcher.email]);
  });

  it("cannot skip review through the status buttons", async () => {
    const researcher = await createResearcher();
    signInAs(researcher, "researcher");
    const listing = await createOpportunity(researcher.id, { status: "pending_review", publishedAt: null });
    const result = await changeOpportunityStatusAction(null, form({ opportunityId: listing.id, status: "published" }));
    expect(result.ok).toBe(false);
    expect((await load(listing.id)).status).toBe("pending_review");
  });

  it("is not reopened past its deadline, but is reopened before it", async () => {
    const researcher = await createResearcher();
    signInAs(researcher, "researcher");
    const old = await createOpportunity(researcher.id, { status: "closed", deadline: "2020-01-01" });
    expect(await changeOpportunityStatusAction(null, form({ opportunityId: old.id, status: "published" }))).toMatchObject({
      ok: false,
      error: expect.stringContaining("deadline"),
    });
    const current = await createOpportunity(researcher.id, { status: "closed" });
    expect((await changeOpportunityStatusAction(null, form({ opportunityId: current.id, status: "published" }))).ok).toBe(true);
  });

  it("goes to review from an account still being verified, and nowhere from a rejected one", async () => {
    const researcher = await createResearcher(false);
    const listing = await createOpportunity(researcher.id, { status: "draft", publishedAt: null });
    await db.insert(opportunityDurations).values({ opportunityId: listing.id, duration: "one_semester" });
    const publish = () => publishOpportunityAction(null, form({ opportunityId: listing.id, confirm: "true" }));

    signInAs(researcher, "researcher", "rejected");
    expect(await publish()).toMatchObject({ ok: false });
    expect((await load(listing.id)).status).toBe("draft");

    signInAs(researcher, "researcher", "pending");
    await expect(publish()).rejects.toThrow("REDIRECT:/researcher/opportunities");
    expect((await load(listing.id)).status).toBe("pending_review");
  });
});

describe("telling the other side", () => {
  it("emails waiting students once when a position closes", async () => {
    const { researcher, student, opportunity } = await createApplicationGraph();
    signInAs(researcher, "researcher");
    const close = () => changeOpportunityStatusAction(null, form({ opportunityId: opportunity.id, status: "closed" }));
    await close();
    await close();
    await Promise.all(background);
    expect(sent.map((message) => message.to)).toEqual([student.email]);
    const rows = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, student.id), eq(notifications.type, "opportunity_closed")));
    expect(rows).toHaveLength(1);
  });

  it.each([
    ["submitted", 0],
    ["accepted", 1],
  ] as const)("a withdrawal from %s sends the researcher %i emails", async (status, emails) => {
    const { researcher, student, application } = await createApplicationGraph();
    await db.update(applications).set({ status }).where(eq(applications.id, application.id));
    signInAs(student, "student");
    expect((await withdrawApplicationAction(null, form({ applicationId: application.id }))).ok).toBe(true);
    expect(sent.filter((message) => message.to === researcher.email)).toHaveLength(emails);
  });

  it("emails a researcher the reviewer's question", async () => {
    const researcher = await createResearcher(false);
    signInAs(await createResearcher(), "admin");
    await reviewResearcherAction(
      null,
      form({ researcherId: researcher.id, decision: "needs_review", notes: "Which lab are you in?" }),
    );
    expect(sent[0]).toMatchObject({ to: researcher.email, text: expect.stringContaining("Which lab are you in?") });
  });
});
