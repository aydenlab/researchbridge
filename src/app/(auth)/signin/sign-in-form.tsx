"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FormError, FormNote, Input } from "@/components/ui/field";
import type { ActionResult } from "@/lib/errors";
import { requestCodeAction, verifyCodeAction, type CodeRequest } from "./actions";

export type SignInUniversity = { name: string; slug: string; domains: string[] };

function SubmitButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" disabled={pending} className="w-full">
      {pending ? pendingLabel : label}
    </Button>
  );
}

export function SignInForm({
  mode = "signin",
  university = null,
  universities = [],
}: {
  mode?: "signin" | "signup";
  /** Set when the person arrived from one university's page. */
  university?: SignInUniversity | null;
  /** Every university open for sign up, so the page can say whose addresses work. */
  universities?: SignInUniversity[];
}) {
  const signup = mode === "signup";
  const [emailState, emailAction] = useActionState<ActionResult<CodeRequest> | null, FormData>(
    requestCodeAction,
    null,
  );
  const [codeState, codeAction] = useActionState<ActionResult | null, FormData>(verifyCodeAction, null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [portalName, setPortalName] = useState<string | null>(null);

  useEffect(() => {
    if (emailState?.ok && emailState.data?.email) {
      setSentTo(emailState.data.email);
      setPortalName(emailState.data.institutionName);
    }
  }, [emailState]);

  const primaryDomain = university?.domains[0] ?? null;
  const switchHref = (slug: string | null) => {
    const base = signup ? "/signup" : "/signin";
    return slug ? `${base}?university=${encodeURIComponent(slug)}` : base;
  };

  if (!sentTo) {
    return (
      <div>
        {university ? (
          <p className="mb-3 text-[12.5px] font-medium text-forest">{university.name}</p>
        ) : null}
        <h1 className="font-display text-[30px] text-ink" style={{ letterSpacing: "-0.5px" }}>
          {signup ? "Create your student account" : "Sign in to ResearchBridge"}
        </h1>
        <p className="mt-3 text-[14.5px] leading-6 text-muted">
          {signup
            ? "Enter your university email. We send a six-digit code to confirm it, then you set up your profile. It is free, and there is no password to remember."
            : "Enter your email address. We send a six-digit code to confirm it is you. There is no password to remember."}
        </p>

        <form action={emailAction} className="mt-8 flex flex-col gap-4">
          <FormError>{emailState?.ok === false ? emailState.error : null}</FormError>

          <Field
            label="Email"
            htmlFor="email"
            required
            hint={
              university && primaryDomain
                ? `Use your ${university.name} address, ending in @${primaryDomain}.`
                : "Use the email address your university issued you."
            }
            error={emailState?.ok === false ? emailState.fieldErrors?.email?.[0] : undefined}
          >
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              placeholder={primaryDomain ? `name@${primaryDomain}` : "name@university.ca"}
              aria-describedby="email-hint"
            />
          </Field>

          <SubmitButton label="Send verification code" pendingLabel="Sending code" />
        </form>

        {universities.length > 0 ? (
          <div className="mb-4 mt-6 rounded-[10px] border border-line bg-shell/70 px-4 py-3.5">
            <p className="text-[12.5px] font-medium text-subtle">Open to</p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {universities.map((entry) => (
                <li key={entry.slug} className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13.5px]">
                  <Link
                    href={switchHref(entry.slug)}
                    aria-current={university?.slug === entry.slug ? "page" : undefined}
                    className="text-ink underline decoration-line-strong underline-offset-4 hover:text-forest aria-[current=page]:font-medium"
                  >
                    {entry.name}
                  </Link>
                  <span className="font-mono text-[12px] text-muted">
                    {entry.domains.map((domain) => `@${domain}`).join(", ")}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2.5 text-[12px] leading-5 text-muted">
              Your email address decides which university&apos;s portal you join. With any other address, such as a
              hospital email, you choose your university once after signing in.
            </p>
          </div>
        ) : null}

        {signup ? (
          <FormNote>
            Already have an account?{" "}
            <Link href="/signin" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
              Sign in
            </Link>
            . Recruiting for a project?{" "}
            <Link href="/researchers/interest" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
              Register interest as a researcher
            </Link>
            .
          </FormNote>
        ) : (
          <FormNote>
            New here?{" "}
            <Link href="/signup" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
              Create a student account
            </Link>{" "}
            or{" "}
            <Link href="/researchers/interest" className="underline decoration-line-strong underline-offset-4 hover:text-ink">
              register interest as a researcher
            </Link>
            .
          </FormNote>
        )}
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setSentTo(null)}
        className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        Use a different email
      </button>

      <h1 className="font-display text-[30px] text-ink" style={{ letterSpacing: "-0.5px" }}>
        Check your email
      </h1>
      <p className="mt-3 text-[14.5px] leading-6 text-muted">
        We sent a six-digit code to <span className="font-medium text-ink">{sentTo}</span>. It expires in ten minutes and
        can be used once.
      </p>
      {portalName ? (
        <p className="mt-2 text-[14.5px] leading-6 text-muted">
          You are signing in to the <span className="font-medium text-ink">{portalName}</span> portal.
        </p>
      ) : null}
      <p className="mt-2 text-[14.5px] leading-6 text-muted">
        Not in your inbox after a minute? Check your spam or junk folder.
      </p>

      <form action={codeAction} className="mt-8 flex flex-col gap-4">
        <FormError>{codeState?.ok === false ? codeState.error : null}</FormError>
        <input type="hidden" name="email" value={sentTo} />
        {signup ? <input type="hidden" name="intent" value="student" /> : null}

        <Field
          label="Verification code"
          htmlFor="code"
          required
          error={codeState?.ok === false ? codeState.fieldErrors?.code?.[0] : undefined}
        >
          <Input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            autoFocus
            placeholder="000000"
            className="text-center font-mono text-[22px] tracking-[0.4em]"
          />
        </Field>

        <SubmitButton label="Verify and continue" pendingLabel="Verifying" />
      </form>

      <form action={emailAction} className="mt-4">
        <input type="hidden" name="email" value={sentTo} />
        <button type="submit" className="text-[13px] text-muted underline decoration-line-strong underline-offset-4 hover:text-ink">
          Send a new code
        </button>
      </form>

      <FormNote>
        In local development, verification codes are printed to the server console instead of being emailed.
      </FormNote>
    </div>
  );
}
