"use client";

import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { controlClass } from "@/components/ui";

export type ReportCandidate = {
  id: string;
  name: string;
  code: string;
  designation: string | null;
  supervisorId: string | null;
};

/**
 * Searchable checklist of employees who should report to the employee being edited.
 */
export function EmployeeReportingHierarchy({
  managerName,
  candidates,
  value,
  onChange,
}: {
  managerName: string;
  candidates: ReportCandidate[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const selected = useMemo(() => new Set(value), [value]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((row) => {
      const hay = `${row.name} ${row.code} ${row.designation ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [candidates, query]);

  return (
    <details className="group md:col-span-2 rounded-xl border border-border bg-muted/15 p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span>Employees reporting under {managerName}</span>
        <span className="flex items-center gap-2 text-xs font-normal text-muted">{value.length} selected<ChevronDown aria-hidden="true" className="size-4" /></span>
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-muted">
          Tick employees to assign them under {managerName}. Untick to remove. Changing manager for a
          selected employee replaces their previous reporting manager.
        </p>
      <input
        className={controlClass}
        type="search"
        placeholder="Search by name, employee ID, or designation"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <p className="text-xs text-muted">
        {value.length} selected · {filtered.length} shown
        {query.trim() ? ` of ${candidates.length}` : ""}
      </p>
      <ul className="max-h-72 space-y-2 overflow-y-auto rounded-lg border border-border bg-card p-3">
        {filtered.length ? (
          filtered.map((row) => {
            const checked = selected.has(row.id);
            const label = row.designation?.trim() || "No designation";
            return (
              <li key={row.id}>
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={checked}
                    onChange={(event) => {
                      if (event.target.checked) onChange([...value, row.id]);
                      else onChange(value.filter((id) => id !== row.id));
                    }}
                  />
                  <span>
                    <span className="font-medium">{row.name}</span>
                    <span className="text-muted">
                      {" "}
                      · {row.code} · {label}
                    </span>
                  </span>
                </label>
              </li>
            );
          })
        ) : (
          <li className="text-sm text-muted">No employees match this search.</li>
        )}
      </ul>
      </div>
    </details>
  );
}
