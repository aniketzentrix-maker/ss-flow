import { RecordRows, ModuleHeader } from "@/components/erp/module-pages";
import { catalogStock } from "@/modules/masters/catalog-stock";
import { stockDestination } from "@/lib/stock-destination";
import { Decimal } from "@prisma/client/runtime/library";
import Link from "next/link";
import { AutoFilters } from "@/components/auto-filters";
import { InventoryCards } from "@/components/listing-cards";
import { ListingPagination } from "@/components/listing-pagination";
import { controlClass } from "@/components/ui";
import { prisma } from "@/db";
import { primaryPlant, requireAnyPage } from "@/lib/access";
import { formatQty, labelFor, money, when } from "@/lib/format";
import { listPage } from "@/lib/listing";
import { RECEIPT_STATUSES } from "@/modules/procurement/domain";

const pageSize = 10;

function stockInStatusLabel(status: string) {
  return status === RECEIPT_STATUSES.posted ? "Confirmed" : labelFor(status);
}

export default async function Inward({ searchParams }: {
  searchParams: Promise<{ q?: string; page?: string; status?: string }>;
}) {
  const session = await requireAnyPage("purchase.manage","purchase.approve");
  const plantId=primaryPlant(session);
  const params = await searchParams;
  const q = String(params.q ?? "").trim().slice(0, 100);
  const page = listPage(params.page);
  const search = { contains: q, mode: "insensitive" as const };
  const statuses: string[] = Object.values(RECEIPT_STATUSES);
  const status = params.status && statuses.includes(params.status) ? params.status : undefined;
  const where = {
    plantId, status,
    OR: q ? [
      { number: search }, { invoiceNo: search }, { challanNo: search },
      { order: { number: search } }, { order: { supplier: { name: search } } },
      { items: { some: { OR: [{ batchNo: search }, { internalBatchNo: search }, { batch: { batchNo: search } }] } } },
    ] : undefined,
  };
  const [groups, receipts] = await Promise.all([
    prisma.goodsReceipt.groupBy({ by: ["status"], where, _count: true }),
    prisma.goodsReceipt.findMany({
      where,
      select: {
        id: true, number: true, receivedBy: true, receivedAt: true, invoiceNo: true, status: true,
        order: { select: { number: true, supplier: { select: { name: true } } } },
        items: { select: { locationId: true, acceptedQty: true, uom: true, orderItem: { select: { rate: true, materialId: true, description: true } } } },
      },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      take: pageSize, skip: (page - 1) * pageSize,
    }),
  ]);
  const total = groups.reduce((n, group) => n + group._count, 0);
  const counts = Object.fromEntries(groups.map(group => [stockInStatusLabel(group.status), group._count]));
  const locationIds = receipts.flatMap(row => row.items.flatMap(item => item.locationId ? [item.locationId] : []));
  const [users, locations, catalog] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: receipts.map(row => row.receivedBy) } }, select: { id: true, name: true },
    }),
    prisma.storageLocation.findMany({
      where: { id: { in: locationIds }, warehouse: { plantId } },
      select: { id: true, warehouse: { select: { name: true } } },
    }),
    catalogStock([plantId]),
  ]);
  const names = new Map(users.map(user => [user.id, user.name]));
  const destinations = new Map(locations.map(loc => [loc.id, stockDestination(loc.warehouse.name)]));
  const rows = receipts.map(row => {
    const quantities = new Map<string, Decimal>();
    const products = new Set<string>();
    const warehouses = new Set<string>();
    let value = new Decimal(0);
    for (const line of row.items) {
      const product = catalog.byMaterial.get(line.orderItem.materialId)?.name ?? line.orderItem.description;
      if (product) products.add(product);
      quantities.set(line.uom, (quantities.get(line.uom) ?? new Decimal(0)).plus(line.acceptedQty));
      value = value.plus(line.acceptedQty.mul(line.orderItem.rate));
      const destination = line.locationId && destinations.get(line.locationId);
      if (destination) warehouses.add(destination);
    }
    return [
      row.number, names.get(row.receivedBy) || row.receivedBy, when(row.receivedAt), row.invoiceNo || "-",
      row.order.supplier.name, row.order.number, [...products].join(", ") || "-", [...warehouses].join(", ") || "-",
      [...quantities].map(([unit, qty]) => formatQty(qty, unit)).join(", ") || "-",
      money(value), stockInStatusLabel(row.status),
    ];
  });
  return (
    <div className="space-y-3">
      <ModuleHeader title="Stock In" detail="Warehouse receipts, newest first. Material value uses accepted quantity at the PO rate."
        action={session.permissions.has("purchase.manage")&&<Link className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white" href="/receipts/new">Add Stock</Link>} />
      <InventoryCards label="Stock In records" list={{ total, counts }} />
      <AutoFilters className="flex flex-wrap items-end gap-2 rounded-md border border-border bg-card p-3">
        <label className="grid min-w-48 flex-1 gap-1 text-sm">Search
          <input name="q" type="search" defaultValue={q} maxLength={100} placeholder="Stock ID, GRN, PO, supplier, invoice, challan or batch" className={controlClass} />
        </label>
        <label className="grid gap-1 text-sm">Status
          <select name="status" defaultValue={status} className={controlClass}>
            <option value="">All statuses</option>
            {statuses.map(value => <option key={value} value={value}>{stockInStatusLabel(value)}</option>)}
          </select>
        </label>
      </AutoFilters>
      <RecordRows groups={[4, 7, 10]} boardIndex={10} columns={["Stock In ID", "Stock In By", "Stock In Date", "Invoice Number", "Supplier", "PO ID", "Product Name", "Destination", "Qty", "Material Value", "Status"]}
        rows={rows} rowKeys={receipts.map(row => row.id)} rowHrefs={receipts.map(row => "/receipts/" + row.id)}
        emptyTitle="No matching stock receipts" />
      <ListingPagination path="/inventory/inward" filters={{ q, status }} page={page} pageSize={pageSize}
        total={total} noun="receipts" showSinglePage={total >= pageSize} />
    </div>
  );
}
