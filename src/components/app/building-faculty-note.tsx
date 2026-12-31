import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { db, institutions, studentProfiles } from "@/db";
import { cn } from "@/components/ui/cn";
import type { SessionUser } from "@/lib/auth/session";
import { postingEmailsUrl } from "@/lib/notifications/posting-alerts";

/** Tells students why there is little to apply to yet, at universities where professors are still joining. */
export async function BuildingFacultyNote({ user, className }: { user: SessionUser; className?: string }) {
  if (user.role !== "student" || !user.institutionId) return null;
  const [row] = await db
    .select({ name: institutions.name, shortName: institutions.shortName, postingEmails: studentProfiles.postingEmails })
    .from(institutions)
    .innerJoin(studentProfiles, eq(studentProfiles.userId, user.id))
    .where(and(eq(institutions.id, user.institutionId), eq(institutions.buildingFaculty, true)))
    .limit(1);
  if (!row) return null;

  return (
    <aside className={cn("rounded-[12px] border border-[#c2dccc] bg-moss px-5 py-4", className)}>
      <p className="font-display text-[18px] text-ink">
        We are still bringing {row.shortName ?? row.name} professors onto ResearchBridge.
      </p>
      {row.postingEmails ? (
        <p className="mt-1 text-[14px] leading-6 text-muted">
          We will email you at <span className="break-all text-ink">{user.email}</span> when new positions are posted. If
          your profile is finished, you can apply right away.
        </p>
      ) : (
        <p className="mt-1 text-[14px] leading-6 text-muted">
          You turned off emails about new positions.{" "}
          <Link href={postingEmailsUrl(user.id)} className="text-forest underline underline-offset-4 hover:text-ink">
            Turn them back on
          </Link>
        </p>
      )}
    </aside>
  );
}
