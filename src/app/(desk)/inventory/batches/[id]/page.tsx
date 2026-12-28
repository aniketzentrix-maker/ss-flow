import { RecordPage } from "@/components/erp/module-pages";
import { Input,Select,LotForm } from "@/components/inventory/lot-controls";
import { prisma as db } from "@/db";
import { SplitForm } from "@/components/inventory/split-form";
import { notFound } from "next/navigation";
import { DeskPageLabel } from "@/components/desk";
import { SimpleTable } from "@/components/ui";
import { InventoryTabs } from "@/components/inventory/inventory-tabs";
import { StatusBadge } from "@/components/status-badge";
import { plantIdsForSession, requirePage } from "@/lib/access";
import { labelFor, toneFor, when } from "@/lib/format";
import { batchDetail } from "@/lib/queries";

export default async function BatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await requirePage("inventory.view");
  const plantIds = await plantIdsForSession(session);
  const { id } = await params;
  const { tab = "overview" } = await searchParams;
  const batch = await batchDetail(id, plantIds);
  if (!batch) notFound();
  const quarantined=session.permissions.has("qc.decide")?await db.stockBalance.findMany({
    where:{batchId:id,plantId:{in:session.plantIds},rejectedQty:{gt:0}},include:{location:true}
  }):[];
  const unvalued=session.permissions.has("plant.manage")?await db.stockBalance.findMany({
    where:{batchId:id,plantId:{in:plantIds},batch:{lotValue:null,qualityStatus:"pass"},availableQty:{gt:0}},include:{location:true}
  }):[];
  const tabs = [
    { id: "overview", label: "Overview", href: `/inventory/batches/${id}?tab=overview` },
    ...(session.permissions.has("inventory.move") && batch.quality === "pass" ? [
      { id: "split", label: "Cut / split", href: "/inventory/batches/" + id + "?tab=split" },
    ] : []),
    { id: "movements", label: "Movement history", href: `/inventory/batches/${id}?tab=movements` },
    { id: "purchase", label: "Purchase & GRN", href: `/inventory/batches/${id}?tab=purchase` },
    { id: "qc", label: "QC", href: `/inventory/batches/${id}?tab=qc` },
    { id: "audit", label: "Audit history", href: `/inventory/batches/${id}?tab=audit` },
  ];
  return (
    <RecordPage title={batch.batchNo} detail={`${batch.material} · ${batch.shape} · grade ${batch.grade ?? "—"} · ${batch.thickness} mm`} action={<StatusBadge label={labelFor(batch.quality)} tone={toneFor(batch.quality)} />}>
      <DeskPageLabel label={batch.batchNo} />
      {unvalued.filter(b=>!(b.measures as Record<string,unknown>).available).map(b=>
        <details key={b.id}><summary className="cursor-pointer text-accent">Approve opening valuation · {b.location.name} · {String(b.availableQty)} {b.uom}</summary>
          <LotForm command={{action:"openingValue",balanceId:b.id,qty:String(b.availableQty)}} button="Approve opening value">
            <Input required name="kg" label="Available kg" type="qty"/>
            <Input required name="value" label="Total carrying value of available stock" type="money"/>
            <Input required name="reason" label="Accounting reference and reason"/>
          </LotForm></details>)}
      {quarantined.map(b=><details key={b.id}><summary className="cursor-pointer text-accent">Rejected · {b.location.name} · {String(b.rejectedQty)} {b.uom}</summary>
        <LotForm command={{action:"dispose",balanceId:b.id}} button="Approve disposition">
          <Select name="method" label="Movement" items={[{id:"supplier_return",label:"Return to supplier"},{id:"disposal",label:"Dispose"}]}/>
          <Input required name="qty" label={b.uom} type="qty" max={String(b.rejectedQty)}/>
          <Input required name="reason" label="Reason"/>
        </LotForm></details>)}
      <InventoryTabs tabs={tabs} current={tab} />
      {tab === "split" && session.permissions.has("inventory.move") && batch.quality === "pass" && (
        <SplitForm batchId={id} balances={batch.balances.filter(row => row.uom === "KG" && /[1-9]/.test(row.available))} />
      )}
      {tab === "overview" ? (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <article className="rounded-xl border border-border bg-card p-4"><p className="text-sm text-muted">Heat</p><p className="font-medium">{batch.heat ?? "—"}</p></article>
            <article className="rounded-xl border border-border bg-card p-4"><p className="text-sm text-muted">Width</p><p className="font-medium">{batch.width}</p></article>
            <article className="rounded-xl border border-border bg-card p-4"><p className="text-sm text-muted">Supplier batch</p><p className="font-medium">{batch.supplierBatchNo ?? "—"}</p></article>
            <article className="rounded-xl border border-border bg-card p-4"><p className="text-sm text-muted">Received</p><p className="font-medium">{batch.receivedQty ?? "—"} {batch.receivedUom ?? ""}</p></article>
            <article className="rounded-xl border border-border bg-card p-4"><p className="text-sm text-muted">Actual weight</p><p className="font-medium">{batch.actualWeightKg != null ? `${batch.actualWeightKg} kg` : "Not recorded"}</p></article>
          </div>
          <section>
            <h2 className="mb-2 font-semibold">Balances</h2>
            <SimpleTable columns={["Location", "UOM", "Available", "Reserved", "QC hold", "WIP", "Finished", "Scrap", "Rejected"]} rows={batch.balances.map((row) => [row.location, row.uom, row.available, row.reserved, row.hold, row.wip, row.finished, row.scrap, row.rejected])} />
          </section>
          <section>
            <h2 className="mb-2 font-semibold">Trace</h2>
            <SimpleTable rowHrefs={batch.parents.map(r=>"/inventory/batches/"+r.id)} columns={["Parent batch", "Qty", "Link", "Depth"]} rows={batch.parents.map((row) => [row.batch_no, row.qty, row.link_type, String(row.depth)])} />
            <div className="mt-3"><SimpleTable rowHrefs={batch.children.map(row => "/inventory/batches/" + row.id)} columns={["Child batch", "Qty", "Link"]} rows={batch.children.map((row) => [row.batchNo, row.qty, row.type])} /></div>
          </section>
          <section>
            <h2 className="mb-2 font-semibold">Production issues</h2>
            <SimpleTable rowHrefs={batch.issues.map(r=>"/production/"+r.orderId)} columns={["Issue / Job", "Operation", "Required material", "Issued", "Consumed", "Returned", "Substitution"]} rows={batch.issues.map((row) => [row.jobNo, row.jobName, row.requestedMaterial, row.issued, row.consumed, row.returned, row.substitution ?? "—"]) } />
          </section>
        </>
      ) : null}
      {tab === "purchase" ? (
        <section>
          <h2 className="mb-2 font-semibold">Receipt source and specifications</h2>
          <SimpleTable rowHrefs={batch.sources.map(r=>"/receipts/"+r.receiptId)} columns={["GRN", "Invoice", "Purchase order", "Supplier", "Accepted", "Rejected", "Grade", "Thickness", "Width", "Length", "Diameter", "Finish", "Rate"]} rows={batch.sources.map((row) => [row.receiptNo, row.invoiceNo || "-", row.purchaseOrderNo, row.supplier, `${row.acceptedQty} ${row.uom}`, `${row.rejectedQty} ${row.uom}`, row.grade ?? "—", row.thickness ?? "—", row.width ?? "—", row.length ?? "—", row.diameter ?? "—", row.finish ?? "—", row.rate])} />
        </section>
      ) : null}
      {tab === "movements" ? (
        <section>
          <h2 className="mb-2 font-semibold">Ledger</h2>
          <SimpleTable rowHrefs={batch.ledger.map(r=>"/inventory/movements/"+r.id)} columns={["When","Type","Qty","kg","Value","Reference","Document"]} rows={batch.ledger.map(row=>[when(row.when),row.type,row.qty+" "+row.uom,row.kg,row.cost,row.reference,row.document])} />
        </section>
      ) : null}
      {tab === "qc" ? (
        <section>
          <h2 className="mb-2 font-semibold">Quality</h2>
          <p className="text-sm text-muted">Current batch quality status: {labelFor(batch.quality)}. Incoming inspections are listed on QC & Inspection.</p>
        </section>
      ) : null}
      {tab === "audit" ? (
        <section>
          <h2 className="mb-2 font-semibold">Audit</h2>
          <SimpleTable columns={["When", "Action", "Reason"]} rows={batch.audits.map((row) => [when(row.when), row.action, row.reason ?? "—"])} />
        </section>
      ) : null}
    </RecordPage>
  );
}
