"use client";

import Link from "next/link";
import { useState } from "react";
import { CreateDialog } from "@/components/create-dialog";
import { SalesOrderForm } from "@/components/forms";

type CustomerOption = { id: string; name: string };
type ProductOption = { id: string; name: string; uom: string; plantId: string; code: string; salesAllowed: boolean; categoryId: string | null; category: string; shape: string; manufacturingAllowed: boolean; purchaseAllowed: boolean };
type PriceBookOption = {
  id: string;
  name: string;
  customerId: string | null;
  entries: { materialId: string; uom: string; minQty: string; maxQty: string | null; unitPrice: string; discountPct: string }[];
};
type LeadOption = { id: string; leadNumber: string; customerName: string; companyName: string | null; status: string };

export function SalesOrderFlowDialog({ customers, products, priceBooks, leads }: {
  customers: CustomerOption[];
  products: ProductOption[];
  priceBooks: PriceBookOption[];
  leads: LeadOption[];
}) {
  const [mode, setMode] = useState<"choose" | "lead" | "pricebook">("choose");
  return (
    <CreateDialog label="Create sales order" title="Create sales order" wide onOpen={() => setMode("choose")}>
      {mode === "choose" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" onClick={() => setMode("lead")} className="rounded-xl border border-border bg-background p-5 text-left transition hover:border-accent hover:bg-muted/20">
            <span className="block font-semibold">From an existing lead</span>
            <span className="mt-1 block text-sm text-muted">Continue the lead verification and approved quotation flow.</span>
          </button>
          <button type="button" onClick={() => setMode("pricebook")} className="rounded-xl border border-border bg-background p-5 text-left transition hover:border-accent hover:bg-muted/20">
            <span className="block font-semibold">Create with a Price Book</span>
            <span className="mt-1 block text-sm text-muted">Choose customer, product, quantity and matching price tier.</span>
          </button>
        </div>
      ) : null}
      {mode === "lead" ? (
        <section className="space-y-3">
          <button type="button" className="btn-ghost" onClick={() => setMode("choose")}>← Back to options</button>
          <p className="text-sm text-muted">Choose a lead to continue in its existing verification and quotation flow.</p>
          {leads.length ? <div className="max-h-[60vh] divide-y divide-border overflow-y-auto rounded-xl border border-border">
            {leads.map((lead) => <Link key={lead.id} href={`/leads/${lead.id}?open=sales-order`} className="flex items-center justify-between gap-4 p-3 hover:bg-muted/20">
              <span><span className="block font-medium">{lead.leadNumber} · {lead.companyName || lead.customerName}</span><span className="text-xs text-muted">{lead.status.replaceAll("_", " ")}</span></span>
              <span className="shrink-0 text-sm text-accent">Open lead flow →</span>
            </Link>)}
          </div> : <p className="rounded-xl border border-border p-4 text-sm text-muted">No active leads are available to convert. Create or qualify a lead first.</p>}
        </section>
      ) : null}
      {mode === "pricebook" ? (
        <section className="space-y-3">
          <button type="button" className="btn-ghost" onClick={() => setMode("choose")}>← Back to options</button>
          <SalesOrderForm customers={customers} products={products} priceBooks={priceBooks} />
        </section>
      ) : null}
    </CreateDialog>
  );
}
