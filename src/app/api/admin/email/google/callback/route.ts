import { type NextRequest, NextResponse } from "next/server";
import { canManageSending } from "@/lib/auth/permissions";
import { getSessionUser } from "@/lib/auth/session";
import { connectGmail, gmailConfigured } from "@/lib/email/gmail";
import { env } from "@/lib/env";
import { recordAudit } from "@/lib/events";

export const dynamic = "force-dynamic";

function finish(result: string) {
  const response = NextResponse.redirect(new URL(`/admin/system?gmail=${result}#sending`, env.APP_URL));
  response.cookies.set("rb_gmail_state", "", { path: "/api/admin/email/google", maxAge: 0 });
  return response;
}

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(new URL("/signin", env.APP_URL));
  if (!canManageSending(user)) return NextResponse.redirect(new URL("/forbidden", env.APP_URL));
  if (!gmailConfigured()) return finish("not_configured");

  const params = request.nextUrl.searchParams;
  if (params.get("error") === "access_denied") return finish("cancelled");

  // Without a matching state, a link could connect somebody else's mailbox.
  const expected = request.cookies.get("rb_gmail_state")?.value;
  const code = params.get("code");
  if (!code || !expected || params.get("state") !== expected) return finish("failed");

  const result = await connectGmail(code, user.id);
  if (!result.ok) return finish(result.error);
  await recordAudit({ actorId: user.id, action: "gmail_connected", subjectType: "email", detail: { email: result.email } });
  return finish("connected");
}
