import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/permissions";
import { listPortalInstitutions } from "@/lib/institutions";
import { UniversityChoice } from "./university-choice";

export const metadata: Metadata = {
  title: "Choose your university",
  robots: { index: false, follow: false },
};

export default async function UniversityChoicePage() {
  const user = await requireUser();
  if (user.role === "admin") redirect("/admin");
  if (user.institutionId) redirect("/onboarding");

  const options = await listPortalInstitutions();
  return (
    <UniversityChoice
      email={user.email}
      options={options.map((option) => ({
        id: option.id,
        name: option.name,
        location: option.location,
        domains: option.domains,
      }))}
    />
  );
}
