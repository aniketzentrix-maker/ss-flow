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
  const materialId = { in: catalog.ids() };
  const orders = await prisma.purchaseOrder.findMany({
    where: { plantId, items: { some: { materialId } }, status: { in: RECEIVABLE_PO_STATUSES } },
    select: { id: true, number: true, supplier: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const selected = orders.find(row => row.id === orderId);
  const [order, locations] = await Promise.all([
    selected ? prisma.purchaseOrder.findFirst({
      where: { id: selected.id, plantId, status: { in: RECEIVABLE_PO_STATUSES } },
      select: {
        id: true,
        items: {
          where: { materialId },
          orderBy: { id: "asc" },
          select: {
            grade: true, finish: true, thickness: true, width: true,
            id: true, materialId: true, qty: true, receivedQty: true, rejectedQty: true, rate: true, uom: true,
            receiptItems: { where: { receipt: { status: "draft" } }, select: { acceptedQty: true } },
          },
        },
      },
    }) : null,
    listLocations([plantId]),
  ]);
  return (
    <div className="space-y-5">
      <PageHeader title="Add stock" detail="Select a PO and enter the quantities received today. Accepted quantities become available immediately." />
      <StockOrderPicker selected={selected?.id} orders={orders.map(row => ({
        id: row.id, label: row.number + " / " + row.supplier.name,
      }))} />
      {orderId && !order && <p role="alert">This order is unavailable for receiving. Select another PO.</p>}
      {!locations.length && <p role="alert">Add a warehouse location for this plant before receiving stock.</p>}
      <ReceiptForm supplier={order ? selected?.supplier.name ?? "" : ""} orderId={order?.id ?? ""}
        locations={locations.map(row => ({
          id: row.id,
          label: locations.some(other => other.id !== row.id && other.warehouseId === row.warehouseId)
            ? stockDestination(row.warehouse.name) + " / " + row.name
            : stockDestination(row.warehouse.name),
        }))}
        lines={(order?.items ?? []).map(item => {
          const remaining = item.receiptItems.reduce(
            (open, draft) => open.minus(draft.acceptedQty), item.qty.minus(item.receivedQty),
          );
          return {
            id: item.id, uom: item.uom,
            rate: item.rate.toString(), product: catalog.byMaterial.get(item.materialId)!.name,
            grade: item.grade || "-", finish: item.finish || "-",
            thickness: item.thickness?.toString() ?? "-",
            width: item.width?.toString() ?? "-",
            ordered: formatQty(item.qty, item.uom),
            received: formatQty(item.receivedQty.plus(item.rejectedQty), item.uom),
            remainingQty: remaining.isNegative() ? "0" : remaining.toFixed(3),
            open: formatQty(remaining.isNegative() ? 0 : remaining, item.uom) + (item.receiptItems.length ? " after drafts" : ""),
          };
        })} />
    </div>
  );
}
