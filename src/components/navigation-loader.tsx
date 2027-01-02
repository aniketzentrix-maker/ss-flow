"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";

export function NavigationLoader() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [pendingFromRoute, setPendingFromRoute] = useState<string | null>(null);
  const routeKey = `${pathname}?${search}`;
  const loading = pendingFromRoute === routeKey;

  useEffect(() => {
    let timeout: number | undefined;
    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      let destination: URL;
      try {
        destination = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (destination.origin !== window.location.origin) return;
      if (
        destination.pathname === window.location.pathname &&
        destination.search === window.location.search &&
        destination.hash === window.location.hash
      ) return;

      setPendingFromRoute(`${window.location.pathname}?${window.location.search.slice(1)}`);
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => setPendingFromRoute(null), 15_000);
    }

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.clearTimeout(timeout);
    };
  }, []);

  if (!loading) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-[100] flex justify-center px-3 pt-3" role="status" aria-live="polite" aria-label="Loading page" aria-busy="true">
      <div className="flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm font-medium text-ink shadow-lg">
        <LoaderCircle className="size-4 animate-spin text-accent" aria-hidden="true" />
        Loading page…
      </div>
      <span className="sr-only">Loading page</span>
    </div>
  );
}
