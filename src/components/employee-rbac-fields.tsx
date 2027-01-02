"use client";

import { useMemo, useState } from "react";
import type { FieldValues, Path, UseFormRegister } from "react-hook-form";

export type DesignationOption = {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  department?: { name: string } | null;
};

/** Free-text designation — creates/links a Designation master record on save. */
export function DesignationPicker<T extends FieldValues>({
  register,
  fieldName = "newDesignation" as Path<T>,
  placeholder = "e.g. Sales Executive, Manager",
}: {
  register: UseFormRegister<T>;
  /** @deprecated kept for call-site compatibility; dropdown removed */
  control?: unknown;
  designations?: DesignationOption[];
  fieldName?: Path<T>;
  placeholder?: string;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">Designation</span>
      <input
        className="h-11 w-full rounded-[10px] border border-border bg-card px-3"
        placeholder={placeholder}
        autoComplete="organization-title"
        {...register(fieldName)}
      />
      <span className="mt-1 block text-xs text-muted">
        Type the job title. New titles are saved automatically for reuse.
      </span>
    </label>
  );
}

export function PlantAccessPicker({
  plants,
  value,
  onChange,
}: {
  plants: { id: string; name: string; code: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  return (
    <div className="md:col-span-2 space-y-2">
      <p className="text-sm font-medium">Factory access</p>
      <ul className="flex flex-wrap gap-3">
        {plants.map((plant) => {
          const checked = value.includes(plant.id);
          return (
            <li key={plant.id}>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(event) => {
                    if (event.target.checked) onChange([...value, plant.id]);
                    else onChange(value.filter((id) => id !== plant.id));
                  }}
                />
                {plant.name} ({plant.code})
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PermissionChecklist({
  permissions,
  value,
  onChange,
}: {
  permissions: { code: string; name: string; module: string }[];
  value: string[];
  onChange: (codes: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return permissions.filter((item) => !q || `${item.name} ${item.code} ${item.module}`.toLowerCase().includes(q));
  }, [permissions, query]);
  const modules = [...new Set(permissions.map((item) => item.module))];
  return (
    <div className="relative space-y-2">
      <div>
        <p className="text-sm font-medium">Permissions</p>
        <p className="text-xs text-muted">Choose the screens and actions this account can use.</p>
      </div>
      <button type="button" className="flex h-11 w-full items-center justify-between rounded-[10px] border border-border bg-card px-3 text-left text-sm" onClick={() => setOpen((v) => !v)}>
        <span>{value.length ? `${value.length} permissions selected` : "Select permissions"}</span><span aria-hidden="true">⌄</span>
      </button>
      {open ? <div className="absolute z-30 mt-1 max-h-80 w-full overflow-auto rounded-xl border border-border bg-card p-3 shadow-xl">
        <input className="mb-3 h-10 w-full rounded-lg border border-border px-3 text-sm" placeholder="Search permissions…" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="mb-2 flex justify-between text-xs">
          <button type="button" className="text-accent" onClick={() => onChange([...new Set([...value, ...filtered.map((p) => p.code)])])}>Select shown</button>
          <button type="button" className="text-muted" onClick={() => onChange([])}>Clear all</button>
        </div>
        {modules.map((module) => {
          const rows = filtered.filter((item) => item.module === module);
          if (!rows.length) return null;
          return <section key={module} className="border-t border-border py-2 first:border-0">
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{module}</h3>
            <ul className="grid gap-1 sm:grid-cols-2">{rows.map((item) => <li key={item.code}>
              <label className="flex items-center gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-muted/30">
                <input type="checkbox" checked={value.includes(item.code)} onChange={(event) => event.target.checked ? onChange([...value, item.code]) : onChange(value.filter((code) => code !== item.code))} />
                <span>{item.name}</span>
              </label>
            </li>)}</ul>
          </section>;
        })}
        {!filtered.length ? <p className="py-3 text-sm text-muted">No permissions match.</p> : null}
        <div className="sticky bottom-0 mt-2 flex justify-end border-t border-border bg-card pt-2"><button type="button" className="btn-primary px-4 py-2 text-sm" onClick={() => setOpen(false)}>Done</button></div>
      </div> : null}
    </div>
  );
}

export function RoleCheckboxList({
  roles,
  value,
  onChange,
  canAssignAdmin,
}: {
  roles: { id: string; code: string; name: string }[];
  value: string[];
  onChange: (ids: string[]) => void;
  canAssignAdmin?: boolean;
}) {
  const visible = roles.filter((r) => r.code !== "admin" || canAssignAdmin);
  return (
    <div className="md:col-span-2 space-y-2">
      <p className="text-sm font-medium">System roles</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {visible.map((role) => (
          <li key={role.id}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={value.includes(role.id)}
                onChange={(event) => {
                  if (event.target.checked) onChange([...value, role.id]);
                  else onChange(value.filter((id) => id !== role.id));
                }}
              />
              {role.name}
              <span className="text-xs text-muted">({role.code})</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
