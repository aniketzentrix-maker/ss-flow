import { CreateDialog } from "@/components/create-dialog";
import { catalogOptions } from "@/modules/masters/catalog-stock";
import { AutoFilters } from "@/components/auto-filters";
import { ListingCards } from "@/components/listing-cards";
import { ListingPagination } from "@/components/listing-pagination";
import { controlClass } from "@/components/ui";
import { listPage } from "@/lib/listing";
import { prisma } from "@/db";
import { SalesOrderFlowDialog } from "@/components/sales-order-flow-dialog";
import { CustomerForm } from "@/components/master-forms";
import { DataTable } from "@/components/desk";
import { SalesOrderRowActions } from "@/components/sales-order-row-actions";
import { EmptyState, PageHeader } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { requirePage } from "@/lib/access";
import { labelFor, toneFor, when } from "@/lib/format";
import { ensurePortalCustomerRecords } from "@/lib/masters";
import { listSalesOrderCustomers } from "@/lib/queries";

export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const page = listPage(params.page);
  const q = String(params.q ?? "").trim().slice(0, 120);
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const session = await requirePage("sales.view");
  if (session.permissions.has("sales.manage")) {
    await ensurePortalCustomerRecords(session.plantIds, session.userId);
  }
  const search = { contains: q, mode: "insensitive" as const };
  const scope = { plantId: { in: session.plantIds }, status: { not: "deleted" } };
  const where = {
    ...scope,
    status: { ...scope.status, equals: params.status || undefined },
    customerId: /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(params.customer ?? "") ? params.customer : undefined,
    OR: q ? [{ number: search }, { poNumber: search }, { customer: { name: search } },
      { items: { some: { product: { name: search } } } }] : undefined,
  };
  const [orders, groups, statuses, customers, products, priceBooks, leads] = await Promise.all([
    prisma.salesOrder.findMany({
      where, include: { customer: true, priceBook: { select: { name: true } } }, skip: (page - 1) * 20, take: 20,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
    prisma.salesOrder.groupBy({ by: ["status"], where, _count: true }),
    prisma.salesOrder.groupBy({ by: ["status"], where: scope, orderBy: { status: "asc" } }),
    listSalesOrderCustomers(session.plantIds),
    catalogOptions(session.plantIds).then(rows => rows.filter(row => row.salesAllowed)),
    session.permissions.has("sales.manage")
      ? prisma.priceBook.findMany({
          where: { plantId: { in: session.plantIds }, active: true, AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: today } }] }, { OR: [{ validUntil: null }, { validUntil: { gte: today } }] }] },
          include: { entries: { include: { material: { select: { code: true } } } } },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
    session.permissions.has("sales.manage")
      ? prisma.lead.findMany({
          where: { plantId: { in: session.plantIds }, salesOrderId: null, deletedAt: null, status: { notIn: ["DRAFT", "DISCARDED", "CONVERTED", "LOST", "REJECTED"] } },
          select: { id: true, leadNumber: true, customerName: true, companyName: true, status: true },
          orderBy: { createdAt: "desc" }, take: 100,
        })
      : Promise.resolve([]),
  ]);
  const total = groups.reduce((sum, group) => sum + group._count, 0);
  const count = (status: string) => groups.find(group => group.status === status)?._count ?? 0;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales orders"
        detail="Manufactured products explode a BOM on approve. Purchased stock such as coil is reserved and sent to dispatch."
        action={
          session.permissions.has("sales.manage") ? (
            <SalesOrderFlowDialog
              customers={customers}
              products={products}
              leads={leads}
              priceBooks={priceBooks.map(book => ({
                  id: book.id,
                  name: book.name,
                  customerId: book.customerId,
                  entries: book.entries.map(entry => ({
                    // The sales picker can expose either the inventory material ID
                    // or the catalog product ID when a legacy base stock row is inactive.
                    // Normalize to the picker ID by plant + SKU so the saved tier remains usable.
                    materialId: products.find(product => product.plantId === book.plantId && product.code.trim().toUpperCase() === entry.material.code.trim().toUpperCase())?.id ?? entry.materialId,
                    uom: entry.uom,
                    minQty: entry.minQty.toString(),
                    maxQty: entry.maxQty?.toString() ?? null,
                    unitPrice: entry.unitPrice.toString(),
                    discountPct: entry.discountPct.toString(),
                  })),
                }))}
            />
          ) : null
        }
      />
      <ListingCards cards={[["Total orders", total], ["Draft", count("draft")], ["Submitted", count("submitted")], ["Ready for dispatch", count("ready_for_dispatch")]]} />
      <AutoFilters className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1 text-sm">Search
          <input className={controlClass} name="q" type="search" defaultValue={q} placeholder="Order, PO, customer or product" />
        </label>
        <label className="grid gap-1 text-sm">Status
          <select className={controlClass} name="status" defaultValue={params.status}>
            <option value="">All statuses</option>
            {statuses.map(({ status }) => <option key={status} value={status}>{labelFor(status)}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">Customer
          <select className={controlClass} name="customer" defaultValue={params.customer}>
            <option value="">All customers</option>
            {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </AutoFilters>
      {!customers.length && !total ? (
        <EmptyState
          title="No customers"
          detail="Create a customer to start sales orders."
          action={session.permissions.has("dispatch.manage") ? <CreateDialog label="Create customer" title="Create customer"><CustomerForm /></CreateDialog> : undefined}
        />
      ) : (
        <DataTable<(typeof orders)[number]>
          emptyTitle="No matching sales orders"
          emptyDetail="Try changing the filters or create a sales order."
          rows={orders}
          getRowKey={order => order.id}
          getRowHref={order => "/sales/" + order.id}
          columns={[
            { id: "number", header: "Number", cell: order => order.number },
            { id: "customer", header: "Customer", cell: order => order.customer.name },
            { id: "priceBook", header: "Price book", cell: order => order.priceBook?.name ?? "—" },
            {
              id: "status", header: "Status",
              cell: order => <StatusBadge label={labelFor(order.status)} tone={toneFor(order.status)} />,
            },
            { id: "required", header: "Required", cell: order => when(order.requiredDeliveryDate) },
            { id: "promised", header: "Promised", cell: order => when(order.promisedDate) },
            {
              id: "actions", header: "Actions", headerClassName: "w-28 text-right", stopRowClick: true,
              cell: order => (
                <SalesOrderRowActions id={order.id} number={order.number}
                  canDelete={session.permissions.has("sales.cancel")} />
              ),
            },
          ]}
        />
      )}
      <ListingPagination path="/sales" filters={params} page={page} pageSize={20} total={total} noun="orders" />
    </div>
  );
}
