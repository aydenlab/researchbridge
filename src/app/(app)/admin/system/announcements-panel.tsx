"use client";

import { useActionState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/errors";
import type { AnnouncementState } from "@/lib/notifications/announcements";
import { announcementAction } from "./announcement-actions";

function Announcement({ item, connected }: { item: AnnouncementState; connected: boolean }) {
  const [result, action, pending] = useActionState<ActionResult | null, FormData>(announcementAction, null);
  const running = item.status === "running";
  const label = running ? (item.left === 0 ? "Up to date" : "Sending") : item.status === "paused" ? "Paused" : "Not started";

  return (
    <li className="space-y-3 px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[15px] font-medium text-ink">{item.title}</h3>
        <Badge tone={running ? "ok" : item.stopped ? "bad" : "neutral"}>{label}</Badge>
      </div>
      <p className="text-[13px] text-muted">
        {item.sent} sent, {item.left} left{item.failed > 0 ? `, ${item.failed} not confirmed` : ""}. Up to {item.perDay} a day.
      </p>
      {item.stopped ? (
        <p role="alert" className="text-[13px] leading-6 text-bad">
          Stopped because Gmail did not accept an email. Send a test, then start it again.
        </p>
      ) : null}
      <details className="rounded-[10px] border border-line px-4 py-3">
        <summary className="cursor-pointer text-[13px] text-ink">Read the email</summary>
        <p className="mt-3 text-[13.5px] font-medium text-ink">{item.subject}</p>
        <p className="mt-2 whitespace-pre-line break-words text-[13.5px] leading-6 text-muted">{item.preview}</p>
      </details>
      <form action={action} className="flex flex-wrap items-center gap-2.5">
        <input type="hidden" name="key" value={item.key} />
        <Button
          type="submit"
          name="step"
          value={running ? "pause" : "start"}
          size="sm"
          variant={running ? "outline" : undefined}
          disabled={pending || (!running && (!connected || item.waitingFor !== null))}
        >
          {running ? "Pause" : "Start"}
        </Button>
        <Button type="submit" name="step" value="test" size="sm" variant="outline" disabled={pending || !connected}>
          Send me a test
        </Button>
      </form>
      {item.waitingFor ? <p className="text-[12.5px] text-subtle">Can start once {item.waitingFor} has reached everyone.</p> : null}
      {!connected ? <p className="text-[12.5px] text-subtle">Connect Gmail above first.</p> : null}
      {result ? (
        <p role={result.ok ? "status" : "alert"} className={`text-[13px] ${result.ok ? "text-ok" : "text-bad"}`}>
          {result.ok ? result.message : result.error}
        </p>
      ) : null}
    </li>
  );
}

export function AnnouncementsPanel({ items, connected }: { items: AnnouncementState[]; connected: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((item) => (
        <Announcement key={item.key} item={item} connected={connected} />
      ))}
    </ul>
  );
}
