import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

type Filters = Record<string, string | undefined>;

export function LeadPagination({ page, pageSize, total, filters }: {
  page: number; pageSize: number; total: number; filters: Filters;
}) {
  const last = Math.ceil(total / pageSize);
  if (last <= 1) return null;
  const start = Math.max(2, Math.min(page - 1, last - 3));
  const numbers = Array.from(new Set([1, start, start + 1, start + 2, last]))
    .filter(n => n <= last);
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    if (value && name !== "page") query.set(name, value);
  }
  function href(target: number) {
    const params = new URLSearchParams(query);
    if (target > 1) params.set("page", String(target));
    return params.size ? "/leads?" + params : "/leads";
  }
  const base = "inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-lg border text-sm font-medium focus-visible:ring-2 focus-visible:ring-info";
  const link = base + " border-border bg-card hover:bg-accent-soft";
  function arrow(previous: boolean) {
    const target = page + (previous ? -1 : 1);
    const label = previous ? "Previous" : "Next";
    const content = <>
      {previous && <ChevronLeft size={16} aria-hidden />}
      <span className="hidden sm:inline">{label}</span>
      {!previous && <ChevronRight size={16} aria-hidden />}
    </>;
    return target < 1 || target > last
      ? <button disabled aria-label={label} className={base + " border-border px-2 text-muted opacity-50"}>{content}</button>
      : <Link href={href(target)} aria-label={label} className={link + " px-2"}>{content}</Link>;
  }

  return (
    <nav aria-label="Lead pages" className="flex flex-wrap items-center justify-center gap-3 rounded-xl border border-border bg-card px-4 py-3 sm:justify-between">
      <p className="text-sm tabular-nums text-muted" aria-live="polite">
        Showing <strong className="text-foreground">{(page - 1) * pageSize + 1}&ndash;{Math.min(page * pageSize, total)}</strong> of {total} leads
      </p>
      <div className="flex items-center gap-1.5 tabular-nums">
        {arrow(true)}
        <span className="px-2 text-sm sm:hidden">Page {page} of {last}</span>
        <div className="hidden items-center gap-1.5 sm:flex">
          {numbers.map((n, i) => (
            <span key={n} className="inline-flex items-center gap-1.5">
              {i > 0 && n > numbers[i - 1] + 1 && <span className="px-1 text-muted" aria-hidden>&hellip;</span>}
              {n === page
                ? <span aria-current="page" className={base + " border-accent bg-accent px-2 text-white"}>{n}</span>
                : <Link aria-label={"Page " + n} href={href(n)} className={link + " px-2"}>{n}</Link>}
            </span>
          ))}
        </div>
        {arrow(false)}
      </div>
    </nav>
  );
}
