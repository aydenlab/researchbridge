"use client";

import { useEffect, useState } from "react";

export function RotatingPhrase({
  phrases,
  suffix = "",
  intervalMs = 2600,
}: {
  phrases: string[];
  suffix?: string;
  intervalMs?: number;
}) {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || phrases.length < 2) return;

    const timer = window.setInterval(() => {
      setVisible(false);
      window.setTimeout(() => {
        setIndex((current) => (current + 1) % phrases.length);
        setVisible(true);
      }, 320);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [phrases.length, intervalMs]);

  return (
    // Two lines are reserved on a phone so the page does not jump as phrases change.
    <span className="relative block min-h-[2.24em] sm:inline-block sm:min-h-0 sm:align-baseline">
      <span
        aria-live="polite"
        className="inline-block italic transition-[opacity,transform] duration-300 ease-out"
        style={{ opacity: visible ? 1 : 0, transform: visible ? "translateY(0)" : "translateY(12px)" }}
      >
        {phrases[index]}
        {suffix}
      </span>
    </span>
  );
}
