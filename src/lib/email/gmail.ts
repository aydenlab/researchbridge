import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db, emailConnections } from "@/db";
import { env } from "@/lib/env";
import { log } from "@/lib/log";
import type { EmailMessage, EmailResult } from "./types";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
const TIMEOUT_MS = 10_000;
const PRIMARY = "primary";

export type GmailConnection = typeof emailConnections.$inferSelect;

export function gmailConfigured(): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function gmailRedirectUri(): string {
  return new URL("/api/admin/email/google/callback", env.APP_URL).toString();
}

function encryptionKey(): Buffer {
  return Buffer.from(crypto.hkdfSync("sha256", env.SESSION_SECRET, "", "gmail-refresh-token", 32));
}

export function encryptToken(token: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const body = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((part) => part.toString("base64url")).join(".");
}

export function decryptToken(value: string): string {
  const [iv, tag, body] = value.split(".").map((part) => Buffer.from(part, "base64url"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

export function gmailAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: gmailRedirectUri(),
    response_type: "code",
    scope: `openid email ${SEND_SCOPE}`,
    access_type: "offline",
    // Google only returns a refresh token when it asks for consent again.
    prompt: "select_account consent",
    state,
  });
  return `${AUTH_URL}?${params}`;
}

async function requestToken(params: Record<string, string>) {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID ?? "",
      client_secret: env.GOOGLE_CLIENT_SECRET ?? "",
      ...params,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
  };
  if (!response.ok || !body.access_token) throw new Error(body.error ?? `token_status_${response.status}`);
  return { ...body, access_token: body.access_token };
}

export type ConnectError = "failed" | "no_permission" | "no_refresh_token";

