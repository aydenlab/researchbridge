"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { FormError, FormNote, Select } from "@/components/ui/field";
import type { ActionResult } from "@/lib/errors";
import { saveApplicantEmailSettingAction } from "./notification-actions";

export function EmailSettings({
  every,
  options,
}: {
  every: number;
  options: readonly { value: number; label: string }[];
}) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(
    saveApplicantEmailSettingAction,
    null,
  );

  return (
    <form action={action} className="flex flex-col gap-3">
      <label htmlFor="applicantEmailEvery" className="text-[13px] font-medium text-ink">
        Email me about new applications
      </label>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {/* Keyed so the saved value survives React resetting the form after the action. */}
        <Select
          key={every}
          id="applicantEmailEvery"
          name="applicantEmailEvery"
          defaultValue={every}
          aria-describedby="applicantEmailEvery-hint"
          className="sm:max-w-[280px]"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Save"}
        </Button>
      </div>
      <p id="applicantEmailEvery-hint" className="text-[12.5px] leading-5 text-muted">
        Counted across all of your positions. The weekly summary still covers anything in between, and every
        application appears in your notifications straight away.
      </p>
      <FormError>{state?.ok === false ? state.error : null}</FormError>
      {state?.ok ? <FormNote>{state.message}</FormNote> : null}
    </form>
  );
}
