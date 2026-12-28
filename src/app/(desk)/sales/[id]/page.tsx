import { RecordPage } from "@/components/erp/module-pages";
import { leadScope } from "@/modules/leads/access";
import { catalogStock } from "@/modules/masters/catalog-stock";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertCallout } from "@/components/alert-callout";
import { IdAction } from "@/components/forms";
import { prisma } from "@/db";
import { SalesOrderBomCard } from "@/components/sales-order-bom-card";
import { SalesOrderProductionSection } from "@/components/sales-order-production.server";
import { SalesOrderDatesEditor } from "@/components/sales-order-dates";
import { SalesOrderTradingDispatch } from "@/components/sales-order-trading-dispatch";
import { DeskPageLabel } from "@/components/desk";
import { SimpleTable } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { requirePage } from "@/lib/access";
import { salesLineRequiresBom } from "@/lib/domain/master-entities";
import { fromMilli, toMilli } from "@/lib/domain/qty";
import { formatQty, labelFor, toneFor, when } from "@/lib/format";
import { listMaterials, salesOrderDetail } from "@/lib/queries";

export default async function SalesDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("sales.view");
  const { id } = await params;
  const order = await salesOrderDetail(id, session.plantIds);
  if (!order) notFound();
  const catalog = await catalogStock([order.plantId]);
  const displayProduct = (line: typeof order.items[number]) => catalog.byMaterial.get(line.productId) ?? line.product;
  const sourceLead = await prisma.lead.findFirst({
    where: { salesOrderId: order.id, ...leadScope(session) },
    select: { id: true, leadNumber: true, status: true, address: true },
  });
  const showProduction =
    order.status !== "draft" &&
    order.status !== "submitted" &&
    order.status !== "cancelled";
  const needsBom = order.items.some((line) => salesLineRequiresBom(line.product));
  const isTradingStockOrder = !needsBom;
  const awaitingApproval = ["submitted", "draft"].includes(order.status);
  const manufacturedLines = order.items.filter((line) => salesLineRequiresBom(line.product));
  const manufacturedProductIds = [...new Set(manufacturedLines.map((line) => line.productId))];
  const existingBoms =
    awaitingApproval && manufacturedProductIds.length
      ? await prisma.bomHeader.findMany({
          where: {
            plantId: order.plantId,
            productId: { in: manufacturedProductIds },
            active: true,
          },
          select: { productId: true },
        })
      : [];
  const productsWithBom = new Set(existingBoms.map((row) => row.productId));
  const missingBomLines = manufacturedLines
    .filter((line) => !productsWithBom.has(line.productId))
    .map((line) => ({
      productId: line.productId,
      productName: displayProduct(line).name,
      productCode: displayProduct(line).code,
      qtyOrdered: line.qtyOrdered.toString(),
      uom: line.uom,
      productType: line.product.productType,
      category: line.product.category,
    }));
  // Dedupe by product — one BOM card per unique SKU.
  const missingBomByProduct = [
    ...new Map(missingBomLines.map((line) => [line.productId, line])).values(),
  ];
  const bomMaterials =
    missingBomByProduct.length && session.permissions.has("production.manage")
      ? (
          await listMaterials(session.plantIds)
        )
          .filter((row) => row.category === "raw" || row.category === "consumable")
          .map((row) => ({
            id: row.id,
            name: row.name,
            code: row.code,
            uom: row.uom,
          }))
      : [];
  const tradingLines = order.items.filter((line) => !salesLineRequiresBom(line.product));
  const tradingProductIds = [...new Set(tradingLines.map((line) => line.productId))];
  const tradingStockBalances =
    awaitingApproval && tradingProductIds.length
      ? await prisma.stockBalance.findMany({
          where: {
            plantId: order.plantId,
            availableQty: { gt: 0 },
            batch: { materialId: { in: tradingProductIds }, qualityStatus: "pass" },
          },
          select: { availableQty: true, batch: { select: { materialId: true } } },
        })
      : [];
  const availableByProduct = new Map<string, bigint>();
  for (const row of tradingStockBalances) {
    const materialId = row.batch.materialId;
    availableByProduct.set(
      materialId,
      (availableByProduct.get(materialId) ?? 0n) + toMilli(row.availableQty.toString()),
    );
  }
  const remainingForCheck = new Map(availableByProduct);
  const tradingShortages = tradingLines.flatMap((line) => {
    const need = toMilli(line.qtyOrdered.toString());
    const avail = remainingForCheck.get(line.productId) ?? 0n;
    remainingForCheck.set(line.productId, avail > need ? avail - need : 0n);
    if (need <= avail) return [];
    return [
      {
        productName: displayProduct(line).name,
        need: fromMilli(need),
        available: fromMilli(avail),
        short: fromMilli(need - avail),
        uom: line.uom,
      },
    ];
  });
  const approveBlockedByStock = isTradingStockOrder && tradingShortages.length > 0;
  const canInlineDispatch =
    isTradingStockOrder &&
    ["ready_for_dispatch", "partially_dispatched", "material_planning"].includes(order.status);
  const reservations =
    canInlineDispatch
      ? await prisma.stockReservation.findMany({
          where: {
            plantId: order.plantId,
            status: "active",
            qty: { gt: 0 },
            salesOrderItemId: { in: order.items.map((line) => line.id) },
            batch: { qualityStatus: "pass" },
          },
          include: {
            batch: { include: { material: { select: { id: true, name: true, uom: true } } } },
          },
          orderBy: { createdAt: "asc" },
        })
      : [];
  const dispatchLines = order.items.map((line) => {
    const lineReservations = reservations.filter(
      (row) =>
        row.salesOrderItemId === line.id &&
        row.batch.materialId === line.productId,
    );
    return {
      id: line.id,
      productId: line.productId,
      productName: displayProduct(line).name,
      qtyOrdered: line.qtyOrdered.toString(),
      qtyDispatched: line.qtyDispatched.toString(),
      uom: line.uom,
      reservedBatches: lineReservations.map((row) => ({
        id: row.batchId,
        qty: row.qty.toString(),
        label: `${row.batch.batchNo} · ${row.qty.toString()} reserved ${catalog.byMaterial.get(row.batch.material.id)?.name ?? row.batch.material.name}`,
      })),
    };
  });
  return (
    <RecordPage title={order.number} detail={"Sales order · " + order.customer.name}
      action={<StatusBadge label={labelFor(order.status)} tone={toneFor(order.status)} />}
      tabs={[
        { id: "lines", label: "Order lines", shortcut: { label: "Order lines", count: order.items.length }, content: (
          <div className="min-w-0 space-y-3">
            <SimpleTable
              columns={["Product", "Ordered", "Produced", "Dispatched"]}
              rows={order.items.map((line) => [
                displayProduct(line).name,
                formatQty(line.qtyOrdered, line.uom),
                formatQty(line.qtyProduced, line.uom),
                formatQty(line.qtyDispatched, line.uom),
              ])}
            />
          </div>
        ) },
        ...(canInlineDispatch ? [{ id: "dispatch", label: "Dispatch", content: (
          <div className="min-w-0 space-y-3">
              <SalesOrderTradingDispatch
                orderId={order.id}
                orderNumber={order.number}
                customerId={order.customerId}
                customerName={order.customer.name}
                canDispatch={session.permissions.has("dispatch.manage")}
                leadAddress={sourceLead?.address?.trim() || ""}
                orderDeliveryAddress={order.deliveryAddress?.trim() || ""}
                lines={dispatchLines}
              />
          </div>
        ) }] : []),
        ...(order.requirements.length > 0 ? [{ id: "materials", label: "Requirements", shortcut: { label: "Requirements", count: order.requirements.length }, content: (
          <div className="min-w-0 space-y-3">
              <section className="space-y-2">
                <h2 className="font-semibold">Material requirements (from BOM)</h2>
                <p className="text-sm text-muted">
                  Net quantities after scrap and loss — used to reserve stock when the order is approved.
                </p>
                <SimpleTable
                  columns={["Material", "Gross", "Scrap", "Net"]}
                  rows={order.requirements.map((req) => [
                    catalog.byMaterial.get(req.material.id)?.name ?? req.material.name,
                    formatQty(req.grossQty, req.uom),
                    formatQty(req.scrapQty, req.uom),
                    formatQty(req.netQty, req.uom),
                  ])}
                />
              </section>
          </div>
        ) }] : []),
        ...(showProduction ? [{ id: "production", label: "Production", content: (
          <div className="min-w-0 space-y-3">
            <SalesOrderProductionSection order={order} session={session} />
          </div>
        ) }] : []),
        { id: "history", label: "Status history", shortcut: { label: "Status history", count: order.statusEvents.length }, content: (
          <div className="min-w-0 space-y-3">
            <section className="space-y-2">
              <h2 className="font-semibold">Status history</h2>
              <SimpleTable
                columns={["When", "From", "To", "Remarks"]}
                rows={order.statusEvents.map((ev) => [
                  ev.createdAt.toISOString().slice(0, 16),
                  ev.fromStatus ?? "—",
                  ev.toStatus,
                  ev.remarks ?? "—",
                ])}
              />
            </section>
          </div>
        ) },
      ]}>
      <DeskPageLabel label={order.number} />
      <div className="flex flex-wrap gap-2">
        {order.status === "draft" && session.permissions.has("sales.manage") ? (
          <IdAction url={`/api/v1/sales/orders/${order.id}/submit`} label="Submit for approval" />
        ) : null}
        {awaitingApproval && session.permissions.has("sales.approve") ? (
          <IdAction
            url={`/api/v1/sales/orders/${order.id}/approve`}
            label={needsBom ? "Approve & plan (BOM)" : "Approve & reserve stock"}
            confirmText={
              needsBom
                ? "Explode BOM, reserve materials, and create job cards for this order?"
                : "Reserve purchased stock for this order? No BOM or production is required."
            }
            disabled={approveBlockedByStock || missingBomByProduct.length > 0}
            disabledReason={
              missingBomByProduct.length > 0
                ? "Create an active BOM for manufactured lines below, then approve."
                : approveBlockedByStock
                  ? "QC-pass stock is short for one or more lines. Receive inventory before approving."
                  : null
            }
          />
        ) : null}
      </div>
      <section className="rounded-xl border border-border bg-card p-4 md:p-5">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Customer order</h2>
        <p className="mt-2 text-lg font-semibold">{order.customer.name}</p>
        <p className="text-sm text-muted">
          Customer code {order.customer.code}
          {order.customer.phone ? ` · ${order.customer.phone}` : ""}
        </p>
        {sourceLead ? (
          <p className="mt-2 text-sm">
            Source lead ·{" "}
            <Link className="text-info hover:underline" href={`/leads/${sourceLead.id}`}>
              {sourceLead.leadNumber}
            </Link>
            <span className="text-muted"> · {labelFor(sourceLead.status)}</span>
          </p>
        ) : null}
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-muted">Products on this order</dt>
            <dd className="mt-1 space-y-1 text-sm">
              {order.items.map((line) => (
                <p key={line.id}>
                  <span className="font-medium">{displayProduct(line).name}</span>
                  <span className="text-muted"> · {formatQty(line.qtyOrdered, line.uom)}</span>
                </p>
              ))}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-muted">Schedule</dt>
            <dd className="mt-1 text-sm space-y-1">
              <p>Order date · {when(order.orderDate)}</p>
              <p>Required · {order.requiredDeliveryDate ? when(order.requiredDeliveryDate) : "—"}</p>
              <p>
                Promised · {when(order.promisedDate)}
                {order.requiredDeliveryDate && order.promisedDate && order.promisedDate > order.requiredDeliveryDate ? (
                  <span className="ml-2 rounded-md border border-warning-border bg-warning-soft px-1.5 py-0.5 text-xs font-medium text-warning">
                    Later than required
                  </span>
                ) : null}
              </p>
              <p>
                Expected dispatch ·{" "}
                {order.expectedDispatchDate ? when(order.expectedDispatchDate) : "—"}
              </p>
              <p>Priority · {labelFor(order.priority)}</p>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-muted">Customer PO & advance</dt>
            <dd className="mt-1 text-sm space-y-1">
              <p>PO number · {order.poNumber?.trim() || "—"}</p>
              <p>
                Advance ·{" "}
                {order.advanceAmount != null ? order.advanceAmount.toString() : "—"}
              </p>
              {order.poAttachmentUrl ? (
                <p>
                  PO file ·{" "}
                  <a
                    className="text-info hover:underline"
                    href={order.poAttachmentUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View attachment
                  </a>
                </p>
              ) : (
                <p className="text-muted">PO attachment · —</p>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium uppercase tracking-wide text-muted">Delivery address</dt>
            <dd className="mt-1 text-sm whitespace-pre-wrap">
              {order.deliveryAddress?.trim() ||
                sourceLead?.address?.trim() ||
                "Not set — confirm on dispatch"}
            </dd>
          </div>
        </dl>
        {order.notes || order.productionNotes ? (
          <div className="mt-4 border-t border-border pt-4 text-sm">
            {order.notes ? (
              <p>
                <span className="font-medium">Customer notes:</span> {order.notes}
              </p>
            ) : null}
            {order.productionNotes ? (
              <p className={order.notes ? "mt-2" : ""}>
                <span className="font-medium">Production notes:</span> {order.productionNotes}
              </p>
            ) : null}
          </div>
        ) : null}
        {session.permissions.has("sales.manage") ? (
          <div className="mt-4 border-t border-border pt-3">
            <SalesOrderDatesEditor
              orderId={order.id}
              requiredDeliveryDate={order.requiredDeliveryDate?.toISOString().slice(0, 10)}
              promisedDate={order.promisedDate?.toISOString().slice(0, 10)}
            />
          </div>
        ) : null}
      </section>
      {awaitingApproval && tradingShortages.length ? (
        <AlertCallout role="alert">
          <p className="font-semibold">Cannot approve — QC-pass stock is short in inventory</p>
          <ul className="mt-2 space-y-1 font-normal">
            {tradingShortages.map((row) => (
              <li key={`${row.productName}-${row.need}`}>
                <span className="font-medium">{row.productName}</span>
                {" · "}
                need {formatQty(row.need, row.uom)}, available {formatQty(row.available, row.uom)}, short{" "}
                {formatQty(row.short, row.uom)}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs font-normal opacity-90">
            Receive stock (or free reserved stock) so available quantity covers the order, then approve
            again.
          </p>
        </AlertCallout>
      ) : null}
      {awaitingApproval && missingBomByProduct.length ? (
        <SalesOrderBomCard
          orderId={order.id}
          orderNumber={order.number}
          lines={missingBomByProduct}
          materials={bomMaterials}
          canManageBom={session.permissions.has("production.manage")}
        />
      ) : null}
    </RecordPage>
  );
}
