"use client";

import { usePost } from "@/components/use-post";
import { controlClass } from "@/components/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function PriceBookCreateForm({ customers, products }: { customers: { id: string; name: string }[]; products: { id: string; label: string; uoms: { symbol: string; isDefault: boolean }[] }[] }) {
  const { post, pending, error, success } = usePost();
  const [materialId, setMaterialId] = useState("");
  const [selectedUom, setSelectedUom] = useState("");
  const selectedProduct = products.find((product) => product.id === materialId);
  const activeUom = selectedUom || selectedProduct?.uoms.find((uom) => uom.isDefault)?.symbol || selectedProduct?.uoms[0]?.symbol || "KG";
  return <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (event) => { event.preventDefault(); const f = new FormData(event.currentTarget); await post("/api/v1/inventory-commercial/price-books", { name: f.get("name"), description: f.get("description"), customerId: f.get("customerId"), validFrom: f.get("validFrom"), validUntil: f.get("validUntil"), ...(materialId ? { entry: { productId: materialId, uom: activeUom, minQty: Number(f.get("minQty") || 0), maxQty: f.get("maxQty") ? Number(f.get("maxQty")) : null, unitPrice: Number(f.get("unitPrice")), discountPct: Number(f.get("discountPct") || 0) } } : {}) }); }}>
    <label className="grid gap-1 text-sm">Name<input required name="name" className={controlClass} /></label>
    <label className="grid gap-1 text-sm">Customer (optional)<select name="customerId" className={controlClass}><option value="">All customers</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label className="grid gap-1 text-sm">Valid from<input name="validFrom" type="date" className={controlClass} /></label>
    <label className="grid gap-1 text-sm">Valid until<input name="validUntil" type="date" className={controlClass} /></label>
    <label className="grid gap-1 text-sm sm:col-span-2">Product (optional)<select name="productId" value={materialId} onChange={(event) => { const id = event.target.value; const product = products.find((row) => row.id === id); setMaterialId(id); setSelectedUom(product?.uoms.find((uom) => uom.isDefault)?.symbol ?? product?.uoms[0]?.symbol ?? ""); }} className={controlClass}><option value="">Add product pricing later</option>{products.map((product) => <option key={product.id} value={product.id}>{product.label}</option>)}</select></label>
    {materialId ? <>
      <label className="grid gap-1 text-sm">Unit of measure<select name="uom" required value={activeUom} onChange={(event) => setSelectedUom(event.target.value)} className={controlClass}>{selectedProduct?.uoms.map((uom) => <option key={uom.symbol} value={uom.symbol}>{uom.symbol}{uom.isDefault ? " · Default" : ""}</option>)}</select></label>
      <label className="grid gap-1 text-sm">Unit price<input required name="unitPrice" type="number" min="0" step="0.01" className={controlClass} /></label>
      <label className="grid gap-1 text-sm">Minimum quantity<input name="minQty" type="number" min="0" step="0.001" defaultValue="0" className={controlClass} /></label>
      <label className="grid gap-1 text-sm">Maximum quantity (optional)<input name="maxQty" type="number" min="0.001" step="0.001" className={controlClass} /></label>
      <label className="grid gap-1 text-sm">Discount %<input name="discountPct" type="number" min="0" max="100" step="0.01" defaultValue="0" className={controlClass} /></label>
    </> : null}
    <label className="grid gap-1 text-sm sm:col-span-2">Description<textarea name="description" className={controlClass} /></label>
    {error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}{success && <p className="text-sm text-emerald-700 sm:col-span-2">{success}</p>}
    <button disabled={pending} className="btn-primary sm:col-span-2">{pending ? "Saving…" : "Create price book"}</button>
  </form>;
}

