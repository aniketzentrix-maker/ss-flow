import { ListContext, ModuleHeader, RecordList } from "@/components/erp/module-pages";
import { CreateDialog } from "@/components/create-dialog";
import { SupplierForm } from "@/components/forms";
import { AutoFilters } from "@/components/auto-filters";
import { ListingPagination } from "@/components/listing-pagination";
import { requirePage } from "@/lib/access";
import { listPage, listSize } from "@/lib/listing";
import { prisma } from "@/db";

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePage("purchase.manage");
  const params = await searchParams;
  const page = listPage(params.page);
  const pageSize = listSize(params.pageSize);
  const q = String(params.q ?? "").trim().slice(0, 120);
  const match = { contains: q, mode: "insensitive" as const };
  const where = {
    archivedAt: null, isDemo: false,
    OR: q ? [{ name: match }, { code: match }, { phone: match }] : undefined,
  };
  const dir = params.dir === "desc" ? "desc" as const : "asc" as const;
  const [suppliers, total] = await Promise.all([
    prisma.supplier.findMany({
      where, select: { id: true, code: true, name: true, phone: true },
      orderBy: [params.sort === "code" ? { code: dir } : { name: dir }, { createdAt: "desc" }, { id: "asc" }],
      take: pageSize, skip: (page - 1) * pageSize,
    }),
    prisma.supplier.count({ where }),
  ]);
  return <div className="space-y-3">
    <ModuleHeader title="Suppliers" action={<CreateDialog label="Create supplier" title="Create supplier"><SupplierForm /></CreateDialog>} />
    <AutoFilters className="flex flex-wrap items-center gap-2">
      <input type="search" name="q" defaultValue={q} placeholder="Name, code or phone" aria-label="Search suppliers"
        className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm sm:max-w-sm" />
      <ListContext query={params} />
    </AutoFilters>
    <RecordList rows={suppliers} getRowKey={row => row.id} emptyTitle="No matching suppliers" columns={[
      { id: "code", header: "Code", sortKey: "code", cell: row => row.code },
      { id: "name", header: "Name", sortKey: "name", cell: row => row.name },
      { id: "phone", header: "Phone", cell: row => row.phone ? <a href={"tel:" + row.phone}>{row.phone}</a> : "—" },
    ]} />
    <ListingPagination path="/suppliers" filters={params} page={page} pageSize={pageSize} total={total} sizes={[10, 20, 50]} noun="suppliers" />
  </div>;
}
