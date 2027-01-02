"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, Factory, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { SS_METALS_LETTERHEAD } from "@/modules/leads/quotations/company-letterhead";
import {
  NAV_ICONS,
  SIDEBAR_GROUP_ICONS,
  SIDEBAR_BLOCKS,
  itemByHref,
  type DeskNavItem,
  type SidebarBlock,
} from "@/lib/desk-nav-ui";

const SIDEBAR_WIDTH = 248;
const SIDEBAR_COLLAPSED_WIDTH = 56;
const ICON_STROKE = 1.75;

function groupOpenByPath(pathname: string, groupId: string, hrefs: string[]) {
  if (groupId === "jobs") {
    return (
      pathname === "/jobs" ||
      pathname.startsWith("/jobs/") ||
      pathname === "/job-approvals" ||
      pathname.startsWith("/job-approvals/")
    );
  }
  if (groupId === "production") {
    return (
      pathname.startsWith("/production") ||
      pathname.startsWith("/dispatch")
    );
  }
  if (groupId === "inventory") {
    return pathname === "/inventory" || pathname.startsWith("/inventory/") || pathname.startsWith("/stock-in") || pathname.startsWith("/stock-issue");
  }
  if (groupId === "quality") {
    return pathname.startsWith("/quality") || pathname.startsWith("/maintenance");
  }
  if (groupId === "reports") {
    return pathname.startsWith("/reports");
  }
  return hrefs.some((href) => pathname === href || pathname.startsWith(`${href}/`));
}

