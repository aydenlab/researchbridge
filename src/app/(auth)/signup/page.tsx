import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { listPortalInstitutions } from "@/lib/institutions";
import { SignInForm } from "../signin/sign-in-form";

export const metadata: Metadata = {
  title: "Sign up",
  description: "Create a free ResearchBridge student account with your university email.",
  alternates: { canonical: "/signup" },
};

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ university?: string | string[] }>;
}) {
  const user = await getSessionUser();
  if (user) {
    if (!user.role) redirect("/onboarding");
    if (!user.onboardingCompletedAt && user.role !== "admin") {
      redirect(user.role === "researcher" ? "/onboarding/researcher" : "/onboarding/student");
    }
    redirect(user.role === "admin" ? "/admin" : user.role === "researcher" ? "/researcher" : "/dashboard");
  }

  const { university } = await searchParams;
  const universities = (await listPortalInstitutions()).map(({ name, slug, domains }) => ({ name, slug, domains }));
  const chosen = universities.find((entry) => entry.slug === university) ?? null;

  return <SignInForm mode="signup" university={chosen} universities={universities} />;
}
