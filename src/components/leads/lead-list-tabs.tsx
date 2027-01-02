import Link from "next/link";

const tabs = [
  { id: "all", label: "All leads" },
  { id: "discarded", label: "Discarded leads" },
] as const;

export type LeadListTab = (typeof tabs)[number]["id"];

export function LeadListTabs({
  active,
  discardedCount,
}: {
  active: LeadListTab;
  discardedCount?: number;
}) {
  return (
    <nav className="flex flex-wrap gap-4 border-b border-border">
      {tabs.map((tab) => {
        const href = tab.id === "all" ? "/leads" : `/leads?tab=${tab.id}`;
        const count =
          tab.id === "discarded" && typeof discardedCount === "number" ? discardedCount : null;
        return (
          <Link
            key={tab.id}
            href={href}
            prefetch={false}
            aria-current={active === tab.id ? "page" : undefined}
            className={`border-b-2 px-1 py-2 text-sm font-medium transition ${
              active === tab.id
                ? "border-accent text-accent"
                : "border-transparent text-muted hover:text-[var(--ink)]"
            }`}
          >
            {tab.label}
            {count != null ? (
              <span className="ml-1.5 text-xs font-normal opacity-80">({count})</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
