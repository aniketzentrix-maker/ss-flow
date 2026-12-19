import { SalesOrderForm } from "@/components/forms";
import { CreateDialog } from "@/components/create-dialog";
import { CustomerForm } from "@/components/master-forms";
import { DataTable } from "@/components/desk";
import { SalesOrderRowActions } from "@/components/sales-order-row-actions";
import { EmptyState, PageHeader } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { requirePage } from "@/lib/access";
import { labelFor, toneFor, when } from "@/lib/format";
import { ensurePortalCustomerRecords } from "@/lib/masters";
import { listSalesOrderCustomers, listSalesOrderProducts, listSalesOrders } from "@/lib/queries";

export default async function SalesPage() {
  const session = await requirePage("sales.view");
  if (session.permissions.has("sales.manage")) {
    await ensurePortalCustomerRecords(session.plantIds, session.userId);
  }
  const [orders, customers, products] = await Promise.all([
    listSalesOrders(session.plantIds),
    listSalesOrderCustomers(session.plantIds),
    listSalesOrderProducts(session.plantIds),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader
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
      {!customers.length ? (
        <EmptyState
          title="No customers"
          detail="Create a customer to start sales orders."
          action={session.permissions.has("dispatch.manage") ? <CreateDialog label="Create customer" title="Create customer"><CustomerForm /></CreateDialog> : undefined}
        />
      ) : (
        <DataTable<(typeof orders)[number]>
          emptyTitle="No sales orders yet"
          emptyDetail="Create a draft order, submit, then approve to run MRP."
          rows={orders}
          getRowKey={order => order.id}
          getRowHref={order => "/sales/" + order.id}
          columns={[
            { id: "number", header: "Number", cell: order => order.number },
            { id: "customer", header: "Customer", cell: order => order.customer.name },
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
    </div>
  );
}
