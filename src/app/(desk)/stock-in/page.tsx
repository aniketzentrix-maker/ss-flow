import Link from "next/link";
import { DeskListShell, DeskPrimaryCta, DataTable } from "@/components/desk";
import { StatusBadge } from "@/components/status-badge";
import { requireAnyPage } from "@/lib/access";
import { formatQty, labelFor, toneFor, when } from "@/lib/format";
import { listOrders } from "@/lib/queries";

function openQty(order: { items: { qty: unknown; receivedQty: unknown }[] }) {
  return order.items.reduce((total, item) => total + Math.max(0, Number(item.qty) - Number(item.receivedQty)), 0);
}

export default async function StockInPage() {
  const session = await requireAnyPage("inventory.receive", "purchase.manage");
  const orders = await listOrders(session.plantIds);
  const receivable = orders.filter((order) =>
    ["approved", "sent", "partial"].includes(order.status) && openQty(order) > 0,
  );

  return (
    <DeskListShell
      title="Stock In"
      detail="Receive material against an approved purchase order. Posting the goods receipt moves stock into QC hold."
      action={<DeskPrimaryCta href="/purchase-orders">Purchase orders</DeskPrimaryCta>}
    >
      <DataTable
        columns={[
          { id: "number", header: "Purchase order", cell: (row) => row.number },
          { id: "supplier", header: "Supplier", cell: (row) => row.supplier.name },
          { id: "plant", header: "Plant", cell: (row) => row.plant.name },
          { id: "status", header: "Status", cell: (row) => <StatusBadge label={labelFor(row.status)} tone={toneFor(row.status)} /> },
          { id: "expected", header: "Expected", cell: (row) => when(row.expectedDate) },
          {
            id: "open",
            header: "Open quantity",
            cell: (row) => formatQty(openQty(row).toString(), row.items[0]?.uom ?? "KG"),
          },
          {
            id: "action",
            header: "Action",
            stopRowClick: true,
            cell: (row) => (
              <Link className="font-medium text-accent hover:underline" href={`/receipts/new?order=${row.id}`}>
                Receive stock
              </Link>
            ),
          },
        ]}
        rows={receivable}
        getRowKey={(row) => row.id}
        getRowHref={(row) => `/purchase-orders/${row.id}`}
        emptyTitle="Nothing waiting for stock in"
        emptyDetail="Approve or send a purchase order first. Fully received orders are hidden here."
      />
    </DeskListShell>
  );
}
