import { ReasonAction } from "@/components/inventory/lot-controls";
import { FieldGrid, SectionCard } from "@/components/detail";
import { DeskPageLabel } from "@/components/desk-page-label";
import { catalogStock } from "@/modules/masters/catalog-stock";
import { stockDestination } from "@/lib/stock-destination";
import { prisma } from "@/db";
import { Decimal } from "@prisma/client/runtime/library";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertCallout } from "@/components/alert-callout";
import { IdAction } from "@/components/forms";
import { PageHeader } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { requireAnyPage } from "@/lib/access";
import { formatQty, money, labelFor, toneFor, when } from "@/lib/format";
import { receiptDetail } from "@/lib/queries";

function recorded(fields: { label: string; value: React.ReactNode }[]) {
  return fields.filter(({ value }) => value != null && (typeof value !== "string" || (value.trim() && value.trim() !== "-")));
}

export default async function ReceiptDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAnyPage("purchase.manage","purchase.approve");
  const { id } = await params;
  const receipt = await receiptDetail(id, session.plantIds);
  if (!receipt) notFound();

  const { order } = receipt;
  const { supplier } = order;
  const locationIds = receipt.items.flatMap(item => item.locationId ? [item.locationId] : []);
  const [receiver, catalog, locations] = await Promise.all([
    prisma.user.findUnique({ where: { id: receipt.receivedBy }, select: { name: true } }),
    catalogStock([receipt.plantId]),
    prisma.storageLocation.findMany({
      where: { id: { in: locationIds }, warehouse: { plantId: receipt.plantId } },
      select: { id: true, warehouse: { select: { name: true } } },
    }),
  ]);
  const destinations = new Map(locations.map(loc => [loc.id, stockDestination(loc.warehouse.name)]));
  const value = receipt.items.reduce((sum, row) => sum.plus(row.subtotal ?? row.acceptedQty.mul(row.orderItem.rate)), new Decimal(0));
  const landed = receipt.items.every(i=>i.landedValue!==null) ? receipt.items.reduce((s,i)=>s.plus(i.landedValue!),new Decimal(0)) : value.plus(receipt.freight ?? 0).plus(receipt.handling ?? 0).plus(receipt.otherCharges ?? 0);
  const hasFactoryMismatch = receipt.intendedPlantId && receipt.intendedPlantId !== receipt.plantId;

  return (
    <div className="space-y-5">
      <DeskPageLabel label={receipt.number} />
      <PageHeader
        title={receipt.number}
        detail={"Stock In / " + receipt.plant.name}
        action={<StatusBadge label={receipt.status === "posted" ? "Confirmed" : labelFor(receipt.status)} tone={toneFor(receipt.status)} />}
      />
      {hasFactoryMismatch && (
        <AlertCallout className="p-4" role="alert">
          <p className="font-semibold">Factory Mismatch</p>
          <p className="text-sm font-normal">
            PO intended for <strong>{receipt.intendedPlant?.name}</strong> but received at{" "}
            <strong>{receipt.plant.name}</strong>
          </p>
        </AlertCallout>
      )}
      <SectionCard title="Supplier & contact">
        <FieldGrid fields={recorded([
          { label: "Supplier / company", value: supplier.name },
          { label: "Supplier code", value: supplier.code },
          { label: "Phone", value: supplier.phone?.trim() && <a href={"tel:" + supplier.phone}>{supplier.phone}</a> },
          { label: "Email", value: supplier.email?.trim() && <a href={"mailto:" + supplier.email}>{supplier.email}</a> },
          { label: "Address", value: supplier.contact },
          { label: "Supplier since", value: when(supplier.createdAt) },
        ])} />
      </SectionCard>
      <SectionCard title="Stock In details">
        <FieldGrid columns={3} fields={recorded([
          { label: "Purchase Order ID", value: order.number },
          { label: "PO created on", value: when(order.createdAt) },
          { label: "Material received on", value: when(receipt.receivedAt) },
          { label: "Stock In by", value: receiver?.name },
          { label: "Invoice number", value: receipt.invoiceNo },
          { label: "Invoice date", value: receipt.invoiceDate?.toISOString().slice(0, 10) },
          { label: "Challan number", value: receipt.challanNo },
          { label: "Invoice subtotal", value: money(value) },
          { label: "Invoice including tax", value: money(receipt.items.reduce((s,i)=>s.plus(i.taxAmount??0),value)) },
          { label: "Goods date", value: receipt.receiptDate?.toISOString().slice(0,10) },
          { label: "Vehicle / LR / e-way", value: receipt.vehicleRef },
          { label: "QC responsible", value: receipt.qcOwner },
          { label: "Loading", value: receipt.loading && money(receipt.loading) },
          { label: "Insurance", value: receipt.insurance && money(receipt.insurance) },
          { label: "Freight included", value: receipt.freightIncluded?"Yes":"No" },
          { label: "Approval", value: receipt.approvalReason },
          { label: "Approved by", value: receipt.approvedBy },
          { label: "Invoice", value: receipt.invoiceAssetId && <a className="text-accent" href={"/api/v1/storage/download/"+receipt.invoiceAssetId}>Download invoice</a> },
          { label: "Attachment", value: receipt.attachmentId && <a className="text-accent" href={"/api/v1/storage/download/"+receipt.attachmentId}>Download document</a> },
          { label: "Freight", value: receipt.freight?.gt(0) ? money(receipt.freight) : null },
          { label: "Handling", value: receipt.handling?.gt(0) ? money(receipt.handling) : null },
          { label: "Other charges", value: receipt.otherCharges?.gt(0) ? money(receipt.otherCharges) : null },
          { label: receipt.taxRecoverable?"Landed value excluding GST":"Landed value including GST", value: money(landed) },
          { label: "Remarks", value: receipt.notes },
        ])} />
      </SectionCard>
      <SectionCard title="Product details" count={receipt.items.length}>
        <div className="space-y-3">
          {receipt.items.map(item => {
            const line = item.orderItem;
            const rejected = item.rejectedQty.gt(0);
            const thickness = item.thickness ?? line.thickness;
            const width = item.width ?? line.width;
            return (
              <article key={item.id} className="rounded-xl border border-border p-4">
                <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-lg font-semibold">{catalog.byMaterial.get(line.materialId)?.name ?? line.description}</h3>
                  <span className="font-semibold">{money(item.subtotal ?? item.acceptedQty.mul(line.rate))}</span>
                </header>
                <FieldGrid columns={3} fields={recorded([
                  { label: "Batch number", value: item.batch
                    ? <Link className="text-accent" href={"/inventory/batches/" + item.batch.id}>{item.batch.batchNo}</Link>
                    : item.internalBatchNo },
                  { label: "Destination", value: item.locationId && destinations.get(item.locationId) },
                  { label: "Purchase rate", value: money(line.rate) + " / " + item.uom },
                  { label:"Invoice rate / variance",value:item.invoiceRate && money(item.invoiceRate)+" / "+money(item.invoiceRate.minus(line.rate)) },
                  { label:"Tax",value:item.taxAmount && money(item.taxAmount) },
                  { label:"Charge allocation",value:item.allocatedCharges && money(item.allocatedCharges) },
                  { label:"Landed per "+item.uom,value:item.landedValue && money(item.landedValue.div(item.deliveredQty)) },
                  { label:"Net kg",value:item.actualWeight?.toString() },
                  { label:"Accepted / rejected / held kg at receipt",value:[item.acceptedKg,item.rejectedKg,item.pendingKg].join(" / ") },
                  { label:"Pending QC at receipt",value:formatQty(item.pendingQty,item.uom) },
                  { label:"Pieces",value:item.pieces },
                  { label:"Heat / supplier batch",value:[item.heatNo,item.batchNo].filter(Boolean).join(" / ") },
                  { label:"Manufacturer / MTC",value:[item.manufacturer,item.certificate].filter(Boolean).join(" / ") },
                  { label:"Certificate",value:item.certificateAssetId && <a className="text-accent" href={"/api/v1/storage/download/"+item.certificateAssetId}>Download MTC</a> },
                  { label: "Grade", value: item.grade || line.grade },
                  { label: "Finish", value: item.finish || line.finish },
                  { label: "Thickness", value: thickness && thickness.toString() + " mm" },
                  { label: "Width", value: width && width.toString() + " mm" },
                  { label: "PO line quantity", value: formatQty(line.qty, line.uom) },
                  { label: "Received quantity", value: formatQty(item.deliveredQty, item.uom) },
                  { label: "Accepted quantity", value: formatQty(item.acceptedQty, item.uom) },
                  { label: "Rejected quantity", value: rejected ? formatQty(item.rejectedQty, item.uom) : null },
                  { label: "Rejection reason", value: rejected ? item.rejectionReason : null },
                ])} />
              </article>
            );
          })}
        </div>
      </SectionCard>
      {receipt.order.status !== "deleted" && <div className="flex flex-wrap gap-3">
        <Link
          className="inline-flex h-11 items-center rounded-[10px] border border-border bg-card px-4 text-sm font-medium"
          href={`/purchase-orders/${receipt.orderId}`}
        >
          View purchase order
        </Link>
        {receipt.status==="draft"&&session.permissions.has("purchase.manage")&&<ReasonAction command={{action:"cancelDraft",receiptId:id}} label="Cancel draft"/>}
        {receipt.status === "draft" && (session.permissions.has("purchase.approve") || session.permissions.has("inventory.receive") || session.permissions.has("purchase.manage")) ? (
          <IdAction url={`/api/v1/purchasing/receipts/${receipt.id}/post`} label="Post to inventory" />
        ) : null}
      </div>}
    </div>
  );
}
