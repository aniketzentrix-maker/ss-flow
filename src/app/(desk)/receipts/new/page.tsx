import { materialOptions } from "@/modules/masters/material-options";
import { fromMilli, toMilli } from "@/lib/domain/qty";
import { notFound } from "next/navigation";
import { ReceiptForm } from "@/components/forms";
import { PageHeader } from "@/components/ui";
import { requirePage } from "@/lib/access";
import { listLocations, orderDetail } from "@/lib/queries";

export default async function ReceiptPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const session = await requirePage("purchase.manage");
  const { order: orderId } = await searchParams;
  if (!orderId) notFound();
  const [options, order, locations] = await Promise.all([materialOptions(session.plantIds), orderDetail(orderId, session.plantIds), listLocations(session.plantIds)]);
  if (!order) notFound();
  return (
    <div>
      <PageHeader title={`Receive ${order.number}`} detail="Accepted lines go to QC hold until inspection." />
      <ReceiptForm options={options} orderId={order.id} locations={locations.map((row) => ({ id: row.id, label: `${row.warehouse.code} / ${row.code}` }))} lines={order.items.map((item) => ({ id: item.id, uom: item.uom, category: [item.material.shape, item.material.productCategory?.name ?? item.material.category].join(" "), label: `${item.description} · open ${fromMilli(toMilli(item.qty.toString()) - toMilli(item.receivedQty.toString()))} ${item.uom}` }))} />
    </div>
  );
}
