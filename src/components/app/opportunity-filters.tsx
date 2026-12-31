"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { ScrollRail } from "@/components/app/scroll-rail";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { cn } from "@/components/ui/cn";

export type FilterOption = { value: string; label: string };

export type FilterGroup = {
  key: string;
  label: string;
  options: FilterOption[];
};

export function OpportunityFilters({
  groups,
  total,
  activeCount,
  basePath = "/opportunities",
  sortOptions,
  showMaxHours = true,
  itemNoun = "opportunities",
}: {
  groups: FilterGroup[];
  total: number;
  activeCount: number;
  /** Where the filter form submits. The same control drives several listings. */
  basePath?: string;
  sortOptions?: { value: string; label: string }[];
  showMaxHours?: boolean;
  itemNoun?: string;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  const current = (key: string) => params.getAll(key);

  function apply(next: URLSearchParams) {
    next.delete("page");
    const query = next.toString();
    // Choosing a filter must not throw the page back to the top.
    router.push(query ? `${basePath}?${query}` : basePath, { scroll: false });
  }

  function toggle(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    const existing = next.getAll(key);
    next.delete(key);
    for (const item of existing) {
      if (item !== value) next.append(key, item);
    }
    if (!existing.includes(value)) next.append(key, value);
    apply(next);
  }

  function setSingle(key: string, value: string) {
    const next = new URLSearchParams(params.toString());
    next.delete(key);
    if (value) next.set(key, value);
    apply(next);
  }

  function clearAll() {
    router.push(basePath, { scroll: false });
  }

  return (
    <ScrollRail className="lg:sticky lg:top-[76px] lg:flex lg:max-h-[var(--rail-height,calc(100dvh-92px))] lg:flex-col">
      <form
        action={basePath}
        method="get"
        className="flex shrink-0 gap-2"
        onSubmit={() => setOpen(false)}
      >
        {[...params.entries()]
          .filter(([key]) => key !== "q" && key !== "page")
          .map(([key, value], index) => (
            <input key={`${key}-${value}-${index}`} type="hidden" name={key} value={value} />
          ))}
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
          <label htmlFor="opportunity-search" className="sr-only">
            Search {itemNoun}
          </label>
          <Input
            id="opportunity-search"
            name="q"
            type="search"
            defaultValue={params.get("q") ?? ""}
            placeholder={
              basePath === "/directory/students"
                ? "Name, program, interest, or skill"
                : basePath === "/directory/researchers"
                  ? "Name, lab, department, or field"
                  : "Project, researcher, lab, or field"
            }
            className="pl-9"
          />
        </div>
        <Button type="submit" size="md">
          Search
        </Button>
      </form>

      <div className="mt-3 flex items-center justify-between gap-3 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="inline-flex h-9 items-center gap-2 rounded-full border border-line-strong bg-white px-4 text-[13px] text-ink"
        >
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          Filters
          {activeCount > 0 ? (
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-forest text-[11px] text-white">
              {activeCount}
            </span>
          ) : null}
        </button>
        <p className="text-[13px] text-muted">
          {total} {itemNoun}
        </p>
      </div>

      <div className={cn(
          "rb-scroll mt-4 flex-col gap-6 lg:-ml-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pb-4 lg:pl-1 lg:pr-3",
          open ? "flex" : "hidden lg:flex",
        )}
      >
        {sortOptions === undefined || sortOptions.length > 0 ? (
          <div>
            <label htmlFor="sort" className="mb-1.5 block text-[12px] font-medium text-subtle">
              Sort by
            </label>
            <Select id="sort" value={params.get("sort") ?? "recent"} onChange={(event) => setSingle("sort", event.target.value)}>
              {(sortOptions ?? [
                { value: "recent", label: "Recently posted" },
                { value: "deadline", label: "Application deadline" },
                { value: "hours", label: "Fewest hours per week" },
              ]).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        ) : null}

        {showMaxHours ? (
          <div>
            <label htmlFor="maxHours" className="mb-1.5 block text-[12px] font-medium text-subtle">
              Maximum hours per week
            </label>
            <Select id="maxHours" value={params.get("maxHours") ?? ""} onChange={(event) => setSingle("maxHours", event.target.value)}>
              <option value="">Any commitment</option>
              <option value="5">Up to 5 hours</option>
              <option value="8">Up to 8 hours</option>
              <option value="12">Up to 12 hours</option>
              <option value="20">Up to 20 hours</option>
            </Select>
          </div>
        ) : null}

        {groups.map((group) => (
          <fieldset key={group.key}>
            <legend className="mb-2 text-[12px] font-medium text-subtle">{group.label}</legend>
            <div className="flex flex-col gap-1.5">
              {group.options.map((option) => {
                const checked = current(group.key).includes(option.value);
                return (
                  <label
                    key={option.value}
                    className="flex cursor-pointer items-start gap-2 text-[13.5px] leading-6 text-ink"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(group.key, option.value)}
                      className="mt-1 size-3.5 shrink-0 accent-[#1d4436]"
                    />
                    <span>{option.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}

        {activeCount > 0 ? (
          <button
            type="button"
            onClick={clearAll}
            className="inline-flex h-9 w-fit items-center gap-1.5 rounded-full border border-line-strong bg-white px-4 text-[13px] text-ink transition-colors hover:bg-shell"
          >
            <X className="size-3.5" aria-hidden="true" />
            Clear all filters
          </button>
        ) : null}
      </div>
    </ScrollRail>
  );
}
