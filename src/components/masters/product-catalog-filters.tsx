"use client";

import { AutoFilters } from "@/components/auto-filters";
import { useSearchParams } from "next/navigation";
import { controlClass } from "@/components/ui";
import { BUSINESS_KIND, BUSINESS_ROOTS } from "@/lib/domain/business-categories";

export function ProductCatalogFilters({
  tab,
}: {
  tab: string;
  /** @deprecated Multi-plant filter removed; kept optional for call-site compatibility. */
  plants?: { id: string; name: string }[];
}) {
  const params = useSearchParams();

  return (
    <AutoFilters className="mb-4 grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-4">
      <input type="hidden" name="tab" value={tab} />
      <label className="grid gap-1 text-sm md:col-span-2">
        <span className="font-medium">Search</span>
        <input
          className={controlClass}
          defaultValue={params.get("q") ?? ""}
          placeholder="SKU, name, or category"
          name="q"
        />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Business category</span>
        <select
          className={controlClass}
          name="business"
          defaultValue={params.get("business") ?? ""}
        >
          <option value="">All</option>
          <option value={BUSINESS_KIND.trading}>{BUSINESS_ROOTS.trading.name}</option>
          <option value={BUSINESS_KIND.manufactured}>{BUSINESS_ROOTS.manufactured.name}</option>
        </select>
      </label>
    </AutoFilters>
  );
}
