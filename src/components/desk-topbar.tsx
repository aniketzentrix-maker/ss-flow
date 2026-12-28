"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Grid2X2, Menu, Search } from "lucide-react";
import { NAV_ICONS, type DeskNavItem } from "@/lib/desk-nav-ui";
import { moduleForPath, visibleApplications } from "@/lib/erp-applications";
import { BrandLogo } from "@/components/brand-logo";
import { NotificationBell, type BellNote } from "@/components/notification-bell";
import { DeskNavGreeting, DeskNavUserChip, DeskSignOutButton } from "@/components/desk-user-menu";

type HeaderProps = {
  mode: "desk" | "shop";
  email: string;
  items: DeskNavItem[];
  notes: BellNote[];
  unread: number;
  greetingLabel: string;
  dateLabel: string;
  userName: string;
  onOpenMenu: () => void;
};

const panel = "absolute top-full z-30 mt-1 max-h-[70dvh] overflow-auto rounded-md border border-slate-200 bg-white p-1 shadow-lg";
const row = "block rounded px-3 py-2 text-sm hover:bg-slate-100 aria-[current=page]:bg-blue-50 aria-[current=page]:text-blue-800";

function Dropdown({ label, trigger, children, align = "right" }: {
  label: string; trigger: React.ReactNode; children: React.ReactNode; align?: "left" | "right";
}) {
  const root = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function close(event: Event) {
      if (root.current && !root.current.contains(event.target as Node)) root.current.open = false;
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
    };
  }, []);
  return <details ref={root} className="group sm:relative" onKeyDown={e => {
    if (e.key === "Escape") {
      e.currentTarget.open = false;
      e.currentTarget.querySelector("summary")?.focus();
    }
  }}>
    <summary aria-label={label} className="flex h-10 cursor-pointer list-none items-center gap-1 rounded px-1 text-sm hover:bg-slate-100 group-open:bg-blue-50 [&::-webkit-details-marker]:hidden">
      {trigger}<ChevronDown aria-hidden size={14} className="shrink-0 group-open:rotate-180" />
    </summary>
    <div className={panel + " inset-x-2 sm:inset-x-auto sm:w-60 " + (align === "left" ? "sm:left-0" : "sm:right-0")}
      onClick={e => { if ((e.target as Element).closest("a") && root.current) root.current.open = false; }}>
      {children}
    </div>
  </details>;
}

function PageSearch({ items }: { items: DeskNavItem[] }) {
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const matches = items.filter(item => [item.label, moduleForPath(item.href)?.label]
    .some(label => label?.toLowerCase().includes(term)));
  return <div className="sm:relative" onKeyDown={e => {
    if (e.key === "Escape") {
      e.currentTarget.querySelector("input")?.blur();
      setQuery("");
    }
  }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setQuery(""); }}>
    <label className="flex h-10 cursor-text items-center rounded-md px-2 sm:h-9 sm:w-44 sm:bg-slate-100 xl:w-56">
      <Search aria-hidden size={17} className="shrink-0 text-slate-600" />
      <input type="search" aria-label="Find a page" placeholder="Find a page" value={query}
        onChange={e => setQuery(e.target.value)}
        className="min-w-0 text-sm outline-blue-600 max-sm:absolute max-sm:size-px max-sm:opacity-0 max-sm:focus:inset-x-2 max-sm:focus:top-full max-sm:focus:h-11 max-sm:focus:w-[calc(100%-1rem)] max-sm:focus:bg-white max-sm:focus:px-3 max-sm:focus:opacity-100 sm:ml-2 sm:flex-1" />
    </label>
    {term && <div className={panel + " inset-x-2 max-sm:mt-12 sm:right-0 sm:left-auto sm:w-72"}>
      {matches.map(item => <Link key={item.href} prefetch={false} href={item.href} className={row}
        onClick={() => setQuery("")}>
        <span className="text-slate-500">{moduleForPath(item.href)?.label ?? item.group} / </span>{item.label}
      </Link>)}
      {!matches.length && <p role="status" className="p-3 text-sm">No matching page</p>}
    </div>}
  </div>;
}

