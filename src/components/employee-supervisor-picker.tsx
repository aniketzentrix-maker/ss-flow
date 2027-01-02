"use client";

import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { controlClass } from "@/components/ui";

export type SupervisorCandidate = {
  id: string;
  name: string;
  code: string;
  designation: string | null;
};

/**
 * Single-select checklist: tick one employee as "Reporting to".
 */
export function EmployeeSupervisorPicker({
  candidates,
  value,
  onChange,
  excludeId,
}: {
  candidates: SupervisorCandidate[];
  value: string;
  onChange: (id: string) => void;
  /** Hide self when editing an existing employee. */
  excludeId?: string;
}) {
  const [query, setQuery] = useState("");
  const options = useMemo(() => {
    const base = excludeId ? candidates.filter((row) => row.id !== excludeId) : candidates;
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter((row) => {
      const hay = `${row.name} ${row.code} ${row.designation ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [candidates, excludeId, query]);

  return (
    <details className="group md:col-span-2 rounded-xl border border-border bg-muted/15 p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span>Reporting to</span>
        <span className="flex items-center gap-2 text-xs font-normal text-muted">
          {value ? "1 selected" : "None selected"}<ChevronDown aria-hidden="true" className="size-4" />
        </span>
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-muted">
          Tick the senior this employee reports to. Price approval requests go to that person&apos;s
          login. Untick to clear.
        </p>
      <input
        className={controlClass}
        type="search"
        placeholder="Search by name, employee ID, or designation"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <p className="text-xs text-muted">
        {value ? "1 selected" : "None selected"} · {options.length} shown
        {query.trim() ? ` of ${candidates.length}` : ""}
      </p>
      <ul className="max-h-72 space-y-2 overflow-y-auto rounded-lg border border-border bg-card p-3">
        {options.length ? (
          options.map((row) => {
            const checked = value === row.id;
            const label = row.designation?.trim() || "No designation";
            return (
              <li key={row.id}>
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={checked}
                    onChange={(event) => {
                      if (event.target.checked) onChange(row.id);
                      else if (checked) onChange("");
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
