import { notFound } from "next/navigation";
import { prisma } from "@/db";
import Link from "next/link";
import { CreateDialog } from "@/components/create-dialog";
import { PageHeader } from "@/components/ui";
import { CreditNoteForm, InvoiceActions, InvoiceDraftEditor, RecurringInvoiceForm } from "@/modules/inventory-commercial/forms";
import { money } from "@/lib/format";
import { requirePage } from "@/lib/access";

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("sales.view"); const { id } = await params;
  const invoice = await prisma.customerInvoice.findFirst({ where: { id, plantId: { in: session.plantIds } }, include: { customer: true, salesOrder: true, items: true, payments: { orderBy: { paidAt: "desc" } }, creditNotes: { orderBy: { issuedAt: "desc" } }, recurringTemplate: true } });
  if (!invoice) notFound();
  const balance = Number(invoice.total) - Number(invoice.amountPaid) - Number(invoice.amountCredited);
  const canManage = session.permissions.has("sales.manage");
  const recurrable = ["sent", "partial", "paid"].includes(invoice.status);
  return <div className="space-y-5"><PageHeader title={`Invoice ${invoice.number}`} detail={`${invoice.customer.name} · ${invoice.salesOrder?.number ?? "Manual invoice"} · ${invoice.invoiceDate.toLocaleDateString()}`} />
    <div className="flex flex-wrap items-center gap-2">
      <InvoiceActions invoiceId={invoice.id} status={invoice.status} balance={balance} canManage={canManage} />
      <Link className="btn-ghost" href={`/inventory/invoices/${invoice.id}/print`}>Invoice template / print</Link>
      {canManage && balance > 0 && recurrable ? <CreateDialog label="Issue credit note" title="Issue credit note"><CreditNoteForm invoiceId={invoice.id} balance={balance} /></CreateDialog> : null}
      {canManage && recurrable && !invoice.recurringTemplate ? <CreateDialog label="Make recurring" title="Recurring invoice schedule"><RecurringInvoiceForm invoiceId={invoice.id} /></CreateDialog> : null}
      {invoice.recurringTemplate ? <Link className="btn-ghost" href="/inventory/recurring-invoices">Recurring schedule: {invoice.recurringTemplate.name}</Link> : null}
    </div>
    {invoice.status === "draft" ? <InvoiceDraftEditor canManage={canManage} invoice={{ id: invoice.id, dueDate: invoice.dueDate?.toISOString().slice(0, 10) ?? "", paymentTerms: invoice.paymentTerms ?? "", notes: invoice.notes ?? "", items: invoice.items.map((item) => ({ id: item.id, productCode: item.productCode, productName: item.productName, quantity: item.quantity.toString(), unitPrice: item.unitPrice.toString(), discountPct: item.discountPct.toString(), taxPct: item.taxPct.toString(), uom: item.uom })) }} /> : null}
    <section className="overflow-hidden rounded-xl border border-border bg-card"><table className="w-full text-left text-sm"><thead className="bg-muted/20"><tr><th className="p-3">Product</th><th className="p-3">Qty</th><th className="p-3">Rate</th><th className="p-3">Discount</th><th className="p-3">Tax</th><th className="p-3">Total</th></tr></thead><tbody>{invoice.items.map((item) => <tr className="border-t border-border" key={item.id}><td className="p-3">{item.productCode} · {item.productName}</td><td className="p-3">{item.quantity.toString()} {item.uom}</td><td className="p-3">{money(item.unitPrice)}</td><td className="p-3">{money(item.lineDiscount)}</td><td className="p-3">{money(item.lineTax)}</td><td className="p-3">{money(item.lineTotal)}</td></tr>)}</tbody><tfoot><tr><td colSpan={5} className="p-3 text-right font-medium">Subtotal</td><td className="p-3">{money(invoice.subtotal)}</td></tr><tr><td colSpan={5} className="p-3 text-right">Discount · Tax</td><td className="p-3">−{money(invoice.discountTotal)} · {money(invoice.taxTotal)}</td></tr><tr className="border-t border-border font-semibold"><td colSpan={5} className="p-3 text-right">Total</td><td className="p-3">{money(invoice.total)}</td></tr></tfoot></table></section>
    <section className="grid gap-4 lg:grid-cols-2"><div className="rounded-xl border border-border bg-card p-4"><h2 className="mb-3 font-semibold">Payments</h2>{invoice.payments.length ? invoice.payments.map((payment) => <div className="flex justify-between border-t border-border py-2 text-sm" key={payment.id}><span>{payment.paidAt.toLocaleDateString()} · {payment.method ?? "Payment"} {payment.reference ? `· ${payment.reference}` : ""}</span><span>{money(payment.amount)}</span></div>) : <p className="text-sm text-muted">No payments recorded.</p>}<p className="mt-3 text-sm font-medium">Outstanding: {money(balance)}</p></div>
      <div className="rounded-xl border border-border bg-card p-4"><h2 className="mb-3 font-semibold">Credit notes</h2>{invoice.creditNotes.length ? invoice.creditNotes.map((credit) => <div className="flex justify-between gap-4 border-t border-border py-2 text-sm" key={credit.id}><span>{credit.number} · {credit.reason}</span><span>{money(credit.amount)}</span></div>) : <p className="text-sm text-muted">No credit notes issued.</p>}<p className="mt-3 text-sm font-medium">Credits applied: {money(invoice.amountCredited)}</p></div>
    </section>
  </div>;
}
