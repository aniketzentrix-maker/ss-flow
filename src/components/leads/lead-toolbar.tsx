"use client";
import { SavedLeadViews } from "./lead-view-tools";
import { leadColumns as columns, leadViewQuery, type SavedView } from "@/modules/leads/views";

import { useRouter, useSearchParams } from "next/navigation";
import { Columns3 } from "lucide-react";

const views = [
  ["All leads", ""],
  ["My saved leads", "saved=1"],
  ["Open leads", "open=1"],
  ["Follow-ups today", "due=1"],
  ["Assigned to me", "owner=me"],
  ["Unassigned", "owner=none"],
  ["Today's leads", "today=1"],
  ["High priority", "priority=HOT"],
  ["Overdue follow-ups", "overdue=1"],
  ["New leads", "status=NEW"],
  ["Quotation sent", "status=QUOTATION_SENT"],
  ["Negotiation", "status=NEGOTIATION"],
  ["Converted", "status=CONVERTED"],
  ["Lost leads", "status=LOST"],
];

const sorts = [
  ["createdAt", "Newest first"],
  ["oldest", "Oldest first"],
  ["customerName", "Customer A–Z"],
  ["nextFollowUpAt", "Next follow-up"],
  ["requiredDeliveryDate", "Required date"],
  ["promisedDeliveryDate", "Promised date"],
  ["leadNumber", "Lead number ↓"],
];


const control = "h-9 max-w-full rounded-md border border-border bg-card px-2 text-sm font-medium";

export function LeadToolbar({ total, userId, savedViews }: { total: number; userId: string; savedViews: SavedView[] }) {
  const params = useSearchParams();
  const router = useRouter();
  const settings = new URLSearchParams();
  const filters = new URLSearchParams();
  params.forEach((value, key) => {
    if (["sort", "size", "hide", "layout"].includes(key)) settings.set(key, value);
    else if (key !== "page" && key !== "tab" && value) filters.set(key, value);
  });
  const active = views.find(([, query]) => query === filters.toString());
  const current = leadViewQuery(params.toString());
  const selected = savedViews.find(view => view.query === current);
  const hidden = new Set(params.get("hide")?.split(",").filter(Boolean));

  function navigate(next: URLSearchParams) {
    next.delete("page");
    router.push(`/leads?${next}`, { scroll: false });
  }

  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    navigate(next);
  }

  return (
    <>
      <select className={control} aria-label="Lead view" value={selected?.id ?? active?.[1] ?? "custom"}
        onChange={event => {
          const view = savedViews.find(item => item.id === event.target.value);
          if (view) return navigate(new URLSearchParams(view.query));
          const next = new URLSearchParams(settings);
          new URLSearchParams(event.target.value).forEach((value, key) => next.set(key, value));
          navigate(next);
        }}>
        {!active && <option value="custom" disabled>Filtered leads</option>}
        {savedViews.length > 0 && <optgroup label="My views">
          {savedViews.map(view => <option key={view.id} value={view.id}>{view.name}</option>)}
        </optgroup>}
        {views.map(([label, query]) => <option key={label} value={query}>{label}</option>)}
      </select>
      <select className={control} aria-label="Sort leads" value={params.get("sort") || "createdAt"}
        onChange={event => change("sort", event.target.value)}>
        {sorts.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <SavedLeadViews userId={userId} views={savedViews} />
      <select className={control} aria-label="Lead layout" value={params.get("layout") || "table"}
        onChange={event => change("layout", event.target.value === "table" ? "" : event.target.value)}>
        <option value="table">Table</option>
        <option value="board">Kanban</option>
      </select>
      <details hidden={params.get("layout") === "board"} className="relative">
        <summary className={`${control} flex cursor-pointer list-none items-center gap-2`}>
          <Columns3 size={16} /> Columns
        </summary>
        <div className="absolute left-0 z-30 mt-1 w-48 rounded-lg border border-border bg-card p-2 text-sm shadow-lg">
          {Object.entries(columns).map(([key, label]) => (
            <label key={key} className="flex cursor-pointer items-center gap-2 p-2">
              <input type="checkbox" checked={!hidden.has(key)} onChange={event => {
                const next = new Set(hidden);
                if (event.target.checked) next.delete(key);
                else next.add(key);
                change("hide", [...next].join(","));
              }} />
              {label}
            </label>
          ))}
          <button type="button" className="p-2 text-accent" onClick={() => change("hide", "")}>Show all</button>
        </div>
      </details>
      <span className="ml-auto text-sm text-muted">{total} {total === 1 ? "lead" : "leads"}</span>
      <select className={control} aria-label="Leads per page" value={params.get("size") || "20"}
        onChange={event => change("size", event.target.value)}>
        {[10, 20, 25, 50].map(size => <option key={size} value={size}>{size} / page</option>)}
      </select>
    </>
  );
}
