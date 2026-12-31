"use client";

import { useActionState } from "react";
import { Button, ButtonAnchor } from "@/components/ui/button";
import type { ActionResult } from "@/lib/errors";
import { disconnectGmailAction, sendGmailTestAction } from "./sending-actions";

export type SendingState = {
  configured: boolean;
  email: string | null;
  connectedOn: string | null;
  broken: boolean;
  /** Null when nothing would take over if Gmail stopped working. */
  backup: string | null;
  redirectUri: string;
};

const RESULTS: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Gmail is connected. Send a test to make sure it works." },
  cancelled: { ok: false, text: "You cancelled on the Google screen, so nothing changed." },
  no_permission: { ok: false, text: "Google did not give permission to send email. Connect again and leave that box ticked." },
  no_refresh_token: { ok: false, text: "Google did not finish the connection. Try connecting again." },
  not_configured: { ok: false, text: "The Google client is not set up on this server yet." },
  failed: { ok: false, text: "The connection did not work. Try again." },
};

function Notice({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <p
      role={ok ? "status" : "alert"}
      className={`rounded-[10px] px-4 py-3 text-[13px] leading-6 ${ok ? "bg-moss text-forest" : "bg-shell text-ink"}`}
    >
      {children}
    </p>
  );
}

export function SendingPanel({ state, result }: { state: SendingState; result?: string }) {
  const [test, testAction, testing] = useActionState<ActionResult | null, FormData>(sendGmailTestAction, null);
  const [removed, disconnectAction, disconnecting] = useActionState<ActionResult | null, FormData>(disconnectGmailAction, null);
  const outcome = result ? RESULTS[result] : undefined;
  const latest = removed ?? test;

  return (
    <div className="space-y-4 px-5 py-5">
      {latest ? (
        <Notice ok={latest.ok}>{latest.ok ? latest.message : latest.error}</Notice>
      ) : outcome ? (
        <Notice ok={outcome.ok}>{outcome.text}</Notice>
      ) : null}

      {!state.configured ? (
        <p className="text-[13.5px] leading-6 text-muted">
          Set <code className="text-ink">GOOGLE_CLIENT_ID</code> and <code className="text-ink">GOOGLE_CLIENT_SECRET</code>{" "}
          on the server to connect a Gmail account.
        </p>
      ) : state.email ? (
        <>
          <div>
            <p className="break-words text-[15px] font-medium text-ink">{state.email}</p>
            <p className="mt-1 text-[13px] text-muted">
              Connected {state.connectedOn}. Email goes out from this address and is kept in its Sent folder.
            </p>
          </div>
          {state.broken ? (
            <Notice ok={false}>
              Gmail refused the last email.{" "}
              {state.backup ? `${state.backup} is sending instead.` : "Email is not going out, including sign-in codes."}{" "}
              Connect the account again to fix it.
            </Notice>
          ) : null}
          <div className="flex flex-wrap gap-2.5">
            <form action={testAction}>
              <Button type="submit" size="sm" disabled={testing}>
                {testing ? "Sending" : "Send a test"}
              </Button>
            </form>
            <ButtonAnchor href="/api/admin/email/google" size="sm" variant="outline">
              Connect again
            </ButtonAnchor>
            <form action={disconnectAction}>
              <Button type="submit" size="sm" variant="outline" disabled={disconnecting}>
                {disconnecting ? "Disconnecting" : "Disconnect"}
              </Button>
            </form>
          </div>
        </>
      ) : (
        <>
          <p className="text-[13.5px] leading-6 text-muted">
            Choose the account people should see as the sender. {state.backup ? `Until then, ${state.backup} sends everything.` : ""}
          </p>
          <ButtonAnchor href="/api/admin/email/google" size="sm">
            Connect Gmail
          </ButtonAnchor>
        </>
      )}

      <div className="space-y-2 border-t border-line pt-4 text-[12.5px] leading-5 text-subtle">
        <p>
          Sign-in codes are kept in the Sent folder too, so only connect an account that nobody else can open.{" "}
          {state.backup ? `If Gmail refuses an email, ${state.backup} sends it.` : ""}
        </p>
        <p>
          Redirect address for the Google client: <code className="break-all text-muted">{state.redirectUri}</code>
        </p>
      </div>
    </div>
  );
}
