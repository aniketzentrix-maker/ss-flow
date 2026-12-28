import { listSize } from "@/lib/listing";
import { ListingPagination } from "@/components/listing-pagination";
import { ListContext, ModuleHeader, RecordList } from "@/components/erp/module-pages";
import { Planner } from "@/components/inventory/production-panels";
import { primaryPlant } from "@/lib/access";
import { catalogStock } from "@/modules/masters/catalog-stock";
import { AutoFilters } from "@/components/auto-filters";
import Link from "next/link";
import { prisma } from "@/db";
import type { Prisma } from "@prisma/client";
import { ProductionForm } from "@/components/forms";
import { CreateDialog } from "@/components/create-dialog";
import { SimpleTable } from "@/components/ui";
import { StatusBadge } from "@/components/status-badge";
import { requirePage } from "@/lib/access";
import { formatQty, labelFor, toneFor } from "@/lib/format";
import { availableBatches, listMaterials } from "@/lib/queries";

export default async function ProductionPage({ searchParams }: {
  searchParams: Promise<{ pageSize?: string; sort?: string; dir?: string; q?: string; status?: string; stage?: string; page?: string; overdue?: string }>;
}) {
  const session = await requirePage("production.manage");
  const params = await searchParams;
  const page = Math.max(1, Math.min(100000, parseInt(params.page || "1", 10) || 1));
  const q = params.q?.trim() || "";
  const stage = params.stage?.trim() || "";
  const status = params.status || "";
  const overdue = params.overdue === "1";
  const query = { contains: q, mode: "insensitive" as const };
  const catalog = await catalogStock(session.plantIds);
  const scope = { plantId: { in: session.plantIds } };
  const jobFilter = stage ? { name: { contains: stage, mode: "insensitive" as const } } : {};
  const late = { plannedEnd: { lt: new Date() }, status: { notIn: ["completed", "closed", "cancelled"] } };
  const matchingSteps = stage ? await prisma.plantProcess.findMany({
    where:{...scope,OR:[{name:{contains:stage,mode:"insensitive"}},{code:{contains:stage,mode:"insensitive"}}]},
    select:{id:true},
  }):[];
  const where: Prisma.ProductionOrderWhereInput = {
    ...scope, productId: { in: catalog.ids() },
    AND: [
      status ? { status } : {},
      stage ? { OR:[{jobs:{some:jobFilter}},...matchingSteps.map(p=>({stagePlan:{array_contains:[{id:p.id}]}}))] } : {},
      overdue ? late : {},
      q ? { OR: [{ number: query }, { product: { name: query } }] } : {},
    ],
  };
  const pageSize = listSize(params.pageSize, 25);
  const totalForPage = (groups: { _count: number }[]) => groups.reduce((sum, row) => sum + row._count, 0);
  const dir = params.dir === "asc" ? "asc" as const : "desc" as const;
  const orderBy = params.sort === "number" ? { number: dir }
    : params.sort === "status" ? { status: dir } : { createdAt: dir };
  const [orders, totals, lateCount, stages, statuses, materials, batches] = await Promise.all([
    prisma.productionOrder.findMany({ where, include: { product: true },
      orderBy: [orderBy, { id: "desc" }], take: pageSize, skip: (page - 1) * pageSize }),
    prisma.productionOrder.groupBy({ by: ["status"], where, _count: true, orderBy: { status: "asc" } }),
    prisma.productionOrder.count({ where: { AND: [where, late] } }),
    prisma.jobCard.groupBy({ by: ["name", "status", "uom"], where: { ...scope, ...jobFilter, productionOrder: where },
      _count: true, _sum: { goodQty: true, rejectQty: true, scrapQty: true },
      orderBy: [{ name: "asc" }, { status: "asc" }, { uom: "asc" }] }),
    prisma.productionOrder.findMany({ where: scope, distinct: ["status"], select: { status: true } }),
    listMaterials(session.plantIds, { purchaseOnly: false }),
    availableBatches(session.plantIds, true),
  ]);
  return (
    <div className="space-y-3">
      <ModuleHeader
        title="Production"
        detail="Plan process work orders for batch production or release a job card order."
        action={
          <CreateDialog label="Create production order" title="Create production order">
            <ProductionForm
              products={materials.filter(item => item.manufacturingAllowed).map((item) => ({ id: item.id, name: item.name + " (" + item.uom + ")" }))}
              batches={batches}
            />
          </CreateDialog>
        }
      />
      <div className="my-4 space-y-3">
        {session.permissions.has("plant.manage") && <Link className="text-accent" href="/production/routing">Manage processes and locations</Link>}
        <details><summary className="cursor-pointer font-semibold text-accent">New process work order</summary>
          <Planner plantId={primaryPlant(session)}/>
        </details>
      </div>
      <AutoFilters className="my-4 flex flex-wrap items-center gap-3 text-sm">
        <input className="rounded-lg border border-border bg-card p-2" name="q" aria-label="Order or product" placeholder="Order or product" defaultValue={q} />
        <input className="rounded-lg border border-border bg-card p-2" name="stage" aria-label="Stage name" placeholder="Stage name" defaultValue={stage} />
        <select className="rounded-lg border border-border bg-card p-2" name="status" aria-label="Order status" defaultValue={status}>
          <option value="">All statuses</option>
          {statuses.map(row => <option key={row.status} value={row.status}>{labelFor(row.status)}</option>)}
        </select>
        <label><input type="checkbox" name="overdue" defaultChecked={overdue} value="1" /> Overdue</label>
        <ListContext query={params} />
      </AutoFilters>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Total orders",totalForPage(totals)],
          ["Overdue",lateCount],
          ...totals.map(row => [labelFor(row.status),row._count]),
        ].map(([label,value]) => <article key={label} className="rounded-md border border-border bg-card p-3">
          <p className="text-sm text-muted">{label}</p><strong className="text-lg">{value}</strong>
        </article>)}
      </div>
      <RecordList boardBy="status" rows={orders} getRowKey={order => order.id}
        getRowHref={order => "/production/" + order.id}
        emptyTitle="No production orders"
        emptyDetail="A production order needs available stock. Create one after incoming QC has released a coil."
        columns={[
          { id: "number", header: "Number", sortKey: "number", cell: row => row.number },
          { id: "product", header: "Product", group: row => catalog.byMaterial.get(row.productId)!.name,
            cell: row => catalog.byMaterial.get(row.productId)!.name },
          { id: "input", header: "Input", cell: row => formatQty(row.inputQty, row.stagePlan ? "KG" : row.uom) },
          { id: "target", header: "Target", cell: row => formatQty(row.targetQty, row.uom) },
          { id: "completed", header: "Completed", cell: row => formatQty(row.completedQty, row.uom) },
          { id: "status", header: "Status", sortKey: "status", group: row => labelFor(row.status),
            cell: row => <StatusBadge label={labelFor(row.status)} tone={toneFor(row.status)} /> },
        ]} />
      <ListingPagination path="/production" filters={params} page={page} pageSize={pageSize}
        total={totalForPage(totals)} sizes={[10, 25, 50]} noun="orders" />
      <h2 className="my-3 font-semibold">Stage report</h2>
      <SimpleTable columns={["Stage","Status","Jobs","Unit","Good output","Rejected","Scrap"]}
        rows={stages.map(row => [row.name, labelFor(row.status), String(row._count), row.uom,
          row._sum.goodQty?.toString() || "0", row._sum.rejectQty?.toString() || "0", row._sum.scrapQty?.toString() || "0"])} />
    </div>
  );
}
