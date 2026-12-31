export type PersonRole = "student" | "researcher" | "admin" | null;

export type Viewable = { id: string; role: PersonRole; institutionId: string | null };

/** The person looking. A session carries the verification status with it. */
export type Viewer = Viewable & { researcherVerification?: string | null };

/**
 * Who a signed-in account is allowed to browse.
 *
 * The two sides of the platform look for each other, never at themselves: a
 * student is not a candidate for another student, and a researcher is not a
 * supervisor for another researcher. Hiding same-role accounts everywhere,
 * rather than only on the directory pages, keeps the follow graph and the inbox
 * pointed across the divide instead of drifting into a peer feed.
 *
 * A researcher sees students only once verified. The role is self-declared at
 * sign up, so until then it is a claim and not a reason to be shown anybody.
 *
 * Each university is its own portal, so the other side has to be at the same
 * university as well. A Western student never sees a McMaster researcher, and
 * the follow, referral, and message paths all run through this check.
 *
 * Admins see everyone, because moderating requires it, and everyone can see an
 * admin so a message from support is never a conversation with a blank.
 */
export function canViewPerson(viewer: Viewer, target: Viewable): boolean {
  if (viewer.id === target.id) return true;
  if (viewer.role === "admin") return true;
  if (!viewer.role || !target.role) return false;
  if (viewer.role === target.role) return false;
  if (target.role === "admin") return true;
  if (
    viewer.role === "researcher" &&
    viewer.researcherVerification !== undefined &&
    viewer.researcherVerification !== "verified"
  ) {
    return false;
  }
  return sameInstitution(viewer.institutionId, target.institutionId);
}

/** Two accounts in the same university's portal. No university matches nothing. */
export function sameInstitution(a: string | null, b: string | null): boolean {
  return a !== null && a === b;
}

/** The counterpart side of the platform, or null when the viewer sees both. */
export function counterpartRole(role: PersonRole): "student" | "researcher" | null {
  if (role === "student") return "researcher";
  if (role === "researcher") return "student";
  return null;
}

export const SAME_ROLE_MESSAGE_REASON =
  "ResearchBridge connects students with researchers, so this account is not one you can write to.";

export const OTHER_UNIVERSITY_MESSAGE_REASON =
  "This person is in another university's portal. You can write to students and researchers at your own university.";
