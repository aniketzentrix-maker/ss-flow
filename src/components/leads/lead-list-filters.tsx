"use client";

import { AutoFilters } from "@/components/auto-filters";
import { useSearchParams } from "next/navigation";
import { controlClass } from "@/components/ui";
import { LEAD_SOURCES, LEAD_STATUSES, leadSourceLabel, leadStatusLabel } from "@/modules/leads/status";

export function LeadListFilters({ products, employees, selectedStatus, availableStatuses }: {
  products: { id: string; name: string }[];
  employees: { id: string; name: string }[];
  selectedStatus: string;
  availableStatuses: string[];
}) {
  const params = useSearchParams();
  const statuses = LEAD_STATUSES.filter(status =>
    status === "DRAFT" || status === "DISCARDED" || status === selectedStatus ||
    (status !== "VERIFICATION_PENDING" && availableStatuses.includes(status)),
  );
  return (
    <AutoFilters key={selectedStatus} className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-2 xl:grid-cols-6">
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
        <span className="font-medium">Product</span>
        <select className={controlClass} name="productId" defaultValue={params.get("productId") ?? ""}>
          <option value="">All products</option>
          {products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Status</span>
        <select className={controlClass} name="status" defaultValue={selectedStatus}>
          <option value="">All</option>
          <option value="OVERDUE">Overdue follow-ups</option>
          <option value="UNCONFIRMED">Unconfirmed promised dates</option>
          <option value="STALE">Stale (7+ days)</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {s === "DISCARDED" ? "Discarded leads" : leadStatusLabel(s)}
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
        <span className="font-medium">Created by</span>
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
    </AutoFilters>
  );
}
