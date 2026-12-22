import { catalogStock } from "@/modules/masters/catalog-stock";
import { stockDestination } from "@/lib/stock-destination";
import { prisma } from "@/db";
import { RECEIVABLE_PO_STATUSES } from "@/modules/procurement/domain";
import { StockOrderPicker } from "@/components/inventory/stock-order-picker";
import { ReceiptForm } from "@/components/forms";
import { PageHeader } from "@/components/ui";
import { primaryPlant, requirePage } from "@/lib/access";
import { listLocations } from "@/lib/queries";
import { formatQty } from "@/lib/format";

export default async function ReceiptPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const plantId = primaryPlant(await requirePage("purchase.manage"));
  const { order: orderId } = await searchParams;
  const catalog = await catalogStock([plantId]);
  const [openOrders, allLocations] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where: { plantId, status: { in: RECEIVABLE_PO_STATUSES } },
      include: {
        supplier: true,
        items: {
          orderBy: { id: "asc" },
          include: {
            receiptItems: { where: { receipt: { status: "draft" } }, select: { deliveredQty: true } },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
    listLocations([plantId]),
  ]);
  const locations = allLocations.filter((l) => l.active);
  const orders = openOrders
    .map((o) => ({
      ...o,
      items: o.items.map((i) => ({
        ...i,
        remaining: i.receiptItems.reduce(
          (n, l) => n.minus(l.deliveredQty),
          i.qty.minus(i.receivedQty).minus(i.pendingQcQty),
        ),
      })),
    }))
    .filter((o) => o.items.some((i) => !i.closedAt && i.remaining.gt(0)));
  const order = orders.find((o) => o.id === orderId);
  return (
    <div className="space-y-5">
      <PageHeader
        title="Add stock"
        detail="Select a PO and enter the quantities received today. Accepted quantities become available immediately."
      />
      <StockOrderPicker
        selected={order?.id}
        orders={orders.map((row) => ({
          id: row.id,
          label: [
            row.number,
            row.supplier.name,
            row.createdAt.toISOString().slice(0, 10),
            row.items
              .filter((i) => !i.closedAt && i.remaining.gt(0))
              .map((i) => formatQty(i.remaining, i.uom))
              .join(", ") + " open",
          ].join(" / "),
        }))}
      />
      {orderId && !order && <p role="alert">This order is unavailable for receiving. Select another PO.</p>}
      {!locations.length && (
        <p role="alert">Add a warehouse location for this plant before receiving stock.</p>
      )}
      <ReceiptForm
        key={orderId}
        supplier={order?.supplier.name ?? ""}
        orderId={order?.id ?? ""}
        locations={locations.map((row) => ({
          id: row.id,
          label: locations.some((other) => other.id !== row.id && other.warehouseId === row.warehouseId)
            ? stockDestination(row.warehouse.name) + " / " + row.name
            : stockDestination(row.warehouse.name),
        }))}
        lines={(order?.items ?? []).map((item) => {
          return {
            id: item.id,
            uom: item.uom,
            rate: item.rate.toString(),
            tax: item.taxPct.toString(),
            product: catalog.byMaterial.get(item.materialId)?.name ?? item.description,
            specs: [
              item.grade,
              item.finish,
              item.thickness && item.thickness + " mm thick",
              item.width && item.width + " mm wide",
              item.length && item.length + " mm long",
              item.diameter && "Ø " + item.diameter,
            ]
              .filter(Boolean)
              .join(" / "),
            ordered: formatQty(item.qty, item.uom),
            received:
              "Accepted " +
              item.receivedQty +
              " · Rejected " +
              item.rejectedQty +
              " · QC " +
              item.pendingQcQty,
            open: item.closedAt
              ? "Closed"
              : formatQty(item.remaining, item.uom) + (item.receiptItems.length ? " after drafts" : ""),
            closed: !!item.closedAt || !item.remaining.gt(0),
          };
        })}
      />
    </div>
  );
}
