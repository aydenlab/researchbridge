import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { ContentSection, PageHero, Prose } from "@/components/marketing/page-hero";
import { Reveal } from "@/components/marketing/reveal";
import { INDEPENDENCE_NOTE } from "@/components/marketing/universities";
import { deadlineNote } from "@/lib/format";
import { loadPortalInstitution } from "@/lib/institutions";
import { COMPENSATION_LABELS, labelOr } from "@/lib/labels";
import { searchOpportunities } from "@/lib/queries/opportunities";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const university = await loadPortalInstitution(slug);
  if (!university) return { title: "University not found" };
  return {
    title: university.name,
    description: `Open research positions at ${university.name}. Students sign up with their ${university.name} email and apply to projects at their own university.`,
    alternates: { canonical: `/universities/${university.slug}` },
  };
}

export default async function UniversityPage({ params }: Params) {
  const { slug } = await params;
  const university = await loadPortalInstitution(slug);
  if (!university) notFound();

  const { items, total } = await searchOpportunities({
    institutionId: university.id,
    openOnly: true,
    sort: "recent",
    perPage: 6,
  });
  const domains = university.domains.map((domain) => `@${domain}`);
  const primary = domains[0] ?? null;
  const shortName = university.shortName ?? university.name;

  return (
    <>
      <PageHero
        eyebrow={university.location ? `${university.location}` : "University portal"}
        title={`Research at ${university.name}.`}
        lede={`The ${shortName} portal lists research positions open to ${shortName} students, posted by ${shortName} researchers. Sign up with your ${primary ?? "university"} address to join it.`}
        gradient="gradient-slate"
      >
        <div className="flex flex-wrap gap-3">
          <ButtonLink href={`/signup?university=${university.slug}`} size="lg" variant="onDark">
            Student sign up
          </ButtonLink>
          <ButtonLink
            href={`/signin?university=${university.slug}`}
            size="lg"
            className="border border-white/35 bg-white/10 text-white hover:bg-white/20"
          >
            Researcher sign in
          </ButtonLink>
        </div>
      </PageHero>

      <ContentSection
        eyebrow="Recruiting now"
        title={
          total === 0
            ? `No positions are open at ${shortName} yet.`
            : `${total} open ${total === 1 ? "position" : "positions"} at ${shortName}.`
        }
      >
        {items.length > 0 ? (
          <div className="overflow-hidden rounded-[12px] border border-line bg-white">
            {items.map((item) => {
              const deadline = deadlineNote(item.deadline);
              return (
                <Reveal key={item.id} className="border-b border-line last:border-b-0">
                  <Link
                    href={`/opportunities/${item.slug}`}
                    className="grid gap-1 px-5 py-4 transition-colors hover:bg-shell/70 sm:grid-cols-[1fr_auto] sm:items-baseline sm:gap-6"
                  >
                    <span className="min-w-0">
                      <span className="block font-display text-[18px] leading-7 text-ink">{item.title}</span>
                      <span className="block text-[13px] text-muted">
                        {item.researcherTitle ? `${item.researcherTitle} ` : ""}
                        {item.researcherFirstName} {item.researcherLastName}
                        {item.department ? `, ${item.department}` : ""}
                      </span>
                    </span>
                    <span className="text-[12.5px] text-muted sm:text-right">
                      {labelOr(COMPENSATION_LABELS, item.compensationType)}
                      {item.futureOpportunity ? "" : ` · ${deadline.text}`}
                    </span>
                  </Link>
                </Reveal>
              );
            })}
          </div>
        ) : (
          <Prose>
            <p>
              Positions appear here as {shortName} researchers publish them. If you run a lab at {shortName}, you can post
              the first one.
            </p>
          </Prose>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink href={`/opportunities?university=${university.slug}`} variant="outline">
            Browse every {shortName} position
          </ButtonLink>
        </div>
      </ContentSection>

      <ContentSection eyebrow="Joining the portal" title="Who can sign up.">
        <div className="grid gap-5 md:grid-cols-2">
          <Reveal>
            <div className="h-full rounded-[12px] border border-line bg-white p-6">
              <p className="font-display text-[21px] text-ink">Students</p>
              <p className="mt-2 text-[14.5px] leading-7 text-muted">
                Undergraduate and graduate students sign up with their {shortName} email
                {domains.length > 0 ? ` (${domains.join(", ")})` : ""}. You build one profile and apply to positions at{" "}
                {shortName}. Positions at other universities stay in their own portals.
              </p>
              <Link
                href={`/signup?university=${university.slug}`}
                className="mt-4 inline-flex items-center gap-1.5 text-[13.5px] text-forest underline decoration-line-strong underline-offset-4 hover:text-ink"
              >
                Create a student account
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </Reveal>
          <Reveal delay={70}>
            <div className="h-full rounded-[12px] border border-line bg-white p-6">
              <p className="font-display text-[21px] text-ink">Researchers</p>
              <p className="mt-2 text-[14.5px] leading-7 text-muted">
                Professors, postdocs, graduate students, and lab staff at {shortName} sign in, choose to recruit, and post
                a position. A hospital or institute address works too: you choose {shortName} once after signing in, and
                an administrator verifies the account.
              </p>
              <Link
                href={`/signin?university=${university.slug}`}
                className="mt-4 inline-flex items-center gap-1.5 text-[13.5px] text-forest underline decoration-line-strong underline-offset-4 hover:text-ink"
              >
                Sign in to recruit
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </Reveal>
        </div>
        <p className="mt-6 text-[12.5px] leading-5 text-subtle">{INDEPENDENCE_NOTE}</p>
      </ContentSection>
    </>
  );
}
