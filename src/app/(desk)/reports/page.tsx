import { PageHeader, SimpleTable } from "@/components/ui";
import { requirePage } from "@/lib/access";
import { kg } from "@/lib/format";
import { listJobs } from "@/lib/queries";
import {
  reportJobsByStatus,
  reportPendingPurchase,
  reportSalesSummary,
  reportStockSummary,
} from "@/modules/reports/queries";

export default async function ReportsPage() {
  const session = await requirePage("report.view");
  const [stock, sales, purchase, jobsByStatus, jobs] = await Promise.all([
    reportStockSummary(session.plantIds),
    reportSalesSummary(session.plantIds),
    reportPendingPurchase(session.plantIds),
    reportJobsByStatus(session.plantIds),
    listJobs(session.plantIds),
  ]);
  return (
    <div className="mx-auto max-w-[1280px] space-y-8">
      <PageHeader title="Reports" detail="Server-side aggregates; export via /api/v1/reports/{name}." />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {[
          ["Purchase order report", "/reports/purchase-orders", "Supplier, material, ordered, received, and pending quantities."],
          ["Sales order report", "/reports/sales-orders", "Customer, product, ordered, produced, dispatched, and pending quantities."],
          ["Inventory report", "/reports/inventory", "Material-wise stock by factory, location, and quantity bucket."],
          ["Audit trail", "/reports/audit-trail", "Employee actions with date, time, module, and reference."],
        ].map(([title, href, detail]) => <a key={href} href={href} className="rounded-xl border border-border bg-card p-4 transition hover:border-accent"><p className="font-semibold">{title}</p><p className="mt-1 text-sm text-muted">{detail}</p><span className="mt-4 inline-block text-sm font-semibold text-accent">Open report →</span></a>)}
      </div>
      <SimpleTable columns={["Bucket", "Quantity"]} rows={Object.entries(stock).map(([k, v]) => [k, kg(v)])} />
      <SimpleTable columns={["Sales status", "Count"]} rows={sales.map((row) => [row.status, String(row.count)])} />
      <SimpleTable columns={["Job status", "Count"]} rows={jobsByStatus.map((row) => [row.status, String(row._count)])} />
      <SimpleTable
        columns={["PO", "Supplier", "Material", "Pending"]}
        rowKeys={purchase.slice(0, 30).map((row) => row.orderId)}
        rowHrefs={purchase.slice(0, 30).map((row) => `/purchase-orders/${row.orderId}`)}
        rows={purchase.slice(0, 30).map((row) => [row.po, row.supplier, row.material, row.pending])}
      />
      <SimpleTable
        columns={["Job", "Status", "Good"]}
        rowKeys={jobs.slice(0, 20).map((job) => job.id)}
        rowHrefs={jobs.slice(0, 20).map((job) => `/jobs/${job.id}`)}
        rows={jobs.slice(0, 20).map((job) => [job.number, job.status, kg(job.goodQty)])}
      />
    </div>
  );
}
