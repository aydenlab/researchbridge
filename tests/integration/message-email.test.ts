import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, directMessages } from "@/db";
import type { SessionUser } from "@/lib/auth/session";
import type { EmailMessage } from "@/lib/email/types";
import { createResearcher, createStudent } from "../fixtures";

let signedIn: SessionUser | null = null;
let delivers = true;
const sent: EmailMessage[] = [];
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth/permissions", async (original) => ({
  ...(await original<typeof import("@/lib/auth/permissions")>()),
  requireOnboardedUser: async () => signedIn,
}));
vi.mock("@/lib/email/providers", () => ({
  resolveProvider: () => ({
    name: "test",
    send: async (message: EmailMessage) => {
      if (!delivers) throw new Error("down");
      sent.push(message);
      return { ok: true };
    },
  }),
}));

const { sendMessageAction } = await import("@/app/(app)/messages/actions");

function write(recipientId: string, body: string) {
  const data = new FormData();
  data.set("recipientId", recipientId);
  data.set("body", body);
  return sendMessageAction(null, data);
}

async function pair() {
  const researcher = await createResearcher();
  const student = await createStudent();
  signedIn = { ...researcher, researcherVerification: "verified" } as unknown as SessionUser;
  return { researcher, student };
}

describe("email about a new message", () => {
  beforeEach(() => {
    sent.length = 0;
    delivers = true;
  });

  it("emails the recipient the message and where to answer", async () => {
    const { researcher, student } = await pair();
    expect((await write(student.id, "Are you free on Tuesday?")).ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe(student.email);
    expect(sent[0].text).toContain("Are you free on Tuesday?");
    expect(sent[0].text).toContain(`/messages/${researcher.id}`);
  });

  it("sends one email for a burst, and another once the first is read or old", async () => {
    const { student } = await pair();
    await write(student.id, "One");
    await write(student.id, "Two");
    expect(sent).toHaveLength(1);
    await db.update(directMessages).set({ readAt: new Date() }).where(eq(directMessages.recipientId, student.id));
    await write(student.id, "Three");
    expect(sent).toHaveLength(2);
    await db
      .update(directMessages)
      .set({ createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) })
      .where(eq(directMessages.recipientId, student.id));
    await write(student.id, "Four");
    expect(sent).toHaveLength(3);
  });

  it("keeps the message when the email fails", async () => {
    const { student } = await pair();
    delivers = false;
    expect((await write(student.id, "Hello")).ok).toBe(true);
    expect(await db.select().from(directMessages).where(eq(directMessages.recipientId, student.id))).toHaveLength(1);
  });
});
