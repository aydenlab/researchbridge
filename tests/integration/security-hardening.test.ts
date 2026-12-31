import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { applicationStatusHistory, db, storedFiles, studentProfiles } from "@/db";
import * as applicationActions from "@/app/(app)/applications/actions";
import { GET as openFile } from "@/app/api/files/by-id/[fileId]/route";
import { consumeVerificationCode, issueVerificationCode } from "@/lib/auth/codes";
import { getSessionUser, type SessionUser } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";
import { canMessage } from "@/lib/queries/messages";
import { markApplicationOpened } from "@/lib/queries/open-application";
import { createApplication, createOpportunity, createResearcher, createStudent } from "../fixtures";

vi.mock("@/lib/auth/session", async (original) => ({
  ...(await original<typeof import("@/lib/auth/session")>()),
  getSessionUser: vi.fn(),
}));

describe("security hardening", () => {
  it("does not expose marking an application opened as a public action", () => {
    expect(Object.keys(applicationActions)).not.toContain("markApplicationOpenedAction");
  });

  it("records an application being opened once", async () => {
    const researcher = await createResearcher();
    const opportunity = await createOpportunity(researcher.id);
    const application = await createApplication(opportunity.id, (await createStudent()).id, { status: "submitted" });
    await markApplicationOpened(application.id, researcher.id);
    await markApplicationOpened(application.id, researcher.id);
    const history = await db
      .select()
      .from(applicationStatusHistory)
      .where(eq(applicationStatusHistory.applicationId, application.id));
    expect(history).toHaveLength(1);
  });

  it("allows only five guesses even when they arrive together", async () => {
    const address = `race-${Date.now()}@example.edu`;
    const code = await issueVerificationCode(address);
    const wrong = code === "000000" ? "111111" : "000000";
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => consumeVerificationCode(address, wrong)));
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(5);
    await expect(consumeVerificationCode(address, code)).rejects.toThrow();
  });

  it("accepts a code once when it is submitted twice at the same time", async () => {
    const address = `twice-${Date.now()}@example.edu`;
    const code = await issueVerificationCode(address);
    const results = await Promise.all([consumeVerificationCode(address, code), consumeVerificationCode(address, code)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("neutralises spreadsheet formulas in exports", () => {
    expect(toCsv(["name"], [['=HYPERLINK("http://x")'], ["+1"], ["@cmd"], ["Plain"], [-3]])).toBe(
      'name\r\n"\'=HYPERLINK(""http://x"")"\r\n\'+1\r\n\'@cmd\r\nPlain\r\n-3',
    );
  });

  it("keeps students away from researchers nobody has verified", async () => {
    const student = await createStudent();
    const researcher = await createResearcher(false);
    const sender = { id: researcher.id, role: "researcher" as const, institutionId: researcher.institutionId };
    expect((await canMessage({ ...sender, researcherVerification: "pending" }, student.id)).allowed).toBe(false);
    expect((await canMessage({ ...sender, researcherVerification: "verified" }, student.id)).allowed).toBe(true);
  });

  it("does not open a resume to a researcher while the application is a draft", async () => {
    const researcher = await createResearcher();
    const student = await createStudent();
    const opportunity = await createOpportunity(researcher.id);
    await createApplication(opportunity.id, student.id, { status: "draft" });
    const [file] = await db
      .insert(storedFiles)
      .values({
        ownerId: student.id,
        provider: "local",
        storageKey: `resume/${student.id}/missing.pdf`,
        fileName: "resume.pdf",
        contentType: "application/pdf",
        byteSize: 1,
        purpose: "resume",
      })
      .returning();
    await db.update(studentProfiles).set({ resumeFileId: file.id }).where(eq(studentProfiles.userId, student.id));

    vi.mocked(getSessionUser).mockResolvedValue({
      id: researcher.id,
      role: "researcher",
      researcherVerification: "verified",
    } as SessionUser);
    const response = await openFile(new Request("http://localhost"), { params: Promise.resolve({ fileId: file.id }) });
    expect(response.status).toBe(403);
  });
});
