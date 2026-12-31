import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, researcherProfiles } from "@/db";
import * as email from "@/lib/email";
import { countApplicantTowardsEmail, DEFAULT_APPLICANT_EMAIL_EVERY } from "@/lib/notifications/applicant-batch";
import { createResearcher } from "../fixtures";

vi.mock("@/lib/email", async (original) => ({
  ...(await original<typeof import("@/lib/email")>()),
  sendApplicantBatchNotice: vi.fn(),
}));

const send = vi.mocked(email.sendApplicantBatchNotice);

async function setEvery(userId: string, every: number) {
  await db.update(researcherProfiles).set({ applicantEmailEvery: every }).where(eq(researcherProfiles.userId, userId));
}

async function waiting(userId: string) {
  const [row] = await db.select().from(researcherProfiles).where(eq(researcherProfiles.userId, userId));
  return row.applicantsSinceEmail;
}

async function apply(userId: string, times: number) {
  for (let i = 0; i < times; i += 1) await countApplicantTowardsEmail(userId, "Assistant");
}

describe("batched applicant emails", () => {
  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({ ok: true });
  });

  it("stays quiet until the tenth application by default, then starts again", async () => {
    const researcher = await createResearcher();
    await apply(researcher.id, DEFAULT_APPLICANT_EMAIL_EVERY - 1);
    expect(send).not.toHaveBeenCalled();

    await apply(researcher.id, 1);
    expect(send).toHaveBeenCalledExactlyOnceWith(researcher.email, 10, "Assistant");
    expect(await waiting(researcher.id)).toBe(0);
  });

  it("emails every application when asked to", async () => {
    const researcher = await createResearcher();
    await setEvery(researcher.id, 1);
    await apply(researcher.id, 3);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("sends nothing on weekly summary only", async () => {
    const researcher = await createResearcher();
    await setEvery(researcher.id, 0);
    await apply(researcher.id, 12);
    expect(send).not.toHaveBeenCalled();
    expect(await waiting(researcher.id)).toBe(0);
  });

  it("reports everything waiting when the setting is lowered mid batch", async () => {
    const researcher = await createResearcher();
    await setEvery(researcher.id, 25);
    await apply(researcher.id, 14);
    await setEvery(researcher.id, 10);
    await apply(researcher.id, 1);
    expect(send).toHaveBeenCalledExactlyOnceWith(researcher.email, 15, "Assistant");
  });

  it("sends one email when a batch fills with simultaneous applications", async () => {
    const researcher = await createResearcher();
    await Promise.all(Array.from({ length: 10 }, () => countApplicantTowardsEmail(researcher.id, "Assistant")));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps the batch when delivery fails", async () => {
    const researcher = await createResearcher();
    send.mockResolvedValueOnce({ ok: false, error: "down" });
    await apply(researcher.id, 10);
    expect(await waiting(researcher.id)).toBe(10);
    await apply(researcher.id, 1);
    expect(send).toHaveBeenLastCalledWith(researcher.email, 11, "Assistant");
  });
});
