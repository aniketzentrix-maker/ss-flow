"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import {
  backLabelForHref,
  buildDeskBreadcrumbs,
  resolveDeskBackHref,
} from "@/lib/desk-breadcrumbs";
import { useDeskPageNavLabel } from "@/components/desk-page-label";
import { DeskBreadcrumbs } from "@/components/desk-breadcrumbs";

/** Single shell breadcrumb row (+ optional back) for all desk / shop pages. */
export function DeskPageNav() {
  const pathname = usePathname() || "/dashboard";
  const currentLabel = useDeskPageNavLabel();
  const crumbs = buildDeskBreadcrumbs(pathname).map((crumb, index, list) =>
    index === list.length - 1 && currentLabel ? { ...crumb, label: currentLabel } : crumb,
  );
  const backHref = resolveDeskBackHref(pathname);

  return (
    <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <DeskBreadcrumbs crumbs={crumbs} className="min-w-0" />
      {backHref ? (
        <Link
          href={backHref}
          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-[10px] border border-[#e5e8ee] bg-white px-3 py-1.5 text-[12px] font-medium text-[#243447] shadow-sm transition hover:bg-[#f5f7fa] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] sm:self-auto"
        >
          <ArrowLeft className="size-3.5" strokeWidth={1.8} aria-hidden />
          {backLabelForHref(backHref, crumbs)}
        </Link>
      ) : null}
    </div>
  );
}
