"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/field";
import type { ActionResult } from "@/lib/errors";
import { chooseInstitutionAction } from "./actions";

type Option = { id: string; name: string; location: string | null; domains: string[] };

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={pending}>
      {pending ? "Saving" : "Continue"}
    </Button>
  );
}

export function UniversityChoice({ email, options }: { email: string; options: Option[] }) {
  const [state, action] = useActionState<ActionResult | null, FormData>(chooseInstitutionAction, null);

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-14 sm:px-6">
      <p className="text-[12px] font-medium text-subtle">Before you start</p>
      <h1 className="mt-3 font-display text-[32px] text-ink" style={{ letterSpacing: "-0.6px", lineHeight: 1.15 }}>
        Which university are you at?
      </h1>
      <p className="mt-3 text-[15px] leading-7 text-muted">
        Signed in as {email}. That address does not tell us which university you belong to, so choose it here. Each
        university has its own portal: you will see the positions, researchers, and students at the one you choose. It
        cannot be changed afterwards without writing to hello@myresearchbridge.com.
      </p>

      <form action={action} className="mt-8 flex flex-col gap-4">
        <FormError>{state?.ok === false ? state.error : null}</FormError>

        {options.length === 0 ? (
          <p className="rounded-[12px] border border-line bg-white p-5 text-[14px] leading-6 text-muted">
            No university is open for sign up right now. Write to hello@myresearchbridge.com and we will let you know
            when yours is.
          </p>
        ) : (
          <fieldset className="flex flex-col gap-3">
            <legend className="sr-only">Choose your university</legend>
            {options.map((option) => (
              <label
                key={option.id}
                htmlFor={`institution-${option.id}`}
                className="flex cursor-pointer gap-4 rounded-[12px] border border-line bg-white p-5 transition-colors hover:border-forest/45 has-[:checked]:border-forest has-[:checked]:bg-moss/40"
              >
                <input
                  id={`institution-${option.id}`}
                  type="radio"
                  name="institutionId"
                  value={option.id}
                  required
                  className="mt-1 size-4 shrink-0 accent-[#1d4436]"
                />
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <Landmark className="size-4 text-forest" aria-hidden="true" />
                    <span className="font-display text-[19px] text-ink">{option.name}</span>
                  </span>
                  <span className="mt-1.5 block text-[14px] leading-6 text-muted">
                    {[option.location, option.domains.length > 0 ? `University email: @${option.domains[0]}` : null]
                      .filter(Boolean)
                      .join(". ")}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {options.length > 0 ? (
          <div className="mt-2">
            <Submit />
          </div>
        ) : null}
      </form>
    </div>
  );
}
