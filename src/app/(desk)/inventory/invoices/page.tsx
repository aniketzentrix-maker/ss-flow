import Link from "next/link";
import { prisma } from "@/db";
import { CreateDialog } from "@/components/create-dialog";
import { CreateInvoiceForm } from "@/modules/inventory-commercial/forms";
import { PageHeader, EmptyState, controlClass } from "@/components/ui";
import { money } from "@/lib/format";
import { requirePage } from "@/lib/access";
import { AutoFilters } from "@/components/auto-filters";

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const session = await requirePage("sales.view");
  const params = await searchParams;
  const q = String(params.q ?? "").trim().slice(0, 120);
  const search = { contains: q, mode: "insensitive" as const };
  const where = {
    plantId: { in: session.plantIds },
    status: params.status || undefined,
    OR: q ? [{ number: search }, { customer: { name: search } }, { salesOrder: { number: search } }] : undefined,
  };
  const [invoices, orders] = await Promise.all([
    prisma.customerInvoice.findMany({ where, include: { customer: true, salesOrder: true }, orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }] }),
    prisma.salesOrder.findMany({ where: { plantId: { in: session.plantIds }, status: { not: "deleted" }, items: { some: { qtyDispatched: { gt: 0 } } } }, include: { customer: true, items: { select: { id: true, qtyDispatched: true } }, invoices: { where: { status: { not: "void" } }, include: { items: { select: { salesOrderItemId: true, quantity: true } } } }, }, orderBy: { createdAt: "desc" } }),
  ]);
  const totals = await prisma.customerInvoice.aggregate({ where, _count: { _all: true }, _sum: { total: true, amountPaid: true, amountCredited: true } });
  const invoiceable = orders.filter((order) => order.items.some((line) => Number(line.qtyDispatched) > order.invoices.flatMap((invoice) => invoice.items).filter((item) => item.salesOrderItemId === line.id).reduce((sum, item) => sum + Number(item.quantity), 0)));
  return <div className="space-y-5"><PageHeader title="Invoices" detail="Customer billing from dispatched sales order quantities, with payment tracking." action={session.permissions.has("sales.manage") ? <CreateDialog label="Create invoice" title="Invoice dispatched quantities"><CreateInvoiceForm orders={invoiceable.map((order) => ({ id: order.id, label: `${order.number} · ${order.customer.name}` }))} /></CreateDialog> : undefined} />
    <section aria-label="Invoice totals" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["Invoices", String(totals._count._all)], ["Billed", money(totals._sum.total ?? 0)], ["Paid", money(totals._sum.amountPaid ?? 0)], ["Credited", money(totals._sum.amountCredited ?? 0)]].map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-card p-4"><p className="text-xs font-medium uppercase text-muted">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums">{value}</p></div>)}</section>
    <AutoFilters className="grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Search<input className={controlClass} type="search" name="q" defaultValue={q} placeholder="Invoice, customer, or sales order" /></label>
      <label className="grid gap-1 text-sm">Status<select className={controlClass} name="status" defaultValue={params.status ?? ""}><option value="">All statuses</option>{["draft", "sent", "partial", "paid", "credited", "void"].map((status) => <option key={status} value={status}>{status[0]!.toUpperCase() + status.slice(1)}</option>)}</select></label>
    </AutoFilters>
    {invoices.length ? <div className="overflow-hidden rounded-xl border border-border bg-card"><table className="w-full text-left text-sm"><thead className="bg-muted/20"><tr><th className="p-3">Invoice</th><th className="p-3">Customer</th><th className="p-3">Sales order</th><th className="p-3">Date / due</th><th className="p-3">Amount</th><th className="p-3">Paid</th><th className="p-3">Status</th></tr></thead><tbody>{invoices.map((invoice) => <tr className="border-t border-border" key={invoice.id}><td className="p-3"><Link className="font-medium text-accent hover:underline" href={`/inventory/invoices/${invoice.id}`}>{invoice.number}</Link></td><td className="p-3">{invoice.customer.name}</td><td className="p-3">{invoice.salesOrder?.number ?? "—"}</td><td className="p-3">{invoice.invoiceDate.toLocaleDateString()} / {invoice.dueDate?.toLocaleDateString() ?? "—"}</td><td className="p-3">{money(invoice.total)}</td><td className="p-3">{money(invoice.amountPaid)}</td><td className="p-3 capitalize">{invoice.status}</td></tr>)}</tbody></table></div> : <EmptyState title="No customer invoices" detail="Create an invoice from dispatched sales order quantities. Creating an invoice does not change stock." />}
  </div>;
}
