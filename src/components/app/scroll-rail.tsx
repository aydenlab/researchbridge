"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/components/ui/cn";

const GAP_BELOW = 16;
const MIN_HEIGHT = 260;

/**
 * A side column that stays in view and scrolls on its own. It always ends at
 * the bottom of the window, however far down the page it starts, so its last
 * item can be reached without moving the content beside it. Callers choose the
 * width at which it becomes a column by using --rail-height in a max height.
 */
export function ScrollRail({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const rail = ref.current;
    if (!rail) return;
    let frame = 0;
    const fit = () => {
      frame = 0;
      const room = window.innerHeight - rail.getBoundingClientRect().top - GAP_BELOW;
      rail.style.setProperty("--rail-height", `${Math.max(MIN_HEIGHT, Math.round(room))}px`);
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };
    fit();
    // Content above can change height, a notice being dismissed for example.
    const observer = new ResizeObserver(queue);
    observer.observe(document.body);
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
    };
  }, []);

  return (
    <div ref={ref} className={cn(className)}>
      {children}
    </div>
  );
}