export function PriceBookEntryForm({ bookId, products }: { bookId: string; products: { id: string; label: string; uoms: { symbol: string; isDefault: boolean }[] }[] }) {
  const { post, pending, error, success } = usePost();
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const selectedProduct = products.find((product) => product.id === productId);
  const [selectedUom, setSelectedUom] = useState(selectedProduct?.uoms.find((uom) => uom.isDefault)?.symbol ?? selectedProduct?.uoms[0]?.symbol ?? "KG");
  return <form className="grid gap-2 sm:grid-cols-6" onSubmit={async (event) => { event.preventDefault(); const f = new FormData(event.currentTarget); await post(`/api/v1/inventory-commercial/price-books/${bookId}/entries`, { productId: f.get("productId"), uom: f.get("uom"), minQty: Number(f.get("minQty")), maxQty: f.get("maxQty") ? Number(f.get("maxQty")) : null, unitPrice: Number(f.get("unitPrice")), discountPct: Number(f.get("discountPct") || 0) }); }}>
    <label className="grid gap-1 text-xs sm:col-span-2">Product<select required name="productId" value={productId} onChange={(event) => { const id = event.target.value; const product = products.find((row) => row.id === id); setProductId(id); setSelectedUom(product?.uoms.find((uom) => uom.isDefault)?.symbol ?? product?.uoms[0]?.symbol ?? "KG"); }} className={controlClass}>{products.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
    <label className="grid gap-1 text-xs">UOM<select required name="uom" value={selectedUom} onChange={(event) => setSelectedUom(event.target.value)} className={controlClass}>{selectedProduct?.uoms.map((uom) => <option key={uom.symbol} value={uom.symbol}>{uom.symbol}{uom.isDefault ? " · Default" : ""}</option>)}</select></label>
    <label className="grid gap-1 text-xs">Min qty<input required name="minQty" type="number" min="0" step="0.001" defaultValue="0" className={controlClass} /></label>
    <label className="grid gap-1 text-xs">Max qty<input name="maxQty" type="number" min="0.001" step="0.001" className={controlClass} /></label>
    <label className="grid gap-1 text-xs">Unit price<input required name="unitPrice" type="number" min="0" step="0.01" className={controlClass} /></label>
    <label className="grid gap-1 text-xs">Discount %<input name="discountPct" type="number" min="0" max="100" step="0.01" defaultValue="0" className={controlClass} /></label>
    {error && <p className="text-xs text-red-600 sm:col-span-5">{error}</p>}{success && <p className="text-xs text-emerald-700 sm:col-span-5">{success}</p>}
    <button disabled={pending} className="btn-primary">Add tier</button>
  </form>;
}

export function CreateInvoiceForm({ orders }: { orders: { id: string; label: string }[] }) {
  const router = useRouter();
  const { post, pending, error, success } = usePost();
  return <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (event) => { event.preventDefault(); const f = new FormData(event.currentTarget); const result = await post<{ id: string }>("/api/v1/inventory-commercial/invoices", { salesOrderId: f.get("salesOrderId"), dueDate: f.get("dueDate"), paymentTerms: f.get("paymentTerms"), notes: f.get("notes") }); if (result) router.push(`/inventory/invoices/${result.id}`); }}>
    <label className="grid gap-1 text-sm sm:col-span-2">Dispatched sales order<select required name="salesOrderId" className={controlClass}>{orders.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
    <label className="grid gap-1 text-sm">Due date<input name="dueDate" type="date" className={controlClass} /></label>
    <label className="grid gap-1 text-sm">Payment terms<input name="paymentTerms" className={controlClass} /></label>
    <label className="grid gap-1 text-sm sm:col-span-2">Notes<textarea name="notes" className={controlClass} /></label>
    {error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}{success && <p className="text-sm text-emerald-700 sm:col-span-2">{success}</p>}
    <button disabled={pending || orders.length === 0} className="btn-primary sm:col-span-2">{pending ? "Creating…" : "Create invoice"}</button>
  </form>;
}

export function InvoiceActions({ invoiceId, status, balance, canManage }: { invoiceId: string; status: string; balance: number; canManage: boolean }) {
  const send = usePost(); const pay = usePost();
  return <div className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
    {status === "draft" && canManage ? <div><button className="btn-primary" disabled={send.pending} onClick={() => send.post(`/api/v1/inventory-commercial/invoices/${invoiceId}/send`, {})}>Mark sent</button>{send.error && <p className="mt-2 text-sm text-red-600">{send.error}</p>}</div> : <p className="text-sm text-muted">{status === "void" ? "Voided invoice" : `Outstanding: ₹${balance.toFixed(2)}`}</p>}
    {canManage && status !== "draft" && status !== "void" && balance > 0 && <form className="grid gap-2" onSubmit={async (event) => { event.preventDefault(); const f = new FormData(event.currentTarget); await pay.post(`/api/v1/inventory-commercial/invoices/${invoiceId}/payments`, { amount: Number(f.get("amount")), method: f.get("method"), reference: f.get("reference") }); }}>
      <div className="flex gap-2"><input className={controlClass} required type="number" min="0.01" max={balance} step="0.01" name="amount" placeholder="Amount" /><input className={controlClass} name="method" placeholder="Method" /></div><input className={controlClass} name="reference" placeholder="Payment reference" />{pay.error && <p className="text-sm text-red-600">{pay.error}</p>}{pay.success && <p className="text-sm text-emerald-700">{pay.success}</p>}<button disabled={pay.pending} className="btn-primary">Record payment</button>
    </form>}
    <button type="button" className="btn-ghost sm:justify-self-end" onClick={() => window.print()}>Print invoice</button>
  </div>;
}

type EditableInvoiceItem = { id: string; productCode: string; productName: string; quantity: string; unitPrice: string; discountPct: string; taxPct: string; uom: string };

export function InvoiceDraftEditor({ invoice, canManage }: {
  invoice: { id: string; dueDate: string; paymentTerms: string; notes: string; items: EditableInvoiceItem[] };
  canManage: boolean;
}) {
  const { post, pending, error, success } = usePost();
  const [items, setItems] = useState(invoice.items.map((item) => ({ ...item, quantity: item.quantity, unitPrice: item.unitPrice, discountPct: item.discountPct, taxPct: item.taxPct })));
  const [dueDate, setDueDate] = useState(invoice.dueDate);
  const [paymentTerms, setPaymentTerms] = useState(invoice.paymentTerms);
  const [notes, setNotes] = useState(invoice.notes);
  if (!canManage) return null;
  return <form className="space-y-3 rounded-xl border border-border bg-card p-4" onSubmit={async (event) => {
    event.preventDefault();
    await post(`/api/v1/inventory-commercial/invoices/${invoice.id}/draft`, {
      dueDate,
      paymentTerms,
      notes,
      items: items.map((item) => ({ id: item.id, quantity: Number(item.quantity), unitPrice: Number(item.unitPrice), discountPct: Number(item.discountPct), taxPct: Number(item.taxPct) })),
    });
  }}>
    <h2 className="font-semibold">Edit draft invoice</h2>
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="grid gap-1 text-sm">Due date<input className={controlClass} type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label>
      <label className="grid gap-1 text-sm">Payment terms<input className={controlClass} value={paymentTerms} onChange={(event) => setPaymentTerms(event.target.value)} /></label>
      <label className="grid gap-1 text-sm">Notes<input className={controlClass} value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
    </div>
    <div className="space-y-2">{items.map((item, index) => <div key={item.id} className="grid items-end gap-2 rounded-lg border border-border p-3 sm:grid-cols-6">
      <p className="text-sm font-medium sm:col-span-2">{item.productCode} · {item.productName}</p>
      <label className="grid gap-1 text-xs">Qty ({item.uom})<input className={controlClass} min="0.001" step="0.001" type="number" value={item.quantity} onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, quantity: event.target.value } : row))} /></label>
      <label className="grid gap-1 text-xs">Rate<input className={controlClass} min="0" step="0.01" type="number" value={item.unitPrice} onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, unitPrice: event.target.value } : row))} /></label>
      <label className="grid gap-1 text-xs">Discount %<input className={controlClass} min="0" max="100" step="0.01" type="number" value={item.discountPct} onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, discountPct: event.target.value } : row))} /></label>
      <label className="grid gap-1 text-xs">Tax %<input className={controlClass} min="0" max="100" step="0.01" type="number" value={item.taxPct} onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, taxPct: event.target.value } : row))} /></label>
    </div>)}</div>
    {error && <p className="text-sm text-red-600">{error}</p>}{success && <p className="text-sm text-emerald-700">{success} Reload to see saved totals.</p>}
    <button disabled={pending} className="btn-primary">{pending ? "Saving…" : "Save draft invoice"}</button>
  </form>;
}

