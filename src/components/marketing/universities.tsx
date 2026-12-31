import Link from "next/link";
import { ArrowRight, Landmark } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import type { PortalInstitution } from "@/lib/institutions";
import { Reveal } from "./reveal";

function openLabel(university: PortalInstitution): string {
  const positions = `${university.openPositions} open ${university.openPositions === 1 ? "position" : "positions"}`;
  if (university.openReviews === 0) return positions;
  return `${positions}, ${university.openReviews} ${university.openReviews === 1 ? "review" : "reviews"}`;
}

/**
 * Official logos, unaltered, keyed by email domain. The heights differ so the
 * two marks look the same size, since one is stacked and one is a single line.
 */
const LOGOS: Record<string, { src: string; width: number; height: number }> = {
  "mcmaster.ca": { src: "/universities/mcmaster.svg", width: 106, height: 56 },
  "uwo.ca": { src: "/universities/western.svg", width: 176, height: 42 },
};

/** The name follows as text, so the logo is decorative to a screen reader. */
function UniversityLogo({ university }: { university: PortalInstitution }) {
  const logo = university.domains.map((domain) => LOGOS[domain]).find(Boolean);
  if (!logo) return <Landmark className="size-8 text-forest" strokeWidth={1.4} aria-hidden="true" />;
  // eslint-disable-next-line @next/next/no-img-element -- an SVG gains nothing from the image optimizer
  return <img src={logo.src} width={logo.width} height={logo.height} alt="" />;
}

/**
 * One card per university portal. Everything but the logo comes from the
 * institutions table, so a university an admin adds appears here without a
 * code change.
 */
export function UniversityCards({ universities }: { universities: PortalInstitution[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {universities.map((university, index) => (
        <Reveal key={university.id} delay={index * 70}>
          <article className="flex h-full flex-col rounded-2xl border border-line bg-white p-6 sm:p-7">
            <div className="flex h-14 items-center">
              <UniversityLogo university={university} />
            </div>
            <h3
              className="mt-6 font-display text-[26px] text-ink sm:text-[28px]"
              style={{ fontWeight: 400, lineHeight: 1.1, letterSpacing: "-0.5px" }}
            >
              <Link href={`/universities/${university.slug}`} className="hover:text-forest">
                {university.name}
              </Link>
            </h3>
            {university.location ? <p className="mt-1.5 text-[13.5px] text-muted">{university.location}</p> : null}

            <dl className="mt-5 divide-y divide-line border-y border-line text-[13.5px]">
              <div className="flex items-baseline justify-between gap-3 py-2.5">
                <dt className="text-muted">Sign up with</dt>
                <dd className="text-right font-mono text-[12.5px] text-ink">
                  {university.domains.map((domain) => `@${domain}`).join(", ") || "Contact us"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 py-2.5">
                <dt className="text-muted">Recruiting now</dt>
                <dd className="text-right text-ink">{openLabel(university)}</dd>
              </div>
            </dl>

            <div className="mt-6 flex flex-wrap gap-2.5">
              <ButtonLink href={`/signup?university=${university.slug}`} size="sm">
                Student sign up
              </ButtonLink>
              <ButtonLink href={`/signin?university=${university.slug}`} size="sm" variant="outline">
                Researcher sign in
              </ButtonLink>
            </div>
            <Link
              href={`/universities/${university.slug}`}
              className="mt-auto inline-flex items-center gap-1.5 pt-5 text-[13.5px] text-forest underline decoration-line-strong underline-offset-4 hover:text-ink"
            >
              Inside the {university.shortName ?? university.name} portal
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </article>
        </Reveal>
      ))}
    </div>
  );
}

