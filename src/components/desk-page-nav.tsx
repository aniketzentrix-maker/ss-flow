"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, ChevronRight } from "lucide-react";
import {
  backLabelForHref,
  buildDeskBreadcrumbs,
  resolveDeskBackHref,
} from "@/lib/desk-breadcrumbs";
import { useDeskPageNavLabel } from "@/components/desk-page-label";

export function DeskPageNav() {
  const pathname = usePathname() || "/dashboard";
  const currentLabel = useDeskPageNavLabel();
  const crumbs = buildDeskBreadcrumbs(pathname).map((crumb, index, list) =>
    index === list.length - 1 && currentLabel ? { ...crumb, label: currentLabel } : crumb,
  );
  const backHref = resolveDeskBackHref(pathname);
  const showBack = Boolean(backHref);
  const isRoot = crumbs.length <= 1;

  if (isRoot && !showBack) {
    return (
      <nav aria-label="Breadcrumb" className="mb-4">
        <ol className="flex flex-wrap items-center gap-1 text-[12px] text-[var(--ink-muted)]">
          <li className="font-medium text-[var(--ink)]">{crumbs[0]?.label}</li>
        </ol>
      </nav>
    );
  }

  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <nav aria-label="Breadcrumb" className="min-w-0">
        <ol className="flex flex-wrap items-center gap-1 text-[12px] text-[var(--ink-muted)]">
          {crumbs.map((crumb, index) => {
            const last = index === crumbs.length - 1;
            return (
              <li key={`${crumb.href}-${index}`} className="flex min-w-0 items-center gap-1">
                {index > 0 ? (
                  <ChevronRight className="size-3.5 shrink-0 opacity-50" strokeWidth={1.8} aria-hidden />
                ) : null}
                {last ? (
                  <span className="truncate font-medium text-[var(--ink)]" aria-current="page">
                    {crumb.label}
                  </span>
                ) : (
                  <Link
                    href={crumb.href}
                    className="truncate transition hover:text-[var(--ink)] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                  >
                    {crumb.label}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {showBack && backHref ? (
        <Link
          href={backHref}
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] shadow-sm transition hover:bg-[var(--bg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] sm:self-auto"
        >
          <ArrowLeft className="size-3.5" strokeWidth={1.8} aria-hidden />
          {backLabelForHref(backHref, crumbs)}
        </Link>
      ) : null}
    </div>
  );
}