export function CreditNoteForm({ invoiceId, balance }: { invoiceId: string; balance: number }) {
  const { post, pending, error, success } = usePost();
  return <form className="grid gap-3" onSubmit={async (event) => { event.preventDefault(); const form = new FormData(event.currentTarget); await post(`/api/v1/inventory-commercial/invoices/${invoiceId}/credit-notes`, { amount: Number(form.get("amount")), reason: form.get("reason") }); }}>
    <label className="grid gap-1 text-sm">Credit amount<input required className={controlClass} type="number" min="0.01" max={balance} step="0.01" name="amount" /></label>
    <label className="grid gap-1 text-sm">Reason<textarea required minLength={3} name="reason" className={controlClass} /></label>
    <p className="text-xs text-muted">Maximum credit: ₹{balance.toFixed(2)}</p>
    {error && <p className="text-sm text-red-600">{error}</p>}{success && <p className="text-sm text-emerald-700">{success}</p>}
    <button disabled={pending} className="btn-primary">Issue credit note</button>
  </form>;
}

export function RecurringInvoiceForm({ invoiceId }: { invoiceId: string }) {
  const { post, pending, error, success } = usePost();
  return <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (event) => { event.preventDefault(); const form = new FormData(event.currentTarget); await post(`/api/v1/inventory-commercial/invoices/${invoiceId}/recurring`, { name: form.get("name"), frequency: form.get("frequency"), intervalCount: Number(form.get("intervalCount")), nextRunAt: form.get("nextRunAt"), endAt: form.get("endAt") }); }}>
    <label className="grid gap-1 text-sm sm:col-span-2">Schedule name<input required minLength={2} name="name" className={controlClass} /></label>
    <label className="grid gap-1 text-sm">Repeat<select name="frequency" className={controlClass}><option value="monthly">Monthly</option><option value="weekly">Weekly</option><option value="yearly">Yearly</option></select></label>
    <label className="grid gap-1 text-sm">Every<input required type="number" min="1" max="24" step="1" defaultValue="1" name="intervalCount" className={controlClass} /></label>
    <label className="grid gap-1 text-sm">First run date<input required type="date" name="nextRunAt" defaultValue={new Date().toISOString().slice(0, 10)} className={controlClass} /></label>
    <label className="grid gap-1 text-sm">End date (optional)<input type="date" name="endAt" className={controlClass} /></label>
    {error && <p className="text-sm text-red-600 sm:col-span-2">{error}</p>}{success && <p className="text-sm text-emerald-700 sm:col-span-2">{success}</p>}
    <button disabled={pending} className="btn-primary sm:col-span-2">{pending ? "Saving…" : "Create recurring schedule"}</button>
  </form>;
}

export function RunRecurringInvoiceButton({ templateId }: { templateId: string }) {
  const { post, pending, error } = usePost();
  return <div><button disabled={pending} className="btn-primary" onClick={() => post(`/api/v1/inventory-commercial/recurring-invoices/${templateId}/run`, {})}>{pending ? "Generating…" : "Generate invoice"}</button>{error && <p className="mt-1 max-w-52 text-xs text-red-600">{error}</p>}</div>;
}

export function ToggleRecurringInvoiceButton({ templateId, active }: { templateId: string; active: boolean }) {
  const { post, pending, error } = usePost();
  return <div><button disabled={pending} className="btn-ghost" onClick={() => post(`/api/v1/inventory-commercial/recurring-invoices/${templateId}/toggle`, { active: !active })}>{pending ? "Saving…" : active ? "Pause" : "Resume"}</button>{error && <p className="mt-1 text-xs text-red-600">{error}</p>}</div>;
}

export function PrintInvoiceButton() {
  return <button type="button" className="btn-primary print:hidden" onClick={() => window.print()}>Print / Save PDF</button>;
}
