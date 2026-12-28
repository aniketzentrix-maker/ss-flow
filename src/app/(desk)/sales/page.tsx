import { ListContext, RecordList, ModuleHeader } from "@/components/erp/module-pages";
import { catalogOptions } from "@/modules/masters/catalog-stock";
import { AutoFilters } from "@/components/auto-filters";
import { ListingCards } from "@/components/listing-cards";
import { ListingPagination } from "@/components/listing-pagination";
import { controlClass } from "@/components/ui";
import { listPage, listSize } from "@/lib/listing";
import { prisma } from "@/db";
import { SalesOrderForm } from "@/components/forms";
import { CreateDialog } from "@/components/create-dialog";
import { CustomerForm } from "@/components/master-forms";
import { SalesOrderRowActions } from "@/components/sales-order-row-actions";
import { EmptyState } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { requirePage } from "@/lib/access";
import { labelFor, toneFor, when } from "@/lib/format";
import { ensurePortalCustomerRecords } from "@/lib/masters";
import { listSalesOrderCustomers } from "@/lib/queries";

export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const page = listPage(params.page);
  const pageSize = listSize(params.pageSize);
  const dir = params.dir === "asc" ? "asc" as const : "desc" as const;
  const orderBy = params.sort === "number" ? { number: dir }
    : params.sort === "requiredDeliveryDate" ? { requiredDeliveryDate: dir }
    : params.sort === "promisedDate" ? { promisedDate: dir }
    : params.sort === "status" ? { status: dir } : { createdAt: dir };
  const q = String(params.q ?? "").trim().slice(0, 120);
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
  const [orders, groups, statuses, customers, products] = await Promise.all([
    prisma.salesOrder.findMany({
      where, include: { customer: true }, skip: (page - 1) * pageSize, take: pageSize,
      orderBy: [orderBy, { id: "desc" }],
    }),
    prisma.salesOrder.groupBy({ by: ["status"], where, _count: true }),
    prisma.salesOrder.groupBy({ by: ["status"], where: scope, orderBy: { status: "asc" } }),
    listSalesOrderCustomers(session.plantIds),
    catalogOptions(session.plantIds).then(rows => rows.filter(row => row.salesAllowed)),
  ]);
  const total = groups.reduce((sum, group) => sum + group._count, 0);
  const count = (status: string) => groups.find(group => group.status === status)?._count ?? 0;
  return (
    <div className="space-y-3">
      <ModuleHeader
        title="Sales orders"
        detail="Manufactured products explode a BOM on approve. Purchased stock such as coil is reserved and sent to dispatch."
        action={
          session.permissions.has("sales.manage") ? (
            <CreateDialog label="Create sales order" title="Create sales order">
              <SalesOrderForm customers={customers} products={products} />
            </CreateDialog>
          ) : null
        }
      />
      <ListingCards cards={[["Total orders", total], ["Draft", count("draft")], ["Submitted", count("submitted")], ["Ready for dispatch", count("ready_for_dispatch")]]} />
      <AutoFilters className="grid gap-2 rounded-md border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4">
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
        <ListContext query={params} />
      </AutoFilters>
      {!customers.length && !total ? (
        <EmptyState
          title="No customers"
          detail="Create a customer to start sales orders."
          action={session.permissions.has("dispatch.manage") ? <CreateDialog label="Create customer" title="Create customer"><CustomerForm /></CreateDialog> : undefined}
        />
      ) : (
        <RecordList<(typeof orders)[number]> boardBy="status"
          emptyTitle="No matching sales orders"
          emptyDetail="Try changing the filters or create a sales order."
          rows={orders}
          getRowKey={order => order.id}
          getRowHref={order => "/sales/" + order.id}
          columns={[
            { id: "number", sortKey: "number", header: "Number", cell: order => order.number },
            { id: "customer", group: row => row.customer.name, header: "Customer", cell: order => order.customer.name },
            {
              id: "status", group: row => labelFor(row.status), sortKey: "status", header: "Status",
              cell: order => <StatusBadge label={labelFor(order.status)} tone={toneFor(order.status)} />,
            },
            { id: "required", sortKey: "requiredDeliveryDate", header: "Required", cell: order => when(order.requiredDeliveryDate) },
            { id: "promised", sortKey: "promisedDate", header: "Promised", cell: order => when(order.promisedDate) },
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
      <ListingPagination path="/sales" filters={params} page={page} pageSize={pageSize} sizes={[10, 20, 50]} total={total} noun="orders" />
    </div>
  );
}
