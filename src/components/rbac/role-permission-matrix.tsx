"use client";

import { useState } from "react";
import { PERMISSION_MODULES } from "@/lib/rbac/permission-catalog";

export type PermissionRow = { code: string; name: string; module: string; description?: string | null };

export function RolePermissionMatrix({
  permissions,
  value,
  onChange,
  disabled,
  bulk = true,
}: {
  permissions: PermissionRow[];
  value: string[];
  bulk?: boolean;
  onChange?: (codes: string[]) => void;
  disabled?: boolean;
}) {
  const selected = new Set(value);
  const byModule = new Map<string, PermissionRow[]>();
  for (const mod of PERMISSION_MODULES) byModule.set(mod, []);
  for (const perm of permissions) {
    const list = byModule.get(perm.module) ?? [];
    list.push(perm);
    byModule.set(perm.module, list);
  }
  const [query, setQuery] = useState("");
  const [moduleName, setModuleName] = useState("");
  const [assigned, setAssigned] = useState(false);
  const term = query.trim().toLowerCase();
  const modules = [...byModule].filter(([, rows]) => rows.length);
  const visible = modules.filter(([key]) => !moduleName || key === moduleName)
    .map(([key, rows]) => ({ key, rows: rows.filter(p =>
      (!assigned || selected.has(p.code)) &&
      [key, p.name, p.code].some(v => v.toLowerCase().includes(term))) }))
    .filter(group => group.rows.length);
  const editable = !disabled && !!onChange;
  const count = (rows: PermissionRow[]) => rows.filter(p => selected.has(p.code)).length;

  function update(rows: PermissionRow[], checked: boolean) {
    if (!editable) return;
    const next = new Set(selected);
    for (const p of rows) {
      if (checked) next.add(p.code);
      else next.delete(p.code);
    }
    onChange?.([...next]);
  }

  return <section className="min-w-0 space-y-3 md:col-span-2">
    <div className="flex flex-wrap items-center gap-3 border-b border-border pb-2">
      <h2 className="font-semibold">Access Rights</h2>
      <span className="rounded-full bg-teal-50 px-2 py-1 text-xs text-teal-800" aria-live="polite">{count(permissions)} / {permissions.length} selected</span>
      {!editable && <span className="text-xs text-muted">Read only</span>}
      {editable && bulk && !term && !assigned && !moduleName && <div className="ml-auto flex gap-3 text-xs font-medium text-accent">
        <button type="button" onClick={() => update(permissions, true)}>Select all permissions</button>
        <button type="button" onClick={() => update(permissions, false)}>Clear all</button>
      </div>}
    </div>
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <input type="search" aria-label="Search permissions" placeholder="Search permissions by name or code"
        className="min-w-0 flex-auto border-b border-border bg-transparent p-2"
        value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }} />
      <select className="max-w-full rounded border border-border bg-card p-2" aria-label="Permission module"
        value={moduleName} onChange={e => setModuleName(e.target.value)}>
        <option value="">All modules</option>
        {modules.map(([key, rows]) => <option key={key} value={key}>{key} ({count(rows)}/{rows.length})</option>)}
      </select>
      <label className="flex items-center gap-2"><input type="checkbox" checked={assigned}
        onChange={e => setAssigned(e.target.checked)} />Selected only</label>
    </div>
    {!visible.length && <p className="py-4 text-sm text-muted">No matching permissions.</p>}
    {visible.map(({ key, rows }) => <section key={key} className="overflow-hidden rounded-md border border-border">
      <header className="flex flex-wrap items-center gap-3 bg-slate-50 px-3 py-2 text-sm text-slate-800">
        <h3 className="font-semibold">{key}</h3>
        <span className="text-xs">{count(rows)} / {rows.length}</span>
        {editable && bulk && !term && !assigned && <div className="ml-auto flex gap-3 text-xs font-medium text-accent">
          <button type="button" onClick={() => update(rows, true)}>Select all</button>
          <button type="button" onClick={() => update(rows, false)}>Clear</button>
        </div>}
      </header>
      <div className="grid sm:grid-cols-2 xl:grid-cols-3">
        {rows.map(p => <label key={p.code} className="flex min-w-0 items-start gap-3 border-t border-border p-3 text-sm hover:bg-teal-50/40">
          <input className="mt-1 size-4 shrink-0 accent-teal-700" type="checkbox" disabled={!editable}
            checked={selected.has(p.code)} onChange={e => update([p], e.target.checked)} />
          <span className="min-w-0 break-words">{p.name}<span className="block break-all text-xs text-muted">{p.code}</span></span>
        </label>)}
      </div>
    </section>)}
  </section>;
}
