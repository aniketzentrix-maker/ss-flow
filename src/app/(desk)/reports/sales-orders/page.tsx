import { catalogOptions } from "@/modules/masters/catalog-stock";
import { AutoFilters } from "@/components/auto-filters";
import { PageHeader, SimpleTable } from "@/components/ui";
import { FilterLayout } from "@/components/filter-layout";
import { requirePage } from "@/lib/access";
import { labelFor, when } from "@/lib/format";
import { listSalesOrderCustomers } from "@/lib/queries";
import { reportSalesOrders } from "@/modules/reports/queries";

export default async function SalesOrderReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requirePage("report.view");
  const p = await searchParams;
  const [rows, customers, products] = await Promise.all([
    reportSalesOrders(session.plantIds, p), listSalesOrderCustomers(session.plantIds), catalogOptions(session.plantIds),
  ]);
  const input = "h-10 rounded-lg border border-border bg-card px-3 text-sm";
  return <div className="space-y-5">
    <PageHeader title="Sales order reports" detail="Line-level sales report with customer, product, ordered, produced, dispatched, and pending quantities." />
    <FilterLayout filter={<form method="get" className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-3 lg:grid-cols-6">
      <input name="q" defaultValue={p.q ?? ""} placeholder="Search order or customer" className={`${input} md:col-span-2`} />
      <select name="customerId" defaultValue={p.customerId ?? ""} className={input}><option value="">All customers</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      <select name="status" defaultValue={p.status ?? ""} className={input}><option value="">All statuses</option>{["draft", "submitted", "approved", "in_production", "ready", "dispatched", "completed", "cancelled"].map((s) => <option key={s} value={s}>{labelFor(s)}</option>)}</select>
      <select name="productId" defaultValue={p.productId ?? ""} className={input}><option value="">All products</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select>
      <input type="date" name="from" defaultValue={p.from ?? ""} className={input} /><input type="date" name="to" defaultValue={p.to ?? ""} className={input} />
      <button className="h-10 rounded-lg bg-steel px-4 text-sm font-semibold text-white" type="submit">Apply filters</button>
    </form>}>
    <SimpleTable emptyTitle="No sales order lines" columns={["Order / Date", "Customer", "Product", "Status", "Ordered", "Produced", "Dispatched", "Pending"]} rowKeys={rows.map((r) => r.id)} rowHrefs={rows.map((r) => `/sales/${r.orderId}`)} rows={rows.map((r) => [<span key="so">{r.number}<br /><span className="text-xs text-muted">{when(r.orderDate)}</span></span>, r.customer, <span key="product">{r.product}<br /><span className="text-xs text-muted">{r.code} · {r.category}</span></span>, labelFor(r.status), `${r.ordered} ${r.uom}`, `${r.produced} ${r.uom}`, `${r.dispatched} ${r.uom}`, `${r.pending} ${r.uom}`])} />
    </FilterLayout>
  </div>;
}