export function DeskSidebar({
  items,
  blocks = SIDEBAR_BLOCKS,
  mobileOpen,
  collapsed,
  onToggleCollapse,
  onMobileClose,
  onNavigate,
}: {
  items: DeskNavItem[];
  blocks?: SidebarBlock[];
  plantName: string;
  shiftLabel: string;
  mobileOpen: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onMobileClose: () => void;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const mobileDrawerRef = useRef<HTMLDivElement>(null);
  const [groupToggles, setGroupToggles] = useState<
    Record<string, { path: string; open: boolean }>
  >({});

  function isGroupOpen(groupId: string, hrefs: string[]) {
    const forced = groupToggles[groupId];
    if (forced?.path === pathname) return forced.open;
    return groupOpenByPath(pathname, groupId, hrefs);
  }

  function toggleGroup(groupId: string, hrefs: string[]) {
    const open = isGroupOpen(groupId, hrefs);
    if (collapsed) onToggleCollapse();
    setGroupToggles((prev) => ({
      ...prev,
      [groupId]: { path: pathname, open: collapsed || !open },
    }));
  }

  useEffect(() => {
    if (!mobileOpen) return;
    const root = mobileDrawerRef.current;
    const focusables = root
      ? Array.from(
          root.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement)
      : [];
    focusables[0]?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onMobileClose();
        return;
      }
      if (event.key !== "Tab" || !root || focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onMobileClose]);

  function isActive(href: string) {
    const hit =
      href === "/shop"
        ? pathname === "/shop"
        : pathname === href || pathname.startsWith(`${href}/`);
    if (!hit) return false;
    return !items.some(
      (item) =>
        item.href !== href &&
        item.href.startsWith(`${href}/`) &&
        (pathname === item.href || pathname.startsWith(`${item.href}/`)),
    );
  }

  function handleNav() {
    onNavigate?.();
    onMobileClose();
  }

  function renderLink(href: string, label: string, nested = false) {
    const Icon = NAV_ICONS[href] ?? Factory;
    const active = isActive(href);
    if (nested) {
      return (
        <Link
          key={href}
          href={href}
          prefetch={false}
          aria-current={active ? "page" : undefined}
          onClick={handleNav}
          className={`flex h-9 items-center rounded-md pl-9 pr-3 text-sm font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sb-active)] ${
            active
              ? "bg-[var(--sb-nested-active)] font-semibold text-[var(--sb-active)]"
              : "text-[var(--sb-text)] hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text-strong)]"
          }`}
        >
          <span className="truncate">{label}</span>
        </Link>
      );
    }
    const link = (
      <Link
        key={href}
        href={href}
        prefetch={false}
        aria-current={active ? "page" : undefined}
        title={collapsed ? label : undefined}
        onClick={handleNav}
        className={`flex h-9 items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sb-active)] ${collapsed ? "justify-center" : ""} ${
          active
            ? "bg-[var(--sb-active)] font-semibold text-[var(--sb-active-text)] shadow-sm"
            : "text-[var(--sb-text)] hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text-strong)]"
        }`}
      >
        <Icon
          className={`size-[18px] shrink-0 ${active ? "text-[var(--sb-active-text)]" : "text-[var(--sb-text)]"}`}
          strokeWidth={ICON_STROKE}
          aria-hidden
        />
        <span className={collapsed ? "sr-only" : "min-w-0 flex-1 truncate"}>{label}</span>
        {active && !collapsed ? (
          <ChevronRight
            className="size-4 shrink-0 text-[var(--sb-active-text)]"
            strokeWidth={ICON_STROKE}
            aria-hidden
          />
        ) : null}
      </Link>
    );

    return link;
  }

  type NavBlockEntry =
    | { kind: "link"; item: DeskNavItem }
    | {
        kind: "group";
        block: { type: "group"; id: string; label: string; hrefs: string[] };
        groupItems: DeskNavItem[];
      };

  const entries: NavBlockEntry[] = [];
  for (const block of blocks) {
    if (block.type === "link") {
      const item = itemByHref(items, block.href);
      if (item) entries.push({ kind: "link", item });
      continue;
    }
    const groupItems = block.hrefs
      .map((href) => itemByHref(items, href))
      .filter((item): item is DeskNavItem => Boolean(item));
    if (groupItems.length) entries.push({ kind: "group", block, groupItems });
  }

  const navBody = (
    <div className="space-y-1">
      {entries.map((entry) => {
        if (entry.kind === "link") {
          return renderLink(entry.item.href, entry.item.label);
        }
        const open = !collapsed && isGroupOpen(entry.block.id, entry.block.hrefs);
        const GroupIcon =
          SIDEBAR_GROUP_ICONS[entry.block.id] ?? NAV_ICONS[entry.groupItems[0]!.href] ?? Factory;
        const groupActive = entry.groupItems.some((item) => isActive(item.href));
        return (
          <div key={entry.block.id}>
            <button
              type="button"
              aria-expanded={open}
              onClick={() => toggleGroup(entry.block.id, entry.block.hrefs)}
              title={collapsed ? entry.block.label : undefined}
              className={`flex h-9 w-full items-center gap-2.5 rounded-md px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sb-active)] ${collapsed ? "justify-center" : ""} ${
                groupActive
                  ? "bg-[var(--sb-active)] font-semibold text-[var(--sb-active-text)] shadow-sm"
                  : "text-[var(--sb-text)] hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text-strong)]"
              }`}
            >
              <GroupIcon
                className={`size-[18px] shrink-0 ${
                  groupActive ? "text-[var(--sb-active-text)]" : "text-[var(--sb-text)]"
                }`}
                strokeWidth={ICON_STROKE}
                aria-hidden
              />
              <span className={collapsed ? "sr-only" : "min-w-0 flex-1 truncate text-left"}>{entry.block.label}</span>
              {!collapsed ? <ChevronRight
                className={`size-4 shrink-0 transition-transform duration-200 ${
                  groupActive ? "text-[var(--sb-active-text)]" : "text-[var(--sb-section-label)]"
                } ${open ? "rotate-90" : ""}`}
                strokeWidth={ICON_STROKE}
                aria-hidden
              /> : null}
            </button>
            {open && !collapsed ? (
              <div className="mt-1 space-y-0.5 pb-1">
                {entry.groupItems.map((item) => renderLink(item.href, item.label, true))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );

  const brandBlock = (
    <div className={`shrink-0 border-b border-white/10 ${collapsed ? "flex flex-col items-center gap-1 px-1.5 py-2" : "flex h-[60px] items-center gap-2 pl-3 pr-12 lg:pr-3"}`}>
      <Link
        href="https://ss-metals-ruby.vercel.app/"
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-w-0 flex-1 items-center gap-2.5 transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sb-active)]"
      >
        <div className="relative size-8 shrink-0 overflow-hidden rounded-md bg-white/5 ring-1 ring-white/10">
          <Image
            src={`/brand/${SS_METALS_LETTERHEAD.logoFile}`}
            alt="SS Metals"
            width={32}
            height={32}
            priority
            className="size-full object-contain"
          />
        </div>
        <div className={collapsed ? "sr-only" : "min-w-0 flex-1"}>
          <span className="block truncate text-sm font-semibold text-[var(--sb-text-strong)]">
            {SS_METALS_LETTERHEAD.companyName}
          </span>
        </div>
      </Link>
      <button type="button" onClick={onToggleCollapse} className="hidden size-8 shrink-0 place-items-center rounded-md text-[var(--sb-text)] hover:bg-[var(--sb-hover)] focus-visible:outline-2 focus-visible:outline-[var(--sb-active)] lg:grid" aria-expanded={!collapsed} aria-controls="desktop-navigation" aria-label={collapsed ? "Expand navigation" : "Collapse navigation"} title={collapsed ? "Expand navigation" : "Collapse navigation"}>
        {collapsed ? <PanelLeftOpen className="size-[18px]" strokeWidth={ICON_STROKE} /> : <PanelLeftClose className="size-[18px]" strokeWidth={ICON_STROKE} />}
      </button>
    </div>
  );

  const aside = (
    <aside
      style={{ width: collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH }}
      className="flex h-full shrink-0 flex-col overflow-hidden border-e border-white/10 bg-[var(--sb-bg)] text-[var(--sb-text)] transition-[width] duration-200 motion-reduce:transition-none"
    >
      {brandBlock}
      <nav aria-label="Workspace navigation" className="sidebar-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-2 py-2">
        {navBody}
      </nav>
    </aside>
  );

  return (
    <>
      <div id="desktop-navigation" className="sticky top-0 z-20 hidden h-dvh shrink-0 lg:flex">{aside}</div>
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-black/50"
            aria-label="Close menu overlay"
            onClick={onMobileClose}
          />
          <div
            ref={mobileDrawerRef}
            className="relative h-full w-[min(100%,235px)] overflow-hidden bg-[var(--sb-bg)] shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <button
              type="button"
              className="absolute right-2 top-3 z-10 grid size-9 place-items-center rounded-[10px] text-[var(--sb-text)] hover:bg-[var(--sb-hover)]"
              onClick={onMobileClose}
              aria-label="Close menu"
            >
              <X className="size-5" strokeWidth={ICON_STROKE} />
            </button>
            {aside}
          </div>
        </div>
      ) : null}
    </>
  );
}

export { SIDEBAR_WIDTH };
