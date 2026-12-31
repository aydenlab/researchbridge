import type { Metadata } from "next";
import Link from "next/link";
import { ContentSection, PageHero, Prose } from "@/components/marketing/page-hero";
import { Reveal } from "@/components/marketing/reveal";
import { INDEPENDENCE_NOTE, UniversityCards } from "@/components/marketing/universities";
import { listPortalInstitutions } from "@/lib/institutions";

// Lists the universities open on the platform, read live from the database.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Universities",
  description:
    "The universities open on ResearchBridge. Each has its own portal of open research positions, researchers, and students.",
  alternates: { canonical: "/universities" },
};

const HOW = [
  {
    title: "Your email decides your portal",
    body: "Sign up with your university address and you join that university's portal automatically. A student belongs to one university, and cannot apply to positions at another.",
  },
  {
    title: "Researchers recruit from their own university",
    body: "Professors, postdocs, and lab staff post positions for students at their university, browse those students, and review applicants from there only.",
  },
  {
    title: "The same product everywhere",
    body: "Profiles, project-specific applications, criteria, and evidence work the same way at every university. Grades are read on each university's own scale.",
  },
];

export default async function UniversitiesPage() {
  const universities = await listPortalInstitutions();

  return (
    <>
      <PageHero
        eyebrow="Universities"
        title="Find research at your university."
        lede="Each university on ResearchBridge has its own portal: its open positions, its researchers, and its students. Choose yours to get started."
        gradient="gradient-meadow"
      />

      <ContentSection eyebrow="Open now" title={universities.length === 1 ? "One university is open." : `${universities.length} universities are open.`}>
        {universities.length > 0 ? (
          <UniversityCards universities={universities} />
        ) : (
          <p className="text-[15px] leading-7 text-muted">
            No university is open for sign up right now. Write to hello@myresearchbridge.com to hear when yours is.
          </p>
        )}
        <p className="mt-6 text-[12.5px] leading-5 text-subtle">{INDEPENDENCE_NOTE}</p>
      </ContentSection>

      <ContentSection eyebrow="How the portals work" title="Separate portals, one way of working.">
        <div className="border-t border-line">
          {HOW.map((item, index) => (
            <Reveal key={item.title} delay={index * 60}>
              <div className="grid gap-3 border-b border-line py-7 sm:grid-cols-[1fr_1.3fr] sm:gap-12">
                <p className="font-display text-[20px] leading-7 text-ink">{item.title}</p>
                <p className="text-[15px] leading-7 text-muted">{item.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </ContentSection>

      <ContentSection eyebrow="Not listed yet" title="Want ResearchBridge at your university?">
        <Reveal>
          <Prose>
            <p>
              Opening another university is configuration, not a rebuild: its email domains, faculties, and grading
              scale. If you run a lab or a research program somewhere that is not listed,{" "}
              <Link href="/contact" className="text-ink underline decoration-line-strong underline-offset-4 hover:text-forest">
                get in touch
              </Link>
              .
            </p>
          </Prose>
        </Reveal>
      </ContentSection>
    </>
  );
}
