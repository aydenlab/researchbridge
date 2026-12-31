import { Mail, MessageSquare } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";

/** Once a researcher gets in touch, the next move is the student's. This says what it is. */
export function NextSteps({
  researcherId,
  researcherName,
  researcherEmail,
  projectTitle,
  meeting,
  messageSent,
}: {
  researcherId: string;
  researcherName: string;
  researcherEmail: string | null;
  projectTitle: string;
  meeting: boolean;
  /** False when a researcher changed the status without sending anything. */
  messageSent: boolean;
}) {
  return (
    <div className="mt-4 rounded-[10px] border border-[#c2dccc] bg-moss px-4 py-4">
      <h3 className="text-[15px] font-medium text-forest">What to do next</h3>
      <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-[14px] leading-6 text-forest/85">
        <li>
          {meeting
            ? `Agree a time with ${researcherName} if you have not already.`
            : `Write to ${researcherName} with a few times you are free to talk.`}
        </li>
        <li>
          {messageSent
            ? "Look for their email in your university inbox, and check spam if you cannot see it."
            : "You do not need to wait for them to write first. Use one of the buttons below."}
        </li>
        <li>If they offer you the position, this page will change to Accepted and we will email you.</li>
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        {researcherEmail ? (
          <ButtonLink href={`mailto:${researcherEmail}?subject=${encodeURIComponent(projectTitle)}`}>
            <Mail aria-hidden="true" />
            Email them
          </ButtonLink>
        ) : null}
        <ButtonLink href={`/messages/${researcherId}`} variant="outline">
          <MessageSquare aria-hidden="true" />
          Message on ResearchBridge
        </ButtonLink>
      </div>
    </div>
  );
}
