import { localDay } from "@/lib/format";
import { and, asc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { db, institutionEmailDomains, institutions, opportunities } from "@/db";
import { log } from "@/lib/log";

/**
 * Each university is its own portal on one deployment. Students and
 * researchers only ever see postings, people, and conversations from the
 * university their email address belongs to; administrators see all of them.
 *
 * Which university an account belongs to is data, set from the email domain at
 * sign in, so adding a university is a row in /admin/institutions rather than a
 * code change.
 */

type Viewer = { role: "student" | "researcher" | "admin" | null; institutionId: string | null } | null;

/**
 * The university a viewer's lists are limited to. `undefined` means no limit:
 * administrators, and visitors who are not signed in and are browsing the
 * public listings. `null` means a signed-in account with no university, which
 * sees nothing rather than everything.
 */
export function portalScope(viewer: Viewer): string | null | undefined {
  if (!viewer || viewer.role === "admin") return undefined;
  return viewer.institutionId ?? null;
}

/** Whether a signed-in account may act on something that belongs to a university. */
export function inPortal(viewer: Viewer, institutionId: string | null): boolean {
  const scope = portalScope(viewer);
  if (scope === undefined) return true;
  return scope !== null && scope === institutionId;
}

export const OTHER_UNIVERSITY_MESSAGE =
  "This position belongs to another university's portal. You can apply to positions at your own university.";

export type PortalInstitution = {
  id: string;
  name: string;
  slug: string;
  shortName: string | null;
  location: string | null;
  domains: string[];
  buildingFaculty: boolean;
  openPositions: number;
  openReviews: number;
};

function today(): string {
  return localDay();
}

/**
 * The universities that are open for sign up, with their email domains and how
 * many postings are currently recruiting. Public pages render from this, so a
 * database that cannot be reached returns an empty list instead of an error
 * page.
 */
export async function listPortalInstitutions(): Promise<PortalInstitution[]> {
  try {
    const rows = await db
      .select({
        id: institutions.id,
        name: institutions.name,
        slug: institutions.slug,
        shortName: institutions.shortName,
        location: institutions.location,
        buildingFaculty: institutions.buildingFaculty,
      })
      .from(institutions)
      .where(eq(institutions.active, true))
      .orderBy(asc(institutions.name));
    if (rows.length === 0) return [];

    const [domainRows, countRows] = await Promise.all([
      db
        .select({ institutionId: institutionEmailDomains.institutionId, domain: institutionEmailDomains.domain })
        .from(institutionEmailDomains)
        .orderBy(asc(institutionEmailDomains.createdAt), asc(institutionEmailDomains.domain)),
      db
        .select({
          institutionId: opportunities.institutionId,
          kind: opportunities.kind,
          total: sql<number>`count(*)::int`,
        })
        .from(opportunities)
        .where(
          and(
            eq(opportunities.status, "published"),
            or(isNull(opportunities.deadline), gte(opportunities.deadline, today())),
          ),
        )
        .groupBy(opportunities.institutionId, opportunities.kind),
    ]);

    return rows.map((row) => {
      const domains = domainRows.filter((entry) => entry.institutionId === row.id).map((entry) => entry.domain);
      const counts = countRows.filter((entry) => entry.institutionId === row.id);
      return {
        ...row,
        // The shortest domain is the one people know; affiliates follow it.
        domains: [...domains].sort((a, b) => a.length - b.length || a.localeCompare(b)),
        openPositions: counts.find((entry) => entry.kind === "research_position")?.total ?? 0,
        openReviews: counts.find((entry) => entry.kind === "review_project")?.total ?? 0,
      };
    });
  } catch (error) {
    log.error("portal_institutions_unavailable", { error: String(error) });
    return [];
  }
}

export async function loadPortalInstitution(slug: string): Promise<PortalInstitution | null> {
  const all = await listPortalInstitutions();
  return all.find((institution) => institution.slug === slug) ?? null;
}

/** Names joined for a sentence: "McMaster University and Western University". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}
