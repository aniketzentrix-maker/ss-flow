"use client";

import Link from "next/link";
import { ChevronRight, Home } from "lucide-react";
import type { DeskCrumb } from "@/lib/desk-breadcrumbs";

const CRUMB_INK = "text-[#4b5c70]";
const CRUMB_CURRENT = "text-[#152033]";

/**
 * Shared desk breadcrumb trail — Home icon + chevron path.
 * Used by the shell page nav so every module gets one consistent trail.
 */
export function DeskBreadcrumbs({
  crumbs,
  className = "",
}: {
  crumbs: DeskCrumb[];
  className?: string;
}) {
  if (!crumbs.length) return null;

  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className={`flex flex-wrap items-center gap-1.5 text-[13px] ${CRUMB_INK}`}>
        {crumbs.map((crumb, index) => {
          const last = index === crumbs.length - 1;
          const isHome = index === 0 && (crumb.label === "Home" || crumb.label === "Shop");

          return (
            <li key={`${crumb.href}-${index}`} className="flex min-w-0 items-center gap-1.5">
              {index > 0 ? (
                <ChevronRight
                  className="size-3.5 shrink-0 opacity-55"
                  strokeWidth={2}
                  aria-hidden
                />
              ) : null}

              {last ? (
                <span
                  className={`inline-flex min-w-0 items-center gap-1.5 truncate font-semibold ${CRUMB_CURRENT}`}
                  aria-current="page"
                >
                  {isHome ? (
                    <Home className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
                  ) : null}
                  <span className="truncate">{crumb.label}</span>
                </span>
              ) : (
                <Link
                  href={crumb.href}
                  className={`inline-flex min-w-0 items-center gap-1.5 truncate font-medium transition-colors hover:text-[var(--ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${CRUMB_INK}`}
                >
                  {isHome ? (
                    <Home className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
                  ) : null}
                  <span className="truncate">{crumb.label}</span>
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
