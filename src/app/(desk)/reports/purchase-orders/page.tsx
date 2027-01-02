import { catalogOptions } from "@/modules/masters/catalog-stock";
import { AutoFilters } from "@/components/auto-filters";
import { PageHeader, SimpleTable } from "@/components/ui";
import { FilterLayout } from "@/components/filter-layout";
import { requirePage } from "@/lib/access";
import { labelFor, when } from "@/lib/format";
import { listAllSuppliers } from "@/lib/queries";
import { reportPurchaseOrders } from "@/modules/reports/queries";

export default async function PurchaseOrderReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePage("report.view");
  const p = await searchParams;
  const [rows, suppliers, materials] = await Promise.all([
    reportPurchaseOrders(session.plantIds, p), listAllSuppliers(), catalogOptions(session.plantIds),
  ]);
  const input = "h-10 rounded-lg border border-border bg-card px-3 text-sm";
  return <div className="space-y-5">
    <PageHeader title="Purchase order reports" detail="Line-level procurement report with supplier, material, ordered, received, and pending quantities." />
    <FilterLayout filter={<form method="get" className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-3 lg:grid-cols-6">
      <input name="q" defaultValue={p.q ?? ""} placeholder="Search PO or supplier" className={`${input} md:col-span-2`} />
      <select name="supplierId" defaultValue={p.supplierId ?? ""} className={input}><option value="">All suppliers</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      <select name="status" defaultValue={p.status ?? ""} className={input}><option value="">All statuses</option>{["draft", "pending_approval", "approved", "sent", "partial", "received", "cancelled"].map((s) => <option key={s} value={s}>{labelFor(s)}</option>)}</select>
      <select name="materialId" defaultValue={p.materialId ?? ""} className={input}><option value="">All materials</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
      <input type="date" name="from" defaultValue={p.from ?? ""} className={input} /><input type="date" name="to" defaultValue={p.to ?? ""} className={input} />
      <button className="h-10 rounded-lg bg-steel px-4 text-sm font-semibold text-white" type="submit">Apply filters</button>
    </form>}>
    <SimpleTable emptyTitle="No purchase order lines" columns={["PO / Date", "Supplier", "Material", "Status", "Ordered", "Received", "Pending"]} rowKeys={rows.map((r) => r.id)} rowHrefs={rows.map((r) => `/purchase-orders/${r.orderId}`)} rows={rows.map((r) => [<span key="po">{r.number}<br /><span className="text-xs text-muted">{when(r.createdAt)}</span></span>, r.supplier, <span key="mat">{r.material}<br /><span className="text-xs text-muted">{r.code} · {r.category}</span></span>, labelFor(r.status), `${r.ordered} ${r.uom}`, `${r.received} ${r.uom}`, `${r.pending} ${r.uom}`])} />
    </FilterLayout>
  </div>;
}
