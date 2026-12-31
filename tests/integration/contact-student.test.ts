import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { applications, applicationStatusHistory, db, directMessages } from "@/db";
import type { SessionUser } from "@/lib/auth/session";
import { createApplication, createOpportunity, createResearcher, createStudent } from "../fixtures";

let signedIn: SessionUser | null = null;
const sent: { to: string; text: string; replyTo?: string }[] = [];
let delivers = true;

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/permissions", async (original) => ({
  ...(await original<typeof import("@/lib/auth/permissions")>()),
  requireResearcher: async () => signedIn,
}));
vi.mock("@/lib/email/providers", () => ({
  resolveProvider: () => ({
    name: "test",
    send: async (message: { to: string; text: string; replyTo?: string }) => {
      if (!delivers) return { ok: false, error: "refused" };
      sent.push(message);
      return { ok: true };
    },
  }),
}));

const { contactStudentAction, updateApplicationStatusAction } = await import(
  "@/app/(app)/researcher/opportunities/[id]/applicants/actions"
);

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

async function setup(status: "under_review" | "researcher_contacted") {
  const researcher = await createResearcher();
  const student = await createStudent();
  const opportunity = await createOpportunity(researcher.id);
  const application = await createApplication(opportunity.id, student.id, { status });
  signedIn = { ...researcher, researcherVerification: "verified" } as unknown as SessionUser;
  return { researcher, student, application };
}

async function reload(id: string) {
  const [row] = await db.select().from(applications).where(eq(applications.id, id));
  return row;
}

describe("contacting a student", () => {
  beforeEach(() => {
    sent.length = 0;
    delivers = true;
  });

  it("tells the researcher when the email did not go through", async () => {
    const { student, application } = await setup("under_review");
    delivers = false;
    const result = await contactStudentAction(null, form({ applicationId: application.id, message: "Hello" }));
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining(student.email) });
    const inbox = await db.select().from(directMessages).where(eq(directMessages.recipientId, student.id));
    expect(inbox).toHaveLength(1);
  });

  it("emails the student what to do and leaves the message in their inbox", async () => {
    const { researcher, student, application } = await setup("under_review");
    const result = await contactStudentAction(null, form({ applicationId: application.id, message: "Free on Tuesday?" }));
    expect(result.ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: student.email, replyTo: researcher.email });
    expect(sent[0].text).toContain("Free on Tuesday?");
    expect(sent[0].text).toContain("What to do next");
    const inbox = await db.select().from(directMessages).where(eq(directMessages.recipientId, student.id));
    expect(inbox.map((message) => message.body)).toEqual(["Free on Tuesday?"]);
  });

  it("never marks a student as contacted without emailing them", async () => {
    const { student, application } = await setup("under_review");
    await updateApplicationStatusAction(null, form({ applicationId: application.id, status: "researcher_contacted" }));
    expect((await reload(application.id)).contactedAt).not.toBeNull();
    expect(sent.map((message) => message.to)).toEqual([student.email]);
  });

  it("lets a researcher send the message a stuck application never got, once", async () => {
    const { application } = await setup("researcher_contacted");
    const first = await contactStudentAction(null, form({ applicationId: application.id, message: "Hello" }));
    const second = await contactStudentAction(null, form({ applicationId: application.id, message: "Hello" }));
    expect([first.ok, second.ok]).toEqual([true, false]);
    expect(sent).toHaveLength(1);
    const history = await db
      .select()
      .from(applicationStatusHistory)
      .where(eq(applicationStatusHistory.applicationId, application.id));
    expect(history).toHaveLength(0);
  });
});
