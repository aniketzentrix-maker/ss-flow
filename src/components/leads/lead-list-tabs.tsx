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
    <nav className="mb-4 flex flex-wrap gap-2 border-b border-border pb-3">
      {tabs.map((tab) => {
        const href = tab.id === "all" ? "/leads" : `/leads?tab=${tab.id}`;
        const count =
          tab.id === "discarded" && typeof discardedCount === "number" ? discardedCount : null;
        return (
          <Link
            key={tab.id}
            href={href}
            prefetch={false}
            className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
              active === tab.id
                ? "bg-[var(--accent-soft)] text-[var(--brand)]"
                : "text-muted hover:bg-muted/30 hover:text-[var(--ink)]"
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
