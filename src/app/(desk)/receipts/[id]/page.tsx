import { prisma } from "@/db";
import { Decimal } from "@prisma/client/runtime/library";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertCallout } from "@/components/alert-callout";
import { IdAction } from "@/components/forms";
import { PageHeader, SimpleTable } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { requirePage } from "@/lib/access";
import { formatQty, labelFor, toneFor, when } from "@/lib/format";
import { receiptDetail } from "@/lib/queries";

export default async function ReceiptDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("purchase.manage");
  const { id } = await params;
  const receipt = await receiptDetail(id, session.plantIds);
  if (!receipt) notFound();

  const receiver = await prisma.user.findUnique({ where: { id: receipt.receivedBy }, select: { name: true } });
  const value = receipt.items.reduce((sum, row) => sum.plus(row.acceptedQty.mul(row.orderItem.rate)), new Decimal(0));
  const landed = value.plus(receipt.freight ?? 0).plus(receipt.handling ?? 0).plus(receipt.otherCharges ?? 0);
  const hasFactoryMismatch = receipt.intendedPlantId && receipt.intendedPlantId !== receipt.plantId;

  return (
    <div className="space-y-5">
      <PageHeader
        title={receipt.number}
        detail={`${receipt.order.number} · ${receipt.order.supplier.name} · ${receipt.plant.name}`}
        action={<StatusBadge label={labelFor(receipt.status)} tone={toneFor(receipt.status)} />}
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
      <p className="text-sm text-muted-foreground">
        Stock In By {receiver?.name || receipt.receivedBy} / Stock In Date {when(receipt.receivedAt)}
        {receipt.postedAt ? ` · Posted ${when(receipt.postedAt)}` : null}
      </p>
      <div className="grid gap-3 rounded-xl border border-border bg-card p-4 text-sm md:grid-cols-2">
        <p>Invoice {receipt.invoiceNo || "-"} {receipt.invoiceDate?.toISOString().slice(0,10)}</p>
        <p>Challan {receipt.challanNo || "-"}</p>
        <p>Accepted value {value.toFixed(2)}</p>
        <p>Landed cost before tax {landed.toFixed(2)}</p>
        <p>Freight {receipt.freight?.toString() || "0"} / Handling {receipt.handling?.toString() || "0"} / Other {receipt.otherCharges?.toString() || "0"}</p>
        <p>{receipt.notes}</p>
      </div>
      <SimpleTable
        columns={["Material", "Delivered", "Accepted", "Rejected", "Rejection reason", "Batch", "Supplier batch / heat", "Gross / tare / net (kg)", "Inspection"]}
        rows={receipt.items.map((item) => [
          item.orderItem.description,
          formatQty(item.deliveredQty, item.uom),
          formatQty(item.acceptedQty, item.uom),
          formatQty(item.rejectedQty, item.uom),
          item.rejectionReason || "-",
          item.batch ? <Link className="text-accent" href={"/inventory/batches/" + item.batch.id}>{item.batch.batchNo}</Link> : item.internalBatchNo || "Automatic",
          `${item.batchNo}${item.heatNo ? ` · ${item.heatNo}` : ""}`,
          [item.grossKg, item.tareKg, item.actualWeight ?? item.batch?.actualWeightKg].map(v => v?.toString() ?? "-").join(" / "),
          labelFor(item.inspectionStatus),
        ])}
      />
      {receipt.order.status !== "deleted" && <div className="flex flex-wrap gap-3">
        <Link
          className="inline-flex h-11 items-center rounded-[10px] border border-border bg-card px-4 text-sm font-medium"
          href={`/purchase-orders/${receipt.orderId}`}
        >
          View purchase order
        </Link>
        {receipt.status === "draft" && (session.permissions.has("inventory.receive") || session.permissions.has("purchase.manage")) ? (
          <IdAction url={`/api/v1/purchasing/receipts/${receipt.id}/post`} label="Post to inventory" />
        ) : null}
      </div>}
    </div>
  );
}
