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
import { PageHeader, SimpleTable } from "@/components/ui";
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
    <div className="space-y-5">
      <DeskPageLabel label={order.number} />
      <PageHeader
        title={order.number}
        detail={order.supplier.name}
        action={<StatusBadge label={labelFor(order.status)} tone={toneFor(order.status)} />}
      />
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
      <SectionCard title="Current order" count={order.items.length} className="min-w-0" action={
        editing && <CreateDialog wide label="Edit item" title={"Edit items - " + order.number}>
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
      <div className="space-y-4">
      <div className="grid gap-2 text-sm text-muted-foreground md:grid-cols-2">
        <p>Order number: {order.number}</p>
        <p>Created: {when(order.createdAt)}</p>
        <p>Expected delivery: {when(order.expectedDate)}</p>
        <p>Submitted: {when(order.submittedAt)}</p>
        {order.paymentTerms ? <p>Payment terms: {order.paymentTerms}</p> : null}
        {order.deliveryTerms ? <p>Delivery terms: {order.deliveryTerms}</p> : null}
      </div>
      {order.notes ? <p className="whitespace-pre-wrap break-words text-sm"><strong>Remarks</strong> {order.notes}</p> : null}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold">PO Line Reconciliation</h2>
        <SimpleTable
          columns={[
            "Material",
            "Specifications",
            "Ordered",
            "Delivered",
            "QC Accepted",
            "QC Rejected",
            "Pending QC",
            "Outstanding",
            "Over-receipt",
            "Rate",
          ]}
          rows={order.items.map((item) => {
            const orderedQty = Number(item.qty);
            const cumulativeAccepted = Number(item.receivedQty);
            const qcRejected = Number(item.rejectedQty);
            const open = outstanding(item);
            const postedItems = item.receiptItems?.filter((r) => r.receipt?.status === "posted") ?? [];
            const totalDelivered = postedItems.reduce((sum, r) => sum + Number(r.deliveredQty), 0);
            const pendingQc = postedItems
              .filter((r) => r.inspectionStatus === "pending")
              .reduce((sum, r) => sum + Number(r.acceptedQty), 0);
            const qcAccepted = Math.max(0, cumulativeAccepted - pendingQc);
            const overReceived = totalDelivered > orderedQty ? totalDelivered - orderedQty : 0;

            return [
              item.description,
              specs(item) || "—",
              formatQty(item.qty, item.uom),
              formatQty(totalDelivered.toString(), item.uom),
              <span key="acc" className="text-success font-medium">{formatQty(qcAccepted.toString(), item.uom)}</span>,
              qcRejected > 0 ? (
                <span key="rej" className="text-danger font-medium">{formatQty(item.rejectedQty, item.uom)}</span>
              ) : (
                "0"
              ),
              pendingQc > 0 ? (
                <span key="pnd" className="text-warning font-medium">{formatQty(pendingQc.toString(), item.uom)}</span>
              ) : (
                "0"
              ),
              formatQty(fromMilli(open), item.uom),
              overReceived > 0 ? (
                <span key="ovr" className="rounded bg-warning/20 px-1.5 py-0.5 text-xs font-semibold text-warning">
                  +{formatQty(overReceived.toString(), item.uom)}
                </span>
              ) : (
                "—"
              ),
              money(item.rate),
            ];
          })}
        />
      </div>
      {order.receipts.length ? (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">Goods receipts</h2>
          <SimpleTable
            columns={["GRN", "Status", "Received", "Posted"]}
            rowKeys={order.receipts.map((receipt) => receipt.id)}
            rowHrefs={order.receipts.map((receipt) => `/receipts/${receipt.id}`)}
            rows={order.receipts.map((receipt) => [
              receipt.number,
              labelFor(receipt.status),
              when(receipt.receivedAt),
              when(receipt.postedAt),
            ])}
          />
        </div>
      ) : null}
      <div className="flex flex-wrap gap-3">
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
      {showCancel ? <CancelPurchaseOrderForm orderId={order.id} /> : null}
      </div>
      </SectionCard>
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
  );
}
