"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Wordmark } from "./brand";

const LINKS = [
  { href: "/opportunities", label: "Find Research" },
  { href: "/universities", label: "Universities" },
  { href: "/for-researchers", label: "For Researchers" },
  { href: "/how-it-works", label: "How It Works" },
  { href: "/about", label: "About" },
];

export function SiteHeader({ signedIn = false, homeHref = "/dashboard" }: { signedIn?: boolean; homeHref?: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <header className="sticky top-0 z-50 px-3 py-3 sm:px-6">
      <div className="mx-auto flex w-full max-w-[1180px] items-center justify-between gap-4 rounded-full border border-line-strong bg-cream/95 py-1.5 pl-4 pr-2 shadow-[0_1px_8px_rgba(20,32,26,0.05)] backdrop-blur-md lg:grid lg:grid-cols-[1fr_auto_1fr]">
        <Wordmark />

        <nav aria-label="Primary" className="hidden items-center gap-7 lg:flex">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={pathname.startsWith(link.href) ? "page" : undefined}
              className={cn(
                "whitespace-nowrap text-[13.5px] font-medium transition-colors hover:text-forest",
                pathname.startsWith(link.href) ? "text-forest" : "text-ink/80",
              )}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center justify-end gap-2">
          {signedIn ? (
            <ButtonLink href={homeHref} className="bg-forest! hover:bg-forest-deep!">
              Open ResearchBridge
            </ButtonLink>
          ) : (
            <>
              <span className="hidden sm:inline-flex">
                <ButtonLink href="/signin" variant="outline">
                  Sign In
                </ButtonLink>
              </span>
              <ButtonLink href="/signup" className="bg-forest! hover:bg-forest-deep!">
                Sign Up
              </ButtonLink>
            </>
          )}

          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls="mobile-nav"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-line bg-white text-ink lg:hidden"
          >
            {open ? <X className="size-4" /> : <Menu className="size-4" />}
            <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
          </button>
        </div>
      </div>

      {open ? (
        <div id="mobile-nav" className="rb-fade-in mx-auto mt-2 max-w-[1180px] rounded-[20px] border border-line-strong bg-white px-5 py-2 lg:hidden">
          <ul className="flex flex-col">
            {LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className="block border-b border-line py-2.5 text-[15px] text-ink last:border-0">
                  {link.label}
                </Link>
              </li>
            ))}
            {!signedIn ? (
              <li className="sm:hidden">
                <Link href="/signin" className="block py-2.5 text-[15px] text-ink">
                  Sign In
                </Link>
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </header>
  );
}
