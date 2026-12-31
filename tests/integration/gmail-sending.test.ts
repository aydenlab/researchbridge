import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, emailConnections } from "@/db";
import type { EmailMessage } from "@/lib/email/types";
import { createResearcher } from "../fixtures";

const backup = vi.hoisted(() => ({ name: "resend", sent: [] as string[] }));
vi.mock("@/lib/env", async (original) => {
  const actual = await original<typeof import("@/lib/env")>();
  return { ...actual, env: { ...actual.env, GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" } };
});
vi.mock("@/lib/email/providers", () => ({
  resolveProvider: () => ({
    name: backup.name,
    send: async (message: EmailMessage) => {
      backup.sent.push(message.to);
      return { ok: true };
    },
  }),
}));

const gmail = await import("@/lib/email/gmail");
const { sendEmail } = await import("@/lib/email");

const MESSAGE: EmailMessage = { to: "student@mcmaster.ca", subject: "Your code", text: "123456", html: "<b>123456</b>" };
const SCOPE = "openid email https://www.googleapis.com/auth/gmail.send";
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let calls: { url: string; init?: RequestInit }[] = [];
function google(answers: { token?: () => Response; send?: () => Response }) {
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes("/token")) return answers.token?.() ?? reply({ access_token: "access", expires_in: 3600 });
    if (url.includes("userinfo")) return reply({ email: "Hello@myresearchbridge.com" });
    return answers.send?.() ?? reply({ id: "gmail-1" });
  });
}

async function connect(refreshToken: string) {
  await db.insert(emailConnections).values({
    googleEmail: "hello@myresearchbridge.com",
    encryptedRefreshToken: gmail.encryptToken(refreshToken),
  });
}

describe("sending through Gmail", () => {
  beforeEach(async () => {
    calls = [];
    backup.sent.length = 0;
    backup.name = "resend";
    await db.delete(emailConnections);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("uses the usual provider until an account is connected", async () => {
    google({});
    expect((await sendEmail(MESSAGE)).ok).toBe(true);
    expect(backup.sent).toEqual([MESSAGE.to]);
    expect(calls).toHaveLength(0);
  });

  it("sends through the connected account and nowhere else", async () => {
    google({});
    await connect("refresh-a");
    expect(await sendEmail(MESSAGE)).toEqual({ ok: true, id: "gmail-1" });
    await sendEmail(MESSAGE);
    expect(backup.sent).toHaveLength(0);
    expect(calls.filter((call) => call.url.includes("/token"))).toHaveLength(1);
    const { raw } = JSON.parse(String(calls[1].init?.body)) as { raw: string };
    const mime = Buffer.from(raw, "base64url").toString();
    expect(mime).toContain("From: ResearchBridge <hello@myresearchbridge.com>");
    expect(mime).toContain("To: student@mcmaster.ca");
  });

  it("falls back when Google ends the connection, and records it", async () => {
    google({ token: () => reply({ error: "invalid_grant" }, 400) });
    await connect("refresh-b");
    expect((await sendEmail(MESSAGE)).ok).toBe(true);
    expect(backup.sent).toEqual([MESSAGE.to]);
    expect((await db.select().from(emailConnections))[0].lastError).toBe("gmail_disconnected");

    google({});
    await sendEmail(MESSAGE);
    expect(backup.sent).toHaveLength(1);
    expect((await db.select().from(emailConnections))[0].lastError).toBeNull();
  });

  it("reports a failure instead of pretending the console delivered it", async () => {
    backup.name = "console";
    google({ send: () => reply({}, 429) });
    await connect("refresh-c");
    expect(await sendEmail(MESSAGE)).toEqual({ ok: false, error: "gmail_status_429" });
    expect(backup.sent).toHaveLength(0);
  });

  it("stores the token encrypted, and replaces the account on reconnect", async () => {
    const owner = await createResearcher();
    google({ token: () => reply({ access_token: "access", refresh_token: "refresh-secret", scope: SCOPE }) });
    expect(await gmail.connectGmail("code", owner.id)).toEqual({ ok: true, email: "hello@myresearchbridge.com" });
    await gmail.connectGmail("code", owner.id);
    const rows = await db.select().from(emailConnections);
    expect(rows).toHaveLength(1);
    expect(rows[0].encryptedRefreshToken).not.toContain("refresh-secret");
    expect(gmail.decryptToken(rows[0].encryptedRefreshToken)).toBe("refresh-secret");
  });

  it("refuses a connection without permission to send", async () => {
    const owner = await createResearcher();
    google({ token: () => reply({ access_token: "access", refresh_token: "refresh", scope: "openid email" }) });
    expect(await gmail.connectGmail("code", owner.id)).toEqual({ ok: false, error: "no_permission" });
    expect(await db.select().from(emailConnections)).toHaveLength(0);
  });

  it("does not let a subject or address add headers", () => {
    const mime = gmail.buildMime("ResearchBridge <a@b.ca>", {
      to: "x@y.ca\r\nBcc: z@z.ca",
      subject: "Hi\r\nBcc: z@z.ca",
      text: "Body",
    });
    expect(mime).not.toMatch(/^Bcc:/m);
    expect(gmail.buildMime("a@b.ca", { to: "x@y.ca", subject: "Café ouvert", text: "x" })).toContain("Subject: =?UTF-8?B?");
  });

  it("names the connected address when it is not the configured sender", () => {
    expect(gmail.gmailFrom("someone@gmail.com")).toBe("ResearchBridge <someone@gmail.com>");
  });
});

describe("who may choose the sending account", () => {
  it("is limited to owners named on the server", async () => {
    const { canManageSending } = await import("@/lib/auth/permissions");
    const { isBootstrapAdmin } = await import("@/lib/env");
    const promoted = { role: "admin", email: "promoted@mcmaster.ca" } as never;
    expect(isBootstrapAdmin("promoted@mcmaster.ca")).toBe(false);
    expect(canManageSending(promoted)).toBe(false);
  });
});
