"use client";

import Link from "next/link";
import { ArrowUpRight, BookOpen, ChevronDown, Search, X } from "lucide-react";
import { useId, useState } from "react";
import type { HelpGuide } from "@/modules/help/catalog";

export function HelpCenter({ guides }: { guides: HelpGuide[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const id = useId();
  const groups = [...new Set(guides.map(guide => guide.group))];
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const filtered = guides.filter(guide => {
    if (category && category !== guide.group) return false;
    const body = [
      guide.label, guide.group, guide.purpose,
      ...guide.features.flatMap(feature => [feature.title, feature.purpose, ...feature.steps]),
    ].join(" ").toLowerCase();
    return terms.every(term => body.includes(term));
  });
  const open = expanded ?? (terms.length ? filtered[0]?.href : undefined);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <header className="flex flex-wrap items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
          <BookOpen size={20} aria-hidden />
        </span>
        <div>
          <h1 className="text-[22px] font-semibold leading-tight tracking-tight">Help Center</h1>
          <p className="mt-1 text-sm text-muted">Guides for the modules available to you.</p>
        </div>
      </header>

      {guides.length > 0 && (
        <section aria-label="Find a module guide" className="rounded-xl border border-border bg-card p-3 sm:p-4">
          <div className="relative max-w-xl">
            <Search size={17} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input type="search" value={query} aria-label="Search modules and features"
              onChange={event => { setQuery(event.target.value); setExpanded(null); }}
              placeholder="Search modules and features"
              className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-9 text-sm outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-search-cancel-button]:hidden" />
            {query && (
              <button type="button" aria-label="Clear search" onClick={() => { setQuery(""); setExpanded(null); }}
                className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-muted hover:bg-muted/20">
                <X size={16} aria-hidden />
              </button>
            )}
          </div>
          {groups.length > 1 && (
            <div role="group" aria-label="Module categories" className="mt-3 flex flex-wrap gap-2">
              {["", ...groups].map(group => (
                <button key={group} type="button" aria-pressed={category === group}
                  onClick={() => { setCategory(group); setExpanded(null); }}
                  className="rounded-md border border-border px-2.5 py-1.5 text-xs font-medium hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent/10 aria-pressed:text-accent">
                  {group || "All modules"}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {guides.length > 0 && <p role="status" className="text-xs text-muted">{filtered.length} {filtered.length === 1 ? "module" : "modules"}</p>}
      {!filtered.length && (
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted">
          {guides.length ? "No guides match your search." : "There are no module guides for your current access."}
        </p>
      )}

      <div className="space-y-2">
        {filtered.map((guide, index) => {
          const isOpen = open === guide.href;
          const panelId = `${id}-guide-${index}`;
          return (
            <section key={guide.href} className="overflow-hidden rounded-xl border border-border bg-card">
              <h2>
                <button type="button" id={panelId + "-button"} aria-expanded={isOpen} aria-controls={panelId}
                  onClick={() => setExpanded(isOpen ? "" : guide.href)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{guide.label}</span>
                    <span className="mt-1 block text-xs font-normal text-muted">{guide.purpose}</span>
                  </span>
                  <ChevronDown size={17} aria-hidden className={`shrink-0 text-muted transition-transform motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`} />
                </button>
              </h2>
              <div id={panelId} aria-labelledby={panelId + "-button"} hidden={!isOpen} className="border-t border-border">
                {isOpen && (
                  <>
                    <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                      <span className="text-xs font-medium text-muted">{guide.group}</span>
                      <Link href={guide.href} prefetch={false} aria-label={`Open ${guide.label} module`} className="btn-secondary">
                        Open module <ArrowUpRight size={14} aria-hidden />
                      </Link>
                    </div>
                    <div className="divide-y divide-border border-t border-border">
                      {guide.features.map(feature => (
                        <article key={feature.title} className="space-y-2 px-4 py-3 sm:px-5">
                          <h3 className="text-sm font-semibold">{feature.title}</h3>
                          <p className="text-sm text-muted">{feature.purpose}</p>
                          <ol className="list-decimal space-y-1 pl-5 text-sm">
                            {feature.steps.map(step => <li key={step}>{step}</li>)}
                          </ol>
                          {feature.href && <Link href={feature.href} prefetch={false} aria-label={`Open feature: ${feature.title}`} className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
                            Go to page <ArrowUpRight size={13} aria-hidden />
                          </Link>}
                        </article>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