function ModuleNavigation({ items, path }: { items: DeskNavItem[]; path: string }) {
  const current = moduleForPath(path);
  const app = visibleApplications(items).find(entry => entry.id === current?.id);
  const Icon = current ? NAV_ICONS[current.routes[0]] ?? Grid2X2 : Grid2X2;
  const links = app?.links ?? [];
  const active = links.filter(link => path === link.href || path.startsWith(link.href + "/"))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const name = current?.label ?? (path === "/applications" ? "Applications" : "SS Metals");
  function link(item: DeskNavItem, inline = false) {
    return <Link href={item.href} prefetch={false} key={item.href}
      aria-current={active === item ? "page" : undefined}
      className={inline ? "flex h-14 min-w-0 items-center border-b-2 border-transparent px-2 text-sm hover:bg-slate-50 aria-[current=page]:border-blue-700 aria-[current=page]:text-blue-800" : row}>
      <span className="block truncate">{item.label}</span>
    </Link>;
  }
  const identity = <><Icon aria-hidden size={19} className="hidden shrink-0 text-blue-700 sm:block" />
    <span className="block max-w-[29vw] truncate font-semibold sm:max-w-36">{name}</span></>;
  return <nav aria-label="Module navigation" className="flex min-w-0 flex-1 items-center gap-2">
    <Link href={app ? "/applications?from=" + app.id : "/applications"} aria-label="Open applications"
      prefetch={false} className="grid size-10 shrink-0 place-items-center rounded-md bg-blue-700 text-white hover:bg-blue-800">
      <Grid2X2 size={20} />
    </Link>
    <div className="hidden shrink-0 border-r border-slate-200 pr-3 md:block"><BrandLogo variant="navbar" /></div>
    {app ? <Dropdown label={name + " pages"} trigger={identity} align="left">
      {links.map(item => link(item))}
    </Dropdown> : <div className="flex items-center gap-1 text-sm">{identity}</div>}
    {links.length > 1 && <div className="hidden min-w-0 items-center lg:flex">
      {links.slice(0, 2).map(item => link(item, true))}
      {links.length > 2 && <Dropdown label="More pages" trigger={active && links.slice(2).includes(active) ?
        <span className="max-w-28 truncate text-blue-700">{active.label}</span> : "More"}>
        {links.slice(2).map(item => link(item))}
      </Dropdown>}
    </div>}
  </nav>;
}

export function DeskTopbar({ mode, email, items, notes, unread, greetingLabel, dateLabel, userName, onOpenMenu }: HeaderProps) {
  const path = usePathname();
  const shop = mode === "shop";
  return <header className={"sticky top-0 z-20 flex shrink-0 items-center border-b border-slate-200 bg-white " +
    (shop ? "h-16 gap-3 px-4 lg:px-8" : "h-14 gap-1 px-2 sm:gap-3 sm:px-4")}>
    {shop ? <>
      <button type="button" className="grid size-10 shrink-0 place-items-center lg:hidden"
        onClick={onOpenMenu} aria-label="Open navigation menu"><Menu size={20} /></button>
      <div className="shrink-0 lg:hidden"><BrandLogo variant="navbar" /></div>
      <DeskNavGreeting greetingLabel={greetingLabel} dateLabel={dateLabel} />
    </> : <ModuleNavigation key={path} items={items} path={path} />}
    <div className={shop ? "ml-auto hidden lg:block" : "shrink-0"}>
      <PageSearch key={path} items={items} />
    </div>
    <div className="ml-auto flex shrink-0 items-center gap-1 lg:ml-0">
      {/* Anchor the bell panel to the full header on narrow screens. */}
      <div className="max-sm:[&>div]:static max-sm:[&>div>div.absolute]:right-3 max-sm:[&>div>div.absolute]:top-full">
        <NotificationBell notes={notes} unread={unread} variant="desk" />
      </div>
      {shop ? <><DeskNavUserChip name={userName} /><DeskSignOutButton /></> :
        <Dropdown key={path} label="User profile" trigger={<DeskNavUserChip name={userName} />}>
          <div className="border-b border-border px-3 py-2 text-sm">
            <strong className="block break-words">{userName}</strong>
            <span className="block break-all text-xs text-slate-600">{email}</span>
          </div>
          <DeskSignOutButton showLabel />
        </Dropdown>}
    </div>
  </header>;
}
