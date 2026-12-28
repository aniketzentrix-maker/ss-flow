import { RecordPage } from "@/components/erp/module-pages";
import { ReasonAction } from "@/components/inventory/lot-controls";
import { isAdminSession } from "@/lib/rbac/authz";
import { canRequestPoApproval } from "@/modules/procurement/order-approval";
import { prisma } from "@/db";
import { CreateDialog } from "@/components/create-dialog";
import { FieldGrid, SectionCard } from "@/components/detail";
import { materialOptions } from "@/modules/masters/material-options";
import { listAllUnits } from "@/modules/masters/product-catalog";
import Link from "next/link";
import { PurchaseOrderShare } from "@/components/purchase-order-share";
import { notFound } from "next/navigation";
import { CancelPurchaseOrderForm, IdAction, PurchaseForm } from "@/components/forms";
import { canCancelPo, canEditPo, purchaseProductOptions } from "@/modules/procurement/domain";
import { DeskPageLabel } from "@/components/desk";
import { SimpleTable } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { plantIdsForSession, requirePage } from "@/lib/access";
import { formatDate, formatQty, labelFor, money, toneFor, when } from "@/lib/format";
import { fromMilli, toMilli } from "@/lib/domain/qty";
import { orderDetail } from "@/lib/queries";

function outstanding(item: { qty: { toString(): string }; receivedQty: { toString(): string } }) {
  const open = toMilli(item.qty.toString()) - toMilli(item.receivedQty.toString());
  return open > 0n ? open : 0n;
}

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("purchase.manage");
  const { id } = await params;
  const plantIds = await plantIdsForSession(session);
  const order = await orderDetail(id, plantIds);
  if (!order) notFound();
  const editing = canEditPo(order.status);
  const { supplier, plantId } = order;
  const [history, products, stock, options, units] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where: { plantId, supplierId: supplier.id, id: { not: id }, status: { not: "deleted" } },
      orderBy: { createdAt: "desc" }, include: { items: true },
    }),
    prisma.product.findMany({
      where: { plantId, isActive: true },
      select: { id: true, name: true, sku: true, plantId: true, baseUnit: { select: { symbol: true } } },
      orderBy: { name: "asc" },
    }),
    prisma.materialMaster.findMany({
      where: { plantId, active: true },
      select: { id: true, plantId: true, code: true, uom: true, purchaseUom: true, productVariant: { select: { productId: true } } },
    }),
    materialOptions(plantIds), listAllUnits(),
  ]);
  const lines = order.items.map(item => {
    const parentId = stock.find(m => m.id === item.materialId)?.productVariant?.productId;
    const product = products.find(p => p.id === parentId || p.sku.trim().toUpperCase() === item.material.code.trim().toUpperCase());
    return {
      lineId: item.id,
      receiptLabel: item.receiptItems.some(r => r.receipt.status !== "cancelled") || Number(item.receivedQty) > 0 || Number(item.rejectedQty) > 0
        ? [product?.name ?? item.description, item.finish, item.width && item.width + " mm wide", "Received " + formatQty(item.receivedQty, item.uom)].filter(Boolean).join(" / ")
        : undefined,
      productId: product?.id ?? "",
      originalProductId: parentId,
      originalMaterialId: item.materialId,
      qty: item.qty.toString(), uom: item.uom, rate: item.rate.toString(),
      grade: item.grade ?? "", finish: item.finish ?? "",
      thickness: { thickness: item.thickness?.toString() ?? "" },
      width: { width: item.width?.toString() ?? "" },
      length: item.length?.toString(), diameter: item.diameter?.toString(), taxPct: item.taxPct.toString(),
    };
  });
  const specs = (item: (typeof history)[number]["items"][number]) =>
    [item.grade, item.finish, item.thickness && item.thickness + " mm thick", item.width && item.width + " mm wide",
      item.length && item.length + " mm long", item.diameter && item.diameter + " mm diameter"].filter(Boolean).join(" / ");
  const review = ["draft", "pending_approval"].includes(order.status);
  const message = [
    "Dear " + supplier.name + ",",
    "",
    "Please find attached purchase order " + order.number + " dated " + formatDate(order.createdAt)
      + (review ? " for review only. Please wait for approval before dispatch." : "."),
    order.expectedDate ? "Expected delivery: " + formatDate(order.expectedDate) + "." : null,
    review || order.status === "received" ? "Please acknowledge receipt." : "Please confirm availability and the delivery schedule.",
    "",
    "Regards,",
    order.plant.name,
  ].filter(line => line !== null).join("\n");
  const receivable = ["approved", "sent", "partial"].includes(order.status);
  const showCancel = canCancelPo(order.status) && session.permissions.has("purchase.cancel");
  return (
    <RecordPage title={order.number} detail={order.supplier.name}
      action={<StatusBadge label={labelFor(order.status)} tone={toneFor(order.status)} />}
      tabs={[
        { id: "lines", label: "Order lines", shortcut: { label: "Order lines", count: order.items.length }, content: (
          <div className="min-w-0 space-y-3">
            <SectionCard title="Current order" count={order.items.length} className="min-w-0" action={
              editing && <CreateDialog wide triggerClassName="cursor-pointer rounded-lg bg-[var(--detail-blue)] px-3 py-2 text-xs font-semibold text-white shadow-sm" label="Edit item" title={"Edit items - " + order.number}>
                {order.status !== "draft" && <p className="mb-3 text-sm text-muted">Changes stay on this order and require approval before receiving goods.</p>}
                <PurchaseForm suppliers={[]} plants={[{ id: plantId, name: order.plant.name }]}
                  materials={purchaseProductOptions(products, stock)}
                  units={[...new Set([...units.map(u => u.symbol), ...lines.map(l => l.uom)])]}
                  options={{
                    grades: [...new Set([...options.grades, ...lines.map(l => l.grade).filter(Boolean)])],
                    finishes: [...new Set([...options.finishes, ...lines.map(l => l.finish).filter(Boolean)])],
                  }}
                  source={{ editId: order.id, updatedAt: order.updatedAt.toISOString(),
                    supplierId: supplier.id, supplierName: supplier.name, lines }}
                />
              </CreateDialog>
            }>
              <div className="space-y-3">
                {order.items.map((item) => {
                  const orderedQty = Number(item.qty);
                  const open = outstanding(item);
                  const postedItems = item.receiptItems?.filter((r) => r.receipt?.status === "posted") ?? [];
                  const totalDelivered = postedItems.reduce((sum, r) => sum + Number(r.deliveredQty), 0);
                  const overReceived = Math.max(0,Number(item.receivedQty)-orderedQty);

                  return (
                    <article key={item.id} className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-6">
                      <header>
                        <h3 className="text-xl font-semibold">{item.description}</h3>
                        <p className="mt-1 text-sm font-semibold">Ordered {formatQty(item.qty, item.uom)}</p>
                      </header>
                      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 xl:grid-cols-5">
                        {[
                          { label: "Specifications", value: specs(item) || "-" },
                          { label: "Delivered", value: formatQty(totalDelivered.toString(), item.uom) },
                          { label:"Accepted",value:formatQty(item.receivedQty,item.uom) },
                          { label:"Pending QC",value:formatQty(item.pendingQcQty,item.uom) },
                          { label:"Rejected",value:formatQty(item.rejectedQty,item.uom) },
                          { label:"Replacement due",value:formatQty(item.closedAt?0:Math.max(0,Math.min(Number(item.rejectedQty),orderedQty-Number(item.receivedQty)-Number(item.pendingQcQty))),item.uom) },
                          { label: "Outstanding", value: item.closedAt?"Closed":formatQty(fromMilli(open), item.uom) },
                          { label: "Over-receipt", value: overReceived > 0
                            ? <span className="rounded bg-warning/20 px-1.5 py-0.5 text-warning">+{formatQty(overReceived.toString(), item.uom)}</span>
                            : "-" },
                          { label: "Rate", value: money(item.rate) },
                        ].map(({ label, value }) => (
                          <div key={label} className="min-w-0">
                            <dt className="text-xs text-muted">{label}</dt>
                            <dd className="mt-1 text-sm font-medium leading-relaxed">{value}</dd>
                          </div>
                        ))}
                      </dl>
                      {session.permissions.has("purchase.approve")&&!item.closedAt&&open>0n&&["approved","sent","partial"].includes(order.status)&&<ReasonAction command={{action:"closeLine",orderId:id,itemId:item.id}} label="Close outstanding quantity"/>}
                    </article>
                  );
                })}
              </div>
            </SectionCard>
          </div>
        ) },
        ...(order.receipts.length > 0 ? [{ id: "receipts", label: "Goods receipts", shortcut: { label: "Goods receipts", count: order.receipts.length }, content: (
          <div className="min-w-0 space-y-3">
              <SectionCard title="Goods receipts" count={order.receipts.length}>
                <SimpleTable
                  columns={["GRN", "Status", "Received", "Posted", "Invoice", "Rate variance"]}
                  rowKeys={order.receipts.map((receipt) => receipt.id)}
                  rowHrefs={order.receipts.map((receipt) => `/receipts/${receipt.id}`)}
                  rows={order.receipts.map((receipt) => [
                    receipt.number,
                    labelFor(receipt.status),
                    when(receipt.receivedAt),
                    when(receipt.postedAt),
                    receipt.invoiceAssetId?<a href={"/api/v1/storage/download/"+receipt.invoiceAssetId}>{receipt.invoiceNo||"Invoice"}</a>:receipt.invoiceNo||"-",
                    receipt.items.map(i=>money((i.invoiceRate?.minus(order.items.find(l=>l.id===i.orderItemId)!.rate))??0)).join(", "),
                  ])}
                />
              </SectionCard>
          </div>
        ) }] : []),
        { id: "history", label: "Purchase history", shortcut: { label: "Purchase history", count: history.length }, content: (
          <div className="min-w-0 space-y-3">
            <SectionCard title="Purchase history" count={history.length}>
              {!history.length && <p className="text-sm text-muted">No other orders for this supplier.</p>}
              <div className="space-y-3">
                {history.map(po => (
                  <details key={po.id} className="rounded-xl border border-border bg-card">
                    <summary className="cursor-pointer rounded-xl px-4 py-3 text-sm hover:bg-muted/5">
                      <span className="inline-flex w-[94%] flex-wrap items-center gap-x-5 gap-y-2 align-middle">
                        <strong>{po.number}</strong>
                        <span className="text-muted">{when(po.createdAt)}</span>
                        <span>{po.items.length} {po.items.length === 1 ? "item" : "items"}</span>
                        <span className="ml-auto"><StatusBadge label={labelFor(po.status)} tone={toneFor(po.status)} /></span>
                      </span>
                    </summary>
                    <div className="space-y-3 border-t border-border p-4 text-sm">
                      <FieldGrid fields={[
                        { label: "Expected delivery", value: when(po.expectedDate) },
                        { label: "Payment terms", value: po.paymentTerms },
                      ]} />
                      <SimpleTable columns={["Material", "Specifications", "Ordered", "Received", "Rate", "Tax"]}
                        rows={po.items.map(item => [item.description, specs(item) || "-", formatQty(item.qty, item.uom),
                          formatQty(item.receivedQty, item.uom), money(item.rate), item.taxPct.toString() + "%"])} />
                      {po.notes && <p className="whitespace-pre-wrap">{po.notes}</p>}
                      <Link className="inline-block font-medium text-info underline" href={"/purchase-orders/" + po.id}>Open {po.number}</Link>
                    </div>
                  </details>
                ))}
              </div>
            </SectionCard>
          </div>
        ) },
      ]}>
      <DeskPageLabel label={order.number} />
      <div className="lead-action-buttons flex flex-wrap items-center gap-2">
        {order.status !== "cancelled" && (
          <PurchaseOrderShare id={order.id} number={order.number} version={order.updatedAt.toISOString()}
            supplier={supplier.name} email={supplier.email} phone={supplier.phone} message={message} />
        )}
        <Link
          className="inline-flex h-11 items-center rounded-[10px] border border-border bg-card px-4 text-sm font-medium"
          href={`/purchase-orders/${order.id}/print`}
          target="_blank"
        >
          Printable PO
        </Link>
        {order.status === "draft" && canRequestPoApproval(session) && session.permissions.has("purchase.submit") ? (
          <IdAction url={`/api/v1/purchasing/orders/${order.id}/submit`} label="Submit for approval" />
        ) : null}
        {(order.status === "pending_approval" || (order.status === "draft" && isAdminSession(session))) && session.permissions.has("purchase.approve") ? (
          <IdAction url={`/api/v1/purchasing/orders/${order.id}/approve`} label="Approve order" />
        ) : null}
        {order.status === "approved" && session.permissions.has("purchase.manage") ? (
          <IdAction url={`/api/v1/purchasing/orders/${order.id}/send`} label="Mark sent to supplier" />
        ) : null}
        {receivable ? (
          <Link
            className="inline-flex h-11 items-center rounded-[10px] border border-border bg-card px-4 text-sm font-medium"
            href={`/receipts/new?order=${order.id}`}
          >
            Record goods receipt
          </Link>
        ) : null}
      </div>
      <SectionCard title="Supplier & contact">
        <FieldGrid fields={[
          { label: "Supplier / company", value: supplier.name },
          { label: "Address", value: supplier.contact },
          { label: "Phone", value: supplier.phone && <a href={"tel:" + supplier.phone}>{supplier.phone}</a> },
          { label: "Email", value: supplier.email && <a href={"mailto:" + supplier.email}>{supplier.email}</a> },
          { label: "Supplier code", value: supplier.code },
          { label: "Supplier since", value: when(supplier.createdAt) },
        ]} />
      </SectionCard>

      <SectionCard title="Order details">
        <FieldGrid fields={[
          { label: "Order number", value: order.number },
          { label: "Created", value: when(order.createdAt) },
          { label: "Expected delivery", value: when(order.expectedDate) },
          { label: "Submitted", value: when(order.submittedAt) },
          ...(order.paymentTerms ? [{ label: "Payment terms", value: order.paymentTerms }] : []),
          ...(order.deliveryTerms ? [{ label: "Delivery terms", value: order.deliveryTerms }] : []),
        ]} />
        {order.notes && (
          <div className="mt-3 border-t border-border pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Remarks</h3>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">{order.notes}</p>
          </div>
        )}
      </SectionCard>
      {showCancel ? <CancelPurchaseOrderForm orderId={order.id} /> : null}
    </RecordPage>
  );
}
