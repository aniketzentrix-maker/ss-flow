import { AutoFilters } from "@/components/auto-filters";
import Link from "next/link";
import { prisma } from "@/db";
import { primaryPlant, requirePage } from "@/lib/access";
import { PageHeader, SimpleTable } from "@/components/ui";
import { when, labelFor } from "@/lib/format";
import { RECEIVABLE_PO_STATUSES } from "@/modules/procurement/domain";

export default async function Inward({ searchParams }: {
  searchParams: Promise<{ q?: string; page?: string; view?: string }>;
}) {
  const plantId = primaryPlant(await requirePage("purchase.manage"));
  const params = await searchParams;
  const orders = params.view === "orders";
  const q = params.q?.trim().slice(0, 100) || "";
  const page = Math.max(1, Math.min(100000, parseInt(params.page || "1", 10) || 1));
  const search = { contains: q, mode: "insensitive" as const };
  const paging = { take: 26, skip: (page - 1) * 25 };
  const view = orders ? "orders" : "receipts";
  const url = (p: number) => "?" + new URLSearchParams({ view, q, page: String(p) });
  const rows = orders
    ? (await prisma.purchaseOrder.findMany({
        where: { plantId, status: { in: RECEIVABLE_PO_STATUSES }, OR: [{ number: search }, { supplier: { name: search } }] },
        include: { supplier: true }, orderBy: { number: "desc" }, ...paging,
      })).map(row => ({ href: "/receipts/new?order=" + row.id, cells: [row.number, row.supplier.name, labelFor(row.status), "Receive material"] }))
    : (await prisma.goodsReceipt.findMany({
        where: { plantId, OR: [{ number: search }, { invoiceNo: search }, { challanNo: search },
          { order: { number: search } }, { order: { supplier: { name: search } } },
          { items: { some: { batch: { batchNo: search } } } }] },
        include: { order: { include: { supplier: true } } },
        orderBy: [{ receivedAt: "desc" }, { id: "desc" }], ...paging,
      })).map(row => ({ href: "/receipts/" + row.id, cells: [row.number, when(row.receivedAt), row.order.supplier.name, row.order.number, row.invoiceNo || "-", labelFor(row.status)] }));
  return <div className="space-y-5">
    <PageHeader title="Stock inward / GRN" detail="Receive purchase orders and trace batches back to supplier invoices."
      action={<Link className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white" href={orders ? "/inventory/inward" : "?view=orders"}>{orders ? "View receipts" : "New receipt"}</Link>} />
    <AutoFilters className="flex gap-2">
      <input type="hidden" name="view" value={view} />
      <input name="q" aria-label="Search" defaultValue={q} placeholder={orders ? "PO or supplier" : "GRN, PO, supplier, invoice, challan or batch"} className="min-w-0 flex-1 rounded-lg border border-border bg-card p-2 text-sm" />
    </AutoFilters>
    <SimpleTable columns={orders ? ["PO", "Supplier", "Status", "Action"] : ["GRN", "Received", "Supplier", "PO", "Invoice", "Status"]}
      rows={rows.slice(0,25).map(row => row.cells)} rowHrefs={rows.slice(0,25).map(row => row.href)}
      emptyTitle={orders ? "No matching open purchase orders" : "No matching receipts"} />
    <div className="flex justify-end gap-4 text-sm text-accent">
      {page > 1 && <Link href={url(page - 1)}>Previous</Link>}
      {rows.length > 25 && <Link href={url(page + 1)}>Next</Link>}
    </div>
  </div>;
}
