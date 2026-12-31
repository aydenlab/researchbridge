import type { Metadata } from "next";
import Link from "next/link";
import { AdminPanel, DataTable, UniversityTabs } from "@/components/app/admin-ui";
import { PageHeader } from "@/components/app/page-header";
import { StatusPill } from "@/components/app/status-pill";
import { ButtonLink } from "@/components/ui/button";
import { canReadAllApplications, requireAdmin } from "@/lib/auth/permissions";
import type { ApplicationStatus } from "@/lib/application-status";
import { formatShortDate } from "@/lib/format";
import { adminApplications } from "@/lib/queries/admin";
import { listPortalInstitutions } from "@/lib/institutions";

export const metadata: Metadata = {
  title: "Applications",
  robots: { index: false, follow: false },
};

export default async function AdminApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ university?: string }>;
}) {
  const user = await requireAdmin();
  const { university } = await searchParams;
  const [rows, portals] = await Promise.all([adminApplications(university), listPortalInstitutions()]);
  const canRead = canReadAllApplications(user);

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader
        eyebrow="Admin"
        title="Applications"
        lede={
          canRead
            ? "Open any application to read it in full. Private researcher notes are not shown."
            : "Aggregate visibility for pilot operations. Written responses and private researcher notes are not shown here."
        }
        actions={
          <>
            <ButtonLink href="/admin/acceptances" variant="outline">
              Who was accepted
            </ButtonLink>
            <ButtonLink href="/api/admin/export?dataset=applications" variant="outline">
              Export CSV
            </ButtonLink>
          </>
        }
      />

      <div className="mb-4">
        <UniversityTabs base="/admin/applications" current={university ?? ""} universities={portals} />
      </div>

      <AdminPanel title="Submitted applications" description={`${rows.length} shown, newest first`}>
        <DataTable
          caption="Applications across the pilot"
          empty="No applications have been submitted yet."
          columns={["Student", "Position", "Researcher", "Institution", "Submitted", "Status"]}
          rows={rows.map((row) => [
            <div key={`${row.id}-student`}>
              {canRead ? (
                <Link
                  href={`/admin/applications/${row.id}`}
                  className="text-[13.5px] font-medium text-ink underline decoration-line-strong underline-offset-4 hover:text-forest"
                >
                  {row.studentFirst} {row.studentLast}
                </Link>
              ) : (
                <p className="text-[13.5px] font-medium text-ink">
                  {row.studentFirst} {row.studentLast}
                </p>
              )}
              <p className="mt-0.5 text-[12px] text-subtle">{row.studentProgram ?? "Program not set"}</p>
            </div>,
            row.opportunityTitle,
            `${row.researcherFirst} ${row.researcherLast}`,
            row.institutionName,
            formatShortDate(row.submittedAt),
            <StatusPill key={`${row.id}-status`} status={row.status as ApplicationStatus} />,
          ])}
        />
      </AdminPanel>

      {canRead ? null : (
        <p className="mt-5 text-[12.5px] leading-6 text-subtle">
          Application text, uploaded files, and researcher notes are deliberately excluded from this view and from broad
          exports. Access them only through the researcher review flow where the access is scoped to a single position.
        </p>
      )}
    </div>
  );
}
