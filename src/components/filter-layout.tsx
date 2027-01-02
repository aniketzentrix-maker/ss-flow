"use client";

import { ChevronLeft, ChevronRight, Filter } from "lucide-react";
import { useState } from "react";

export function FilterLayout({
  filter,
  children,
  toolbar,
  label = "Filter",
}: {
  filter: React.ReactNode;
  children: React.ReactNode;
  toolbar?: React.ReactNode;
  label?: string;
}) {
  const [open, setOpen] = useState(true);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className={`inline-flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors ${
            open ? "bg-accent text-white" : "border border-border bg-card hover:border-accent"
          }`}
        >
          <Filter className="size-4" strokeWidth={1.8} aria-hidden />
          {label}
          {open ? <ChevronLeft className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
        </button>
        {toolbar ?? <span className="text-xs text-muted">{open ? "Filters visible" : "Main view expanded"}</span>}
      </div>
      <div className={open ? "grid min-w-0 gap-3 lg:grid-cols-[270px_minmax(0,1fr)]" : "block min-w-0"}>
        {open ? <aside className="min-w-0">{filter}</aside> : null}
        <section className="min-w-0 space-y-3">{children}</section>
      </div>
    </div>
  );
}
