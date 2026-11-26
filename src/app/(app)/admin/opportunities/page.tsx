import type { Metadata } from "next";
import Link from "next/link";
import { AdminPanel, DataTable, FilterTabs, UniversityTabs } from "@/components/app/admin-ui";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { canReadAllApplications, requireAdmin } from "@/lib/auth/permissions";
import { formatShortDate } from "@/lib/format";
import { OPPORTUNITY_STATUS_LABELS, labelOr } from "@/lib/labels";
import { adminOpportunities } from "@/lib/queries/admin";
import { listPortalInstitutions } from "@/lib/institutions";
import { ModerationControls } from "./moderation-controls";
import { arrangementLabel } from "@/lib/future-opportunity";

export const metadata: Metadata = {
  title: "Opportunities",
  robots: { index: false, follow: false },
};

const TONE = {
  published: "forest",
  pending_review: "gold",
  draft: "outline",
  closed: "neutral",
  unpublished: "warn",
  archived: "neutral",
} as const;

export default async function AdminOpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; university?: string }>;
}) {
  const user = await requireAdmin();
  const canRead = canReadAllApplications(user);
  const { filter, university } = await searchParams;
  const [rows, all, portals] = await Promise.all([
    adminOpportunities(filter, university),
    adminOpportunities(undefined, university),
    listPortalInstitutions(),
  ]);

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader
        eyebrow="Admin"
        title="Opportunities"
        lede="Every listing across the pilot. Unpublishing hides a listing without touching its applications."
        actions={
          <ButtonLink href="/api/admin/export?dataset=opportunities" variant="outline">
            Export CSV
          </ButtonLink>
        }
      />

      <div className="mb-4 flex flex-col gap-3">
        <UniversityTabs base="/admin/opportunities" current={university ?? ""} universities={portals} keep={{ filter }} />
        <FilterTabs
          base="/admin/opportunities"
          current={filter ?? ""}
          keep={{ university }}
          tabs={[
            { value: "", label: "All", count: all.length },
            { value: "pending_review", label: "Awaiting review", count: all.filter((row) => row.status === "pending_review").length },
            { value: "published", label: "Published", count: all.filter((row) => row.status === "published").length },
            { value: "draft", label: "Draft", count: all.filter((row) => row.status === "draft").length },
            { value: "closed", label: "Closed", count: all.filter((row) => row.status === "closed").length },
            { value: "unpublished", label: "Unpublished", count: all.filter((row) => row.status === "unpublished").length },
            { value: "archived", label: "Archived", count: all.filter((row) => row.status === "archived").length },
          ]}
        />
      </div>

      <AdminPanel title="Listings" description={`${rows.length} shown`}>
        <DataTable
          caption="Research opportunities"
          empty="No listings match this filter."
          columns={["Position", "Researcher", "Status", "Applications", "Dates", "Actions"]}
          rows={rows.map((row) => [
            <div key={`${row.id}-title`}>
              <Link
                href={`/opportunities/${row.slug}`}
                className="text-[13.5px] font-medium text-ink underline decoration-transparent underline-offset-4 hover:decoration-line-strong"
              >
                {row.title}
              </Link>
              <p className="mt-0.5 text-[12px] text-subtle">{row.department ?? "Department not set"}</p>
              <p className="mt-0.5 text-[12px] text-muted">{arrangementLabel(row)}</p>
            </div>,
            <div key={`${row.id}-researcher`}>
              <p className="text-[13px] text-ink">
                {row.researcherFirst} {row.researcherLast}
              </p>
              <p className="mt-0.5 text-[12px] text-subtle">{row.institutionName}</p>
            </div>,
            <Badge key={`${row.id}-status`} tone={TONE[row.status]}>
              {labelOr(OPPORTUNITY_STATUS_LABELS, row.status)}
            </Badge>,
            <div key={`${row.id}-apps`} className="text-[13px]">
              <p className="text-ink">{row.applicationCount}</p>
              {canRead && row.applicationCount > 0 ? (
                <Link
                  href={`/admin/opportunities/${row.id}/applicants`}
                  className="text-[12px] text-forest underline decoration-line-strong underline-offset-4 hover:text-ink"
                >
                  Ranked by fit
                </Link>
              ) : null}
              <p className="text-[12px] text-subtle">{row.viewCount} views</p>
            </div>,
            <div key={`${row.id}-dates`} className="text-[12px] leading-5">
              <p>Created {formatShortDate(row.createdAt)}</p>
              {row.publishedAt ? <p className="text-subtle">Published {formatShortDate(row.publishedAt)}</p> : null}
              <p className="text-subtle">Closes {formatShortDate(row.deadline)}</p>
            </div>,
            <ModerationControls key={`${row.id}-actions`} opportunityId={row.id} status={row.status} />,
          ])}
        />
      </AdminPanel>
    </div>
  );
}
