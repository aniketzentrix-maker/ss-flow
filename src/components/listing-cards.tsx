import { labelFor } from "@/lib/format";

export function ListingCards({ cards }: { cards: [string, number][] }) {
  return (
    <section aria-label="Filtered totals" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map(([label, count]) => (
        <div key={label} className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs font-medium uppercase text-muted">{label}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{count.toLocaleString("en-IN")}</p>
        </div>
      ))}
    </section>
  );
}

export function InventoryCards({ label, list }: {
  label: string;
  list: { total: number; counts?: Record<string, number> };
}) {
  const groups = Object.entries(list.counts ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
  return <ListingCards cards={[[label, list.total], ...groups.map(([key, value]): [string, number] => [labelFor(key), value])]} />;
}
