import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { canManageSending } from "@/lib/auth/permissions";
import { getSessionUser } from "@/lib/auth/session";
import { gmailAuthUrl, gmailConfigured } from "@/lib/email/gmail";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.redirect(new URL("/signin", env.APP_URL));
  if (!canManageSending(user)) return NextResponse.redirect(new URL("/forbidden", env.APP_URL));
  if (!gmailConfigured()) return NextResponse.redirect(new URL("/admin/system?gmail=not_configured#sending", env.APP_URL));

  const state = crypto.randomBytes(24).toString("base64url");
  const response = NextResponse.redirect(gmailAuthUrl(state));
  response.cookies.set("rb_gmail_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.APP_URL.startsWith("https://"),
    path: "/api/admin/email/google",
    maxAge: 600,
  });
  return response;
}
