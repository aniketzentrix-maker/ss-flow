"use client";

import Link from "next/link";
import { createContext, useContext, useState } from "react";
import { Grid2X2, Search } from "lucide-react";
import { NAV_ICONS, type DeskNavItem } from "@/lib/desk-nav-ui";
import { visibleApplications } from "@/lib/erp-applications";

export const ApplicationItems = createContext<DeskNavItem[]>([]);

const colors: Record<string, string> = {
  crm: "bg-teal-50 text-teal-700",
  sales: "bg-indigo-50 text-indigo-700",
  purchase: "bg-amber-50 text-amber-800",
  inventory: "bg-sky-50 text-sky-700",
  production: "bg-violet-50 text-violet-700",
  dispatch: "bg-orange-50 text-orange-700",
  quality: "bg-emerald-50 text-emerald-700",
  maintenance: "bg-rose-50 text-rose-700",
};

export function ErpLauncher({ current }: { current?: string }) {
  const items = useContext(ApplicationItems);
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const apps = visibleApplications(items).filter(app =>
    [app.label, ...app.links.map(item => item.label)].some(label => label.toLowerCase().includes(term))
  );
  return <section className="mx-auto max-w-5xl py-5 sm:py-10">
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
      <h1 className="text-xl font-semibold tracking-tight">Applications</h1>
      <label className="flex w-full items-center gap-2 rounded-md border border-border bg-white px-3 focus-within:border-blue-600 sm:w-80">
        <Search size={16} aria-hidden className="text-slate-500" />
        <input type="search" aria-label="Search applications" placeholder="Search applications or pages"
          className="h-10 min-w-0 flex-1 text-sm outline-none" value={query} onChange={e => setQuery(e.target.value)} />
      </label>
    </div>
    <nav aria-label="Applications" className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {apps.map(app => {
        const Icon = NAV_ICONS[app.routes[0]] ?? Grid2X2;
        const active = current === app.id;
        return <div key={app.id} className="min-w-0">
          <Link href={app.href} prefetch={false} aria-current={active ? "true" : undefined}
            className="relative flex min-h-32 flex-col items-center justify-center gap-3 rounded-lg border border-slate-200 bg-white p-3 text-center text-sm font-semibold shadow-sm hover:border-blue-400 hover:bg-blue-50 focus-visible:outline-blue-600 aria-[current=true]:border-blue-600">
            {active && <span className="absolute top-2 right-2 size-2 rounded-full bg-blue-600"><span className="sr-only">Current application</span></span>}
            <span className={"grid size-12 place-items-center rounded-lg " + (colors[app.id] ?? "bg-slate-100 text-slate-700")}>
              <Icon aria-hidden size={26} strokeWidth={1.8} />
            </span>
            {app.label}
          </Link>
          {term && app.links.filter(link => link.label.toLowerCase().includes(term)).map(link =>
            <Link key={link.href} href={link.href} prefetch={false} className="block rounded px-2 py-2 text-center text-sm text-blue-700 hover:underline">{link.label}</Link>)}
        </div>;
      })}
    </nav>
    {!apps.length && <p role="status" className="py-8 text-center text-sm text-slate-600">
      {term ? "No matching applications" : "No applications available for this account."}
    </p>}
  </section>;
}
