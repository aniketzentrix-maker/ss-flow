import { hasPermission } from "@/lib/rbac/authz";
import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireAnyPage } from "@/lib/access";

const pages = [
  ["inward", "Stock In", "Receive material against a purchase order.", "purchase.manage"],
  ["register", "Stock Register", "Check available and rejected quantities.", "inventory.view"],
  ["outward", "Stock Out", "Issue material from a warehouse batch.", "inventory.move"],
  ["ledger", "Stock History", "Review quantities, dates and who recorded each movement.", "inventory.view"],
] as const;

export default async function InventoryPage() {
  const session = await requireAnyPage("inventory.view", "inventory.move", "purchase.manage");
  return (
    <div className="space-y-5">
      <PageHeader title="Inventory" detail="Receive and issue warehouse stock." />
      <div className="grid gap-4 sm:grid-cols-2">
        {pages.map(([path, title, detail, permission]) => hasPermission(session, permission) && (
          <Link key={path} href={"/inventory/" + path} className="rounded-xl border border-border bg-card p-5 hover:border-accent">
            <h2 className="font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-muted">{detail}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
