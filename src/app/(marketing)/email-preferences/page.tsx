import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { ContentSection } from "@/components/marketing/page-hero";
import { Button } from "@/components/ui/button";
import { db, studentProfiles } from "@/db";
import { validPostingEmailsKey } from "@/lib/notifications/posting-alerts";
import { setPostingEmailsAction } from "./actions";

export const metadata: Metadata = {
  title: "Email preferences",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function EmailPreferencesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const student = typeof params.student === "string" ? params.student : "";
  const key = typeof params.key === "string" ? params.key : "";
  const [profile] = validPostingEmailsKey(student, key)
    ? await db
        .select({ on: studentProfiles.postingEmails })
        .from(studentProfiles)
        .where(eq(studentProfiles.userId, student))
        .limit(1)
    : [];

  if (!profile) {
    return (
      <ContentSection title="This link does not work.">
        <p className="text-[15px] leading-7 text-muted">
          Open the link from your latest email, or write to hello@myresearchbridge.com and we will change it for you.
        </p>
      </ContentSection>
    );
  }

  return (
    <ContentSection title={profile.on ? "Emails about new positions are on." : "Emails about new positions are off."}>
      <p className="mb-6 max-w-xl text-[15px] leading-7 text-muted">
        {profile.on
          ? "We email you when positions are posted at your university, at most once a day. You will still get emails about your own applications if you turn these off."
          : "You will not be emailed when positions are posted. You will still get emails about your own applications."}
      </p>
      {/* A button rather than the link itself, because mail scanners open links. */}
      <form action={setPostingEmailsAction}>
        <input type="hidden" name="student" value={student} />
        <input type="hidden" name="key" value={key} />
        <input type="hidden" name="on" value={profile.on ? "false" : "true"} />
        <Button type="submit">{profile.on ? "Turn these emails off" : "Turn these emails on"}</Button>
      </form>
    </ContentSection>
  );
}
