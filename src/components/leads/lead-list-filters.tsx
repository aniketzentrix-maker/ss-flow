"use client";

import { ChevronRight, Search } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { LEAD_PRIORITIES, leadPriorityLabel, LEAD_SOURCES, LEAD_STATUSES, leadSourceLabel, leadStatusLabel } from "@/modules/leads/status";

const quickFilters = [
  ["saved", "Saved leads", "1"],
  ["open", "Open leads", "1"],
  ["due", "Follow-ups today", "1"],
  ["today", "Created today", "1"],
  ["overdue", "Overdue follow-ups", "1"],
  ["unconfirmed", "Unconfirmed promised dates", "1"],
  ["stale", "Stale (7+ days)", "1"],
  ["status", "Drafts", "DRAFT"],
];

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details open className="group">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 py-2 font-semibold text-slate-900">
        <ChevronRight size={16} className="group-open:rotate-90" aria-hidden />
        {title}
      </summary>
      {children}
    </details>
  );
}

const rowClass = "flex cursor-pointer items-start gap-2.5 rounded-md py-1.5 text-slate-700 hover:text-blue-700";
const checkClass = "mt-0.5 size-4 shrink-0 cursor-pointer accent-blue-600";

export function LeadListFilters({ employees }: { employees: { id: string; name: string }[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const search = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState<string[]>([]);
  const fields = [
    { key: "status", label: "Status", options: LEAD_STATUSES.map(id => ({ id, name: leadStatusLabel(id) })) },
    { key: "priority", label: "Priority", options: LEAD_PRIORITIES.map(id => ({ id, name: leadPriorityLabel(id) })) },
    { key: "source", label: "Source", options: LEAD_SOURCES.map(id => ({ id, name: leadSourceLabel(id) })) },
    { key: "assigneeId", label: "Assignee", options: employees },
  ];

  function update(key: string, value: string) {
    if ((params.get(key) ?? "") === value) return;
    const next = new URLSearchParams(params.toString());
    if (key === "assigneeId") next.delete("owner");
    const query = search.current?.value.trim();
    if (query) next.set("q", query);
    else next.delete("q");
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    router.push(`/leads?${next}`, { scroll: false });
  }

  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-card p-3 text-sm">
      <div className="relative mb-1.5">
        <Search size={17} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
        <input
          ref={search}
          key={params.get("q") ?? ""}
          type="search"
          aria-label="Search by name, company, email, phone or lead number"
          placeholder="Name, company, phone…"
          className="h-10 w-full min-w-0 rounded-md border border-slate-300 pl-9 pr-2 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          defaultValue={params.get("q") ?? ""}
          onBlur={event => update("q", event.currentTarget.value.trim())}
          onKeyDown={event => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </div>
      <FilterGroup title="Quick filters">
        {quickFilters.map(([key, label, value]) => (
          <label key={key} className={rowClass}>
            <input type="checkbox" className={checkClass} checked={params.get(key) === value}
              onChange={event => update(key, event.target.checked ? value : "")} />
            {label}
          </label>
        ))}
      </FilterGroup>
      <div className="mt-3 border-t border-slate-200 pt-2">
        <FilterGroup title="Fields">
          {fields.map(({ key, label, options }) => {
            const value = params.get(key) ?? "";
            const visible = Boolean(value) || expanded.includes(key);
            return (
              <div key={key}>
                <label className={rowClass}>
                  <input type="checkbox" className={checkClass} checked={visible}
                    onChange={event => {
                      if (event.target.checked) setExpanded([...expanded, key]);
                      else {
                        setExpanded(expanded.filter(field => field !== key));
                        update(key, "");
                      }
                    }} />
                  {label}
                </label>
                {visible && (
                  <select aria-label={label} value={value} onChange={event => update(key, event.target.value)}
                    className="mb-2 h-10 w-full min-w-0 rounded-md border border-slate-300 bg-card px-2">
                    <option value="">All</option>
                    {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </select>
                )}
              </div>
            );
          })}
        </FilterGroup>
      </div>
      <button type="button" className="mt-3 w-full border-t border-slate-200 pt-3 text-left font-medium text-blue-700 hover:underline"
        onClick={() => {
          setExpanded([]);
          if (search.current) search.current.value = "";
          const settings = new URLSearchParams();
          for (const key of ["size", "sort", "hide", "layout"]) {
            const value = params.get(key);
            if (value) settings.set(key, value);
          }
          router.push(`/leads?${settings}`, { scroll: false });
        }}>
        Clear filters
      </button>
    </div>
  );
}