/** Finishes the Google consent screen: swaps the code for a token and stores it. */
export async function connectGmail(
  code: string,
  userId: string,
): Promise<{ ok: true; email: string } | { ok: false; error: ConnectError }> {
  try {
    const token = await requestToken({ code, redirect_uri: gmailRedirectUri(), grant_type: "authorization_code" });
    // Google lets a person untick the sending permission and still continue.
    if (!token.scope?.split(" ").includes(SEND_SCOPE)) return { ok: false, error: "no_permission" };
    if (!token.refresh_token) return { ok: false, error: "no_refresh_token" };

    const profile = await fetch(USERINFO_URL, {
      headers: { Authorization: `Bearer ${token.access_token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const { email } = (await profile.json()) as { email?: string };
    if (!profile.ok || !email) return { ok: false, error: "failed" };

    const values = {
      googleEmail: email.toLowerCase(),
      encryptedRefreshToken: encryptToken(token.refresh_token),
      connectedBy: userId,
      connectedAt: new Date(),
      lastError: null,
      lastErrorAt: null,
    };
    await db
      .insert(emailConnections)
      .values({ id: PRIMARY, ...values })
      .onConflictDoUpdate({ target: emailConnections.id, set: values });
    return { ok: true, email: values.googleEmail };
  } catch (error) {
    log.error("gmail_connect_failed", { error: String(error) });
    return { ok: false, error: "failed" };
  }
}

/**
 * Forgets the account here and leaves the grant alone at Google. The OAuth
 * client is shared with another product, and revoking a token ends every grant
 * that person has given the client, so it would disconnect them there too.
 */
export async function disconnectGmail(): Promise<void> {
  await db.delete(emailConnections).where(eq(emailConnections.id, PRIMARY));
}

/** The connected account, or null when there is none or Google is not set up. */
export async function loadGmailConnection(): Promise<GmailConnection | null> {
  if (!gmailConfigured()) return null;
  try {
    const [row] = await db.select().from(emailConnections).where(eq(emailConnections.id, PRIMARY)).limit(1);
    return row ?? null;
  } catch (error) {
    log.error("gmail_connection_unavailable", { error: String(error) });
    return null;
  }
}

function headerText(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ").trim();
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  // An encoded word may be at most 75 characters, so long text is split up.
  const words: string[] = [];
  let chunk = "";
  for (const character of clean) {
    if (Buffer.byteLength(chunk + character) > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += character;
  }
  words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word).toString("base64")}?=`).join("\r\n ");
}

/** EMAIL_FROM when it is the connected account, otherwise that account's own address. */
export function gmailFrom(googleEmail: string): string {
  const configured = /<([^>]+)>/.exec(env.EMAIL_FROM)?.[1] ?? env.EMAIL_FROM;
  return configured.trim().toLowerCase() === googleEmail ? env.EMAIL_FROM : `ResearchBridge <${googleEmail}>`;
}

export function buildMime(from: string, message: EmailMessage): string {
  const part = (type: string, body: string) => [
    `Content-Type: ${type}; charset=utf-8`,
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(body).toString("base64").replace(/(.{76})(?=.)/g, "$1\r\n"),
  ];
  const address = (value: string) => value.replace(/[\r\n]+/g, " ").trim();
  const headers = [
    `From: ${address(from)}`,
    `To: ${address(message.to)}`,
    ...(message.replyTo ? [`Reply-To: ${address(message.replyTo)}`] : []),
    `Subject: ${headerText(message.subject)}`,
    "MIME-Version: 1.0",
  ];
  if (!message.html) return [...headers, ...part("text/plain", message.text)].join("\r\n");

  const boundary = `rb_${crypto.randomBytes(12).toString("hex")}`;
  return [
    ...headers,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    ...part("text/plain", message.text),
    `--${boundary}`,
    ...part("text/html", message.html),
    `--${boundary}--`,
  ].join("\r\n");
}

/** Access tokens last about an hour, so one is reused until shortly before then. */
let cached: { refreshToken: string; accessToken: string; expiresAt: number } | null = null;

async function accessTokenFor(connection: GmailConnection): Promise<string> {
  const key = connection.encryptedRefreshToken;
  if (cached?.refreshToken === key && cached.expiresAt > Date.now()) return cached.accessToken;
  const token = await requestToken({ refresh_token: decryptToken(key), grant_type: "refresh_token" });
  cached = {
    refreshToken: key,
    accessToken: token.access_token,
    expiresAt: Date.now() + ((token.expires_in ?? 3600) - 120) * 1000,
  };
  return token.access_token;
}

async function deliver(connection: GmailConnection, message: EmailMessage): Promise<EmailResult> {
  try {
    const accessToken = await accessTokenFor(connection);
    const raw = Buffer.from(buildMime(gmailFrom(connection.googleEmail), message)).toString("base64url");
    const response = await fetch(SEND_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      if (response.status === 401) cached = null;
      const detail = (await response.text().catch(() => "")).slice(0, 500);
      log.error("gmail_request_rejected", { status: response.status, detail });
      return { ok: false, error: `gmail_status_${response.status}` };
    }
    const body = (await response.json()) as { id?: string };
    return { ok: true, id: body.id };
  } catch (error) {
    // invalid_grant means Google ended the connection, usually because the
    // password changed or access was removed. Only reconnecting fixes it.
    const reason = error instanceof Error && error.message === "invalid_grant" ? "gmail_disconnected" : "gmail_unreachable";
    log.error("gmail_send_failed", { reason, error: String(error) });
    return { ok: false, error: reason };
  }
}

export async function sendThroughGmail(connection: GmailConnection, message: EmailMessage): Promise<EmailResult> {
  const result = await deliver(connection, message);
  const failure = result.ok ? null : result.error;
  if (failure !== connection.lastError) {
    await db
      .update(emailConnections)
      .set({ lastError: failure, lastErrorAt: failure ? new Date() : null })
      .where(eq(emailConnections.encryptedRefreshToken, connection.encryptedRefreshToken))
      .catch((error: unknown) => log.error("gmail_status_not_saved", { error: String(error) }));
  }
  return result;
}
