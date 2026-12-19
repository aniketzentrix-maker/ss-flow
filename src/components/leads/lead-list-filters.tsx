"use client";

import Link from "next/link";
import { AutoFilters } from "@/components/auto-filters";
import { useSearchParams } from "next/navigation";
import { controlClass } from "@/components/ui";
import { LEAD_SOURCES, LEAD_STATUSES, leadSourceLabel, leadStatusLabel } from "@/modules/leads/status";

export function LeadListFilters({ employees }: { employees: { id: string; name: string }[] }) {
  const params = useSearchParams();

  const quick = ["overdue", "unconfirmed", "stale"];
  return (
    <AutoFilters key={quick.map(key => params.get(key)).join("-") + (params.get("status") === "DRAFT")} className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-5">
      {quick.map(key => <input key={key} type="hidden" name={key} value={params.get(key) ?? ""} />)}
      <label className="grid gap-1 text-sm md:col-span-2">
        <span className="font-medium">Search</span>
        <input
          className={controlClass}
          defaultValue={params.get("q") ?? ""}
          placeholder="Name, phone, lead #"
          name="q"
        />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Status</span>
        <select className={controlClass} name="status" defaultValue={params.get("status") ?? ""}>
          <option value="">All</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {leadStatusLabel(s)}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Source</span>
        <select className={controlClass} name="source" defaultValue={params.get("source") ?? ""}>
          <option value="">All</option>
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s}>
              {leadSourceLabel(s)}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Assignee</span>
        <select
          className={controlClass}
          name="assigneeId" defaultValue={params.get("assigneeId") ?? ""}
        >
          <option value="">All</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-end gap-2 md:col-span-5">
        <Link
          href={params.get("overdue") ? "/leads" : "/leads?overdue=1"}
          className={`rounded-full px-3 py-1 text-sm font-medium ${params.get("overdue") ? "bg-warning-soft text-warning" : "border border-neutral-soft bg-card text-neutral hover:border-neutral hover:bg-neutral-soft"}`}
        >
          Overdue follow-ups
        </Link>
        <Link
          href={params.get("unconfirmed") ? "/leads" : "/leads?unconfirmed=1"}
          className={`rounded-full px-3 py-1 text-sm font-medium ${params.get("unconfirmed") ? "bg-info-soft text-info" : "border border-neutral-soft bg-card text-neutral hover:border-neutral hover:bg-neutral-soft"}`}
        >
          Unconfirmed promised dates
        </Link>
        <Link
          href={params.get("stale") ? "/leads" : "/leads?stale=1"}
          className={`rounded-full px-3 py-1 text-sm font-medium ${params.get("stale") ? "bg-danger-soft text-danger" : "border border-neutral-soft bg-card text-neutral hover:border-neutral hover:bg-neutral-soft"}`}
        >
          Stale (7+ days)
        </Link>
        <Link
          href={params.get("status") === "DRAFT" ? "/leads" : "/leads?status=DRAFT"}
          className={`rounded-full px-3 py-1 text-sm font-medium ${params.get("status") === "DRAFT" ? "bg-info-soft text-info" : "border border-neutral-soft bg-card text-neutral hover:border-neutral hover:bg-neutral-soft"}`}
        >
          Drafts
        </Link>
      </div>
    </AutoFilters>
  );
}
