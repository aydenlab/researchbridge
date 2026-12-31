import { NextResponse } from "next/server";
import { and, eq, ne, or } from "drizzle-orm";
import {
  applicationAnswers,
  applications,
  db,
  opportunities,
  profileReferrals,
  researcherProfiles,
  storedFiles,
  studentProfiles,
  users,
} from "@/db";
import { isVerifiedResearcher } from "@/lib/auth/permissions";
import { getSessionUser, type SessionUser } from "@/lib/auth/session";
import { log } from "@/lib/log";
import { storage } from "@/lib/storage";
import { lazyWebStream, parseByteRange } from "@/lib/storage/range";

export const dynamic = "force-dynamic";

async function isAuthorized(fileId: string, user: SessionUser): Promise<boolean> {
  const { id: userId, role, institutionId } = user;
  if (role === "admin") return true;

  const owned = await db
    .select({ id: storedFiles.id })
    .from(storedFiles)
    .where(and(eq(storedFiles.id, fileId), eq(storedFiles.ownerId, userId)))
    .limit(1);
  if (owned.length > 0) return true;

  // A profile photo is shown beside the person's name wherever they appear, so
  // anyone signed in may load one. Only a photo a profile actually points at
  // qualifies, not any upload that happens to have the photo purpose.
  const profilePhoto = await db
    .select({ userId: researcherProfiles.userId })
    .from(researcherProfiles)
    .where(eq(researcherProfiles.photoFileId, fileId))
    .limit(1);
  if (profilePhoto.length > 0) return true;

  // A reference letter attached to a referral is meant to be read by whoever is
  // assessing that person, plus the person it is about. It is deliberately not
  // open to other students: it is somebody's private assessment of a peer. Nor
  // is it open to researchers at another university, who cannot see the person.
  const referralLetter = await db
    .select({ subjectId: profileReferrals.subjectId, subjectInstitutionId: users.institutionId })
    .from(profileReferrals)
    .innerJoin(users, eq(users.id, profileReferrals.subjectId))
    .where(eq(profileReferrals.letterFileId, fileId))
    .limit(1);
  if (referralLetter.length > 0) {
    if (referralLetter[0].subjectId === userId) return true;
    if (
      role === "researcher" &&
      isVerifiedResearcher(user) &&
      institutionId !== null &&
      referralLetter[0].subjectInstitutionId === institutionId
    ) {
      return true;
    }
  }

  if (role !== "researcher") return false;

  const viaAnswer = await db
    .select({ id: applications.id })
    .from(applicationAnswers)
    .innerJoin(applications, eq(applications.id, applicationAnswers.applicationId))
    .innerJoin(opportunities, eq(opportunities.id, applications.opportunityId))
    // A file on an unsent draft is still the student's own, whoever the position belongs to.
    .where(and(eq(applicationAnswers.fileId, fileId), eq(opportunities.researcherId, userId), ne(applications.status, "draft")))
    .limit(1);
  if (viaAnswer.length > 0) return true;

  const viaProfile = await db
    .select({ id: applications.id })
    .from(applications)
    .innerJoin(opportunities, eq(opportunities.id, applications.opportunityId))
    .innerJoin(studentProfiles, eq(studentProfiles.userId, applications.studentId))
    .where(
      and(
        eq(opportunities.researcherId, userId),
        ne(applications.status, "draft"),
        or(
          eq(studentProfiles.resumeFileId, fileId),
          eq(studentProfiles.transcriptFileId, fileId),
          eq(studentProfiles.writingSampleFileId, fileId),
          eq(studentProfiles.videoIntroFileId, fileId),
        ),
      ),
    )
    .limit(1);

  return viaProfile.length > 0;
}

export async function GET(request: Request, context: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Sign in to open this file." }, { status: 401 });

  if (!(await isAuthorized(fileId, user))) {
    log.warn("authorization_denied", { action: "download_file", userId: user.id, fileId });
    return NextResponse.json({ error: "You do not have access to this file." }, { status: 403 });
  }

  const rows = await db.select().from(storedFiles).where(eq(storedFiles.id, fileId)).limit(1);
  const record = rows[0];
  if (!record) return NextResponse.json({ error: "That file could not be found." }, { status: 404 });

  const object = await storage().open(record.storageKey);
  if (!object) return NextResponse.json({ error: "That file is no longer stored." }, { status: 404 });

  const headers: Record<string, string> = {
    "Content-Type": record.contentType,
    "Content-Disposition": `inline; filename="${record.fileName.replace(/"/g, "")}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
  };

  const range = parseByteRange(request.headers.get("range"), object.size);
  if (range === "unsatisfiable") {
    return new NextResponse(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${object.size}` } });
  }

  // Streamed, because holding a video in memory per request (and a player makes
  // many) is what would actually take this process down.
  const body = (from?: { start: number; end: number }) => lazyWebStream(() => object.read(from));

  if (range) {
    return new NextResponse(body(range), {
      status: 206,
      headers: {
        ...headers,
        "Content-Length": String(range.end - range.start + 1),
        "Content-Range": `bytes ${range.start}-${range.end}/${object.size}`,
      },
    });
  }
  return new NextResponse(body(), { headers: { ...headers, "Content-Length": String(object.size) } });
}
