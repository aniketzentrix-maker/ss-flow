import { InventoryCards } from "@/components/listing-cards";
import { ListingPagination } from "@/components/listing-pagination";
import { listPage } from "@/lib/listing";
import { AutoFilters } from "@/components/auto-filters";
import Link from "next/link";
import { prisma } from "@/db";
import { primaryPlant, requirePage } from "@/lib/access";
import { PageHeader, SimpleTable } from "@/components/ui";
import { when, labelFor } from "@/lib/format";
import { RECEIVABLE_PO_STATUSES, RECEIPT_STATUSES } from "@/modules/procurement/domain";

export default async function Inward({ searchParams }: {
  searchParams: Promise<{ q?: string; page?: string; view?: string; status?: string }>;
}) {
  const plantId = primaryPlant(await requirePage("purchase.manage"));
  const params = await searchParams;
  const orders = params.view === "orders";
  const q = params.q?.trim().slice(0, 100) || "";
  const page = listPage(params.page);
  const search = { contains: q, mode: "insensitive" as const };
  const paging = { take: 25, skip: (page - 1) * 25 };
  const view = orders ? "orders" : "receipts";
  const statuses: string[] = orders ? RECEIVABLE_PO_STATUSES : Object.values(RECEIPT_STATUSES);
  const status = params.status && statuses.includes(params.status) ? params.status : undefined;
  const orderWhere = { plantId, status: { in: status ? [status] : RECEIVABLE_PO_STATUSES },
    OR: [{ number: search }, { supplier: { name: search } }] };
  const receiptWhere = { plantId, status, OR: [{ number: search }, { invoiceNo: search }, { challanNo: search },
          { order: { number: search } }, { order: { supplier: { name: search } } },
          { items: { some: { batch: { batchNo: search } } } }] };
  const groups = orders
    ? await prisma.purchaseOrder.groupBy({ by: ["status"], where: orderWhere, _count: true })
    : await prisma.goodsReceipt.groupBy({ by: ["status"], where: receiptWhere, _count: true });
  const total = groups.reduce((n, group) => n + group._count, 0);
  const counts = Object.fromEntries(groups.map(group => [group.status, group._count]));
  const rows = orders
    ? (await prisma.purchaseOrder.findMany({
        where: orderWhere,
        include: { supplier: true }, orderBy: { number: "desc" }, ...paging,
      })).map(row => ({ href: "/receipts/new?order=" + row.id, cells: [row.number, row.supplier.name, labelFor(row.status), "Receive material"] }))
    : (await prisma.goodsReceipt.findMany({
        where: receiptWhere,
        include: { order: { include: { supplier: true } } },
        orderBy: [{ receivedAt: "desc" }, { id: "desc" }], ...paging,
      })).map(row => ({ href: "/receipts/" + row.id, cells: [row.number, when(row.receivedAt), row.order.supplier.name, row.order.number, row.invoiceNo || "-", labelFor(row.status)] }));
  return <div className="space-y-5">
    <PageHeader title="Stock inward / GRN" detail="Receive purchase orders and trace batches back to supplier invoices."
      action={<Link className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white" href={orders ? "/inventory/inward" : "?view=orders"}>{orders ? "View receipts" : "New receipt"}</Link>} />
    <InventoryCards label={orders ? "Open orders" : "Receipts"} list={{ total, counts }} />
    <AutoFilters key={view} className="flex flex-wrap gap-3 rounded-xl border border-border bg-card p-4">
      <select name="status" aria-label="Status" defaultValue={status} className="rounded-lg border border-border bg-card p-2 text-sm">
        <option value="">All statuses</option>
        {statuses.map(value => <option key={value} value={value}>{labelFor(value)}</option>)}
      </select>
      <input type="hidden" name="view" value={view} />
      <input name="q" aria-label="Search" defaultValue={q} placeholder={orders ? "PO or supplier" : "GRN, PO, supplier, invoice, challan or batch"} className="min-w-0 flex-1 rounded-lg border border-border bg-card p-2 text-sm" />
    </AutoFilters>
    <SimpleTable columns={orders ? ["PO", "Supplier", "Status", "Action"] : ["GRN", "Received", "Supplier", "PO", "Invoice", "Status"]}
      rows={rows.map(row => row.cells)} rowHrefs={rows.map(row => row.href)}
      emptyTitle={orders ? "No matching open purchase orders" : "No matching receipts"} />
    <ListingPagination path="/inventory/inward" filters={params} page={page} pageSize={25} total={total} noun={orders ? "orders" : "receipts"} />
  </div>;
}
