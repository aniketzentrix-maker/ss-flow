import { AutoFilters } from "@/components/auto-filters";
import { canRequestPoApproval } from "@/modules/procurement/order-approval";
import { prisma } from "@/db";
import { purchaseMaterialIds, purchaseProductOptions } from "@/modules/procurement/domain";
import { materialOptions } from "@/modules/masters/material-options";
import { PurchaseOrderRowActions } from "@/components/purchase-order-row-actions";
import { PurchaseForm } from "@/components/forms";
import { FilterLayout } from "@/components/filter-layout";
import { CreateDialog } from "@/components/create-dialog";
import { DataTable } from "@/components/desk";
import { PageHeader } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { plantIdsForSession, requirePage } from "@/lib/access";
import { labelFor, money, toneFor, when } from "@/lib/format";
import { ensurePortalSupplierRecords } from "@/lib/masters";
import { listAllSuppliers, listOrders, listPlants } from "@/lib/queries";
import { listAllUnits, listDistinctCatalogProducts } from "@/modules/masters/product-catalog";

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    supplier?: string;
    plant?: string;
    status?: string;
    category?: string;
    material?: string;
    from?: string;
    to?: string;
  }>;
}) {
  const session = await requirePage("purchase.manage");
  const plantIds = await plantIdsForSession(session);
  await ensurePortalSupplierRecords(session.plantIds, session.userId);
  const filters = await searchParams;
  const [options, suppliers, materials, plants, units, products] = await Promise.all([
    materialOptions(plantIds),
    listAllSuppliers(),
    prisma.materialMaster.findMany({
      where: { plantId: { in: plantIds } },
      select: {
        id: true, plantId: true, code: true, active: true, purchaseUom: true, uom: true,
        productVariant: { select: { productId: true } },
      },
    }),
    listPlants(plantIds),
    listAllUnits(),
    plantIds.length ? listDistinctCatalogProducts({ plantIds }) : [],
  ]);
  const orders = await listOrders(plantIds, {
    supplierId: filters.supplier,
    plantId: filters.plant,
    status: filters.status,
    materialIds: purchaseMaterialIds(products, materials, filters.material, filters.category),
    from: filters.from,
    to: filters.to,
  });
  const purchaseMaterials = purchaseProductOptions(products, materials.filter(m => m.active));
  const unitSymbols = [...new Set(units.map((row) => row.symbol.toUpperCase()))].sort();
  const plantNameById = new Map(plants.map((row) => [row.id, row.name]));
  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase orders"
        detail="Draft → submit → approve → send → receive. Stock posts only when a GRN is posted."
        action={
          <CreateDialog label="Create purchase order" title="Create purchase order">
            <PurchaseForm
              showApproval={canRequestPoApproval(session)}
              options={options}
              plants={plants.map((row) => ({ id: row.id, name: row.name }))}
              suppliers={suppliers.map((row) => ({
                id: row.id,
                name: row.name,
                code: row.code,
                plantId: row.plantId,
                plantName: row.plant.name ?? plantNameById.get(row.plantId),
                contact: row.contact ?? undefined,
                phone: row.phone ?? undefined,
                email: row.email ?? undefined,
              }))}
              materials={purchaseMaterials}
              units={unitSymbols}
            />
          </CreateDialog>
        }
      />
      <FilterLayout filter={<form method="get" action="/purchase-orders" className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-3 lg:grid-cols-6">
        <select name="supplier" defaultValue={filters.supplier ?? ""} className="h-10 rounded-lg border border-border px-2 text-sm">
          <option value="">All suppliers</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select name="status" defaultValue={filters.status ?? ""} className="h-10 rounded-lg border border-border px-2 text-sm">
          <option value="">All statuses</option>
          {["draft", "pending_approval", "approved", "sent", "partial", "received", "cancelled"].map((s) => (
            <option key={s} value={s}>
              {labelFor(s)}
            </option>
          ))}
        </select>
        <select name="category" defaultValue={filters.category ?? ""} className="h-10 rounded-lg border border-border px-2 text-sm">
          <option value="">All categories</option>
          <option value="trading">Trading</option>
          <option value="manufactured">Manufactured</option>
        </select>
        <select name="material" defaultValue={filters.material ?? ""} className="h-10 rounded-lg border border-border px-2 text-sm">
          <option value="">All materials</option>
          {purchaseMaterials.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <input type="date" name="from" defaultValue={filters.from ?? ""} className="h-10 rounded-lg border border-border px-2 text-sm" />
        <input type="date" name="to" defaultValue={filters.to ?? ""} className="h-10 rounded-lg border border-border px-2 text-sm" />
        <button type="submit" className="cursor-pointer h-10 rounded-lg bg-steel text-sm font-medium text-white md:col-span-2 lg:col-span-1">
          Filter
        </button>
      </form>}>
      <DataTable<(typeof orders)[number]>
        emptyTitle="No purchase orders"
        emptyDetail="Create an order for incoming steel. Receipts update inventory when posted."
        rows={orders}
        getRowKey={order => order.id}
        getRowHref={order => "/purchase-orders/" + order.id}
        columns={[
          { id: "number", header: "Number", cell: order => order.number },
          { id: "supplier", header: "Supplier", cell: order => order.supplier.name },
          {
            id: "status", header: "Status",
            cell: order => <StatusBadge label={labelFor(order.status)} tone={toneFor(order.status)} />,
          },
          { id: "expected", header: "Expected", cell: order => when(order.expectedDate) },
          {
            id: "value", header: "Value",
            cell: order => money(order.items.reduce((sum, item) => sum + Number(item.qty) * Number(item.rate), 0)),
          },
          {
            id: "actions", header: "Actions", stopRowClick: true,
            headerClassName: "w-28 text-right",
            cell: order => (
              <PurchaseOrderRowActions id={order.id} number={order.number}
                canDelete={session.permissions.has("purchase.cancel")} />
            ),
          },
        ]}
      />
      </FilterLayout>
    </div>
  );
}
