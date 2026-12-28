"use client";

import Link from "next/link";
import { useState } from "react";
import { Mail, Network, Search } from "lucide-react";
import { ListView, ViewSwitcher, control } from "@/components/erp";
import { EmployeeRowActions } from "./employee-row-actions";

type Person = {
  id: string; name: string; code: string; email: string; role: string;
  department: string; manager: string; active: boolean; self: boolean;
};

const href = (person: Person) => "/employees/" + person.id;
const status = (person: Person) => person.active ? "Active" : "Inactive";
const colors = ["bg-teal-100 text-teal-800", "bg-violet-100 text-violet-800", "bg-amber-100 text-amber-800", "bg-sky-100 text-sky-800"];

export function EmployeeDirectory({ people, admin }: { people: Person[]; admin: boolean }) {
  const [view, setView] = useState("kanban");
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [manager, setManager] = useState("");
  const [state, setState] = useState("");
  const [sort, setSort] = useState("");
  const term = query.trim().toLowerCase();
  const rows = people.filter(p => (!department || p.department === department) &&
    (!manager || p.manager === manager) && (!state || status(p) === state) &&
    (!term || [p.name, p.code, p.email, p.role, p.manager, p.department].some(s => s.toLowerCase().includes(term))));
  if (sort) rows.sort((a,b) => a.name.localeCompare(b.name) * (sort === "asc" ? 1 : -1));
  const actions = (p: Person) => <EmployeeRowActions id={p.id} self={p.self} canAdmin={admin} />;
  const options = (key: "department" | "manager") => Array.from(new Set(people.map(p => p[key]))).sort()
    .map(value => <option key={value}>{value}</option>);
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex min-w-48 flex-1 items-center gap-2 border-b border-border px-2 py-2">
        <Search size={16} aria-hidden /><input type="search" className="min-w-0 flex-1 bg-transparent text-sm" aria-label="Search employees"
          placeholder="Search employees, IDs, roles or emails…" value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      <select className={control + " max-w-full"} aria-label="Department" value={department} onChange={e => setDepartment(e.target.value)}>
        <option value="">All departments</option>{options("department")}
      </select>
      <select className={control + " max-w-full"} aria-label="Reporting manager" value={manager} onChange={e => setManager(e.target.value)}>
        <option value="">All managers</option>{options("manager")}
      </select>
      <select className={control} aria-label="Status" value={state} onChange={e => setState(e.target.value)}>
        <option value="">All statuses</option><option>Active</option><option>Inactive</option>
      </select>
      <select className={control} aria-label="Sort employees" value={sort} onChange={e => setSort(e.target.value)}>
        <option value="">Newest first</option><option value="asc">Name A–Z</option><option value="desc">Name Z–A</option>
      </select>
      <ViewSwitcher current={view} onChange={setView} views={[{ id: "kanban", label: "Kanban" }, { id: "list", label: "List" }]} />
    </div>
    <div role="status" className="text-xs text-muted">{rows.length} of {people.length} employees</div>
    {!rows.length ? <p className="p-6 text-center text-sm">No matching employees. Try another search or filter.</p> :
      view === "list" ? <ListView<Person> path="/employees" query={{}} search={false} rows={rows} getRowKey={p => p.id} getRowHref={href}
        columns={[
          { id: "name", label: "Employee", cell: p => <Link className="font-medium text-accent" href={href(p)}>{p.name}</Link> },
          { id: "code", label: "Employee ID", cell: p => p.code },
          { id: "role", label: "Designation", cell: p => p.role, group: p => p.role },
          { id: "department", label: "Department", cell: p => p.department, group: p => p.department },
          { id: "manager", label: "Reporting manager", cell: p => p.manager, group: p => p.manager },
          { id: "email", label: "Email", cell: p => p.email || "—" },
          { id: "status", label: "Status", cell: status, group: status },
          { id: "actions", label: "Actions", cell: actions, stopRowClick: true },
        ]} /> :
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,21rem),1fr))]">
        {rows.map(p => <article key={p.id} className="flex min-w-0 flex-col rounded-md border border-border bg-card shadow-sm transition hover:border-teal-500">
          <Link href={href(p)} prefetch={false} className="flex flex-1 gap-3 p-4">
            <span aria-hidden className={"grid size-16 shrink-0 place-items-center rounded-md text-xl font-semibold " + colors[(p.id.charCodeAt(0) || 0) % colors.length]}>
              {p.name.trim().split(/\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase()}
            </span>
            <div className="min-w-0 space-y-1 break-words text-sm">
              <h2 className="font-semibold text-accent">{p.name}</h2>
              <p>{p.role} · {p.department}</p>
              {p.email && <p className="flex items-center gap-2 text-xs text-muted"><Mail size={14} className="shrink-0" /><span className="break-all">{p.email}</span></p>}
              <p className="flex items-center gap-2 text-xs text-muted"><Network className="shrink-0" size={14} />{p.manager}</p>
            </div>
          </Link>
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs">
            <span>{p.code}</span><span className={p.active ? "text-teal-700" : "text-muted"}>{status(p)}</span>{actions(p)}
          </footer>
        </article>)}
      </div>}
  </div>;
}
