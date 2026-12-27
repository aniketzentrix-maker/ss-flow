"use client";

import { useState } from "react";
import { usePost } from "@/components/use-post";
import { useDialogClose } from "@/components/create-dialog";
import { toast } from "@/components/toast";

type Option = { id: string; name: string; code: string; reason: string | null; selected: boolean };

export function TransferLeadForm({ leadId, leadNumber, employees, updatedAt, previousCount }: {
  leadId: string;
  leadNumber: string;
  employees: Option[];
  updatedAt: string;
  previousCount: number;
}) {
  const [ids, setIds] = useState(() => new Set(employees.filter(e => e.selected).map(e => e.id)));
  const [query, setQuery] = useState("");
  const { post, pending, error } = usePost();
  const close = useDialogClose();
  const visible = employees.filter(e => (e.name + " " + e.code).toLowerCase().includes(query.trim().toLowerCase()));
  const removed = previousCount - employees.filter(e => e.selected && ids.has(e.id)).length;
  const changed = removed > 0 || employees.some(e => ids.has(e.id) !== e.selected);
  return (
    <form className="space-y-4" onSubmit={async event => {
      event.preventDefault();
      if (!changed || pending) return;
      const result = await post(`/api/v1/leads/${leadId}/transfer`, { employeeIds: [...ids], updatedAt });
      if (result) toast.success(`Access updated for ${leadNumber}.`);
    }}>
      <p className="text-sm text-muted">
        You keep access to {leadNumber}. Selected employees can manage its details, rates and quotations.
        Only you can change this list.
      </p>
      <details open className="rounded-lg border border-border">
        <summary className="cursor-pointer px-3 py-2 font-medium">Employees ({ids.size} selected)</summary>
        <div className="border-t border-border p-2">
          <input aria-label="Search employees" placeholder="Search by name or code" type="search"
            className="w-full rounded-md border border-border px-3 py-2 text-sm"
            value={query} onChange={event => setQuery(event.target.value)} />
          <div className="mt-2 max-h-60 overflow-y-auto">
            {visible.map(e => (
              <label key={e.id} className="flex items-center gap-3 rounded px-2 py-2 text-sm hover:bg-black/5">
                <input type="checkbox" className="size-4" checked={ids.has(e.id) || e.reason === "Creator"}
                  disabled={pending || !!e.reason} onChange={event => {
                    const next = new Set(ids);
                    if (event.target.checked) next.add(e.id);
                    else next.delete(e.id);
                    setIds(next);
                  }} />
                <span>{e.name} <span className="text-muted">({e.code})</span></span>
                {e.reason && <span className="ml-auto text-xs text-muted">{e.reason}</span>}
              </label>
            ))}
            {!visible.length && <p className="p-2 text-sm text-muted">No employees found.</p>}
          </div>
        </div>
      </details>
      {removed > 0 && <p className="text-sm text-danger">Saving will remove transfer access for {removed} employee(s).</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={() => close?.()} disabled={pending}>Cancel</button>
        <button className="btn-primary" disabled={pending || !changed}>
          {pending ? "Saving?" : previousCount ? "Save access" : "Transfer lead"}
        </button>
      </div>
    </form>
  );
}
