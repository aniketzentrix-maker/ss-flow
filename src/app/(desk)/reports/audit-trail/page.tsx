import { PageHeader } from "@/components/ui";
import { FilterLayout } from "@/components/filter-layout";
import { requirePage } from "@/lib/access";
import { when } from "@/lib/format";
import { reportAuditTrail } from "@/modules/reports/queries";

function displayAction(value: string) {
  return value.replace(/[._-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function displayPayload(value: unknown) {
  if (!value || typeof value !== "object") return "—";
  const text = JSON.stringify(value);
  return text.length > 180 ? `${text.slice(0, 177)}…` : text;
}

export default async function AuditTrailPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePage("report.view");
  const params = await searchParams;
  const value = (key: string) => {
    const raw = params[key];
    return Array.isArray(raw) ? raw[0] ?? "" : raw ?? "";
  };
  const filters = {
    from: value("from"),
    to: value("to"),
    employeeId: value("employeeId"),
    action: value("action"),
    resource: value("resource"),
  };
  const rows = await reportAuditTrail(session.plantIds, filters);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6">
      <PageHeader
        title="Audit Trail"
        detail="Complete employee-wise activity history across the system, including date, time, action, module, and reference."
      />
      <FilterLayout filter={<form method="get" className="grid gap-3 rounded-2xl border border-border bg-card p-4 md:grid-cols-5">
        <label className="text-sm font-medium">From<input name="from" type="date" defaultValue={filters.from} className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 font-normal" /></label>
        <label className="text-sm font-medium">To<input name="to" type="date" defaultValue={filters.to} className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 font-normal" /></label>
        <label className="text-sm font-medium">Employee<input name="employeeId" defaultValue={filters.employeeId} placeholder="Employee user ID" className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 font-normal" /></label>
        <label className="text-sm font-medium">Action<input name="action" defaultValue={filters.action} placeholder="e.g. lead.create" className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 font-normal" /></label>
        <label className="text-sm font-medium">Module<input name="resource" defaultValue={filters.resource} placeholder="e.g. lead, product" className="mt-1 h-10 w-full rounded-lg border border-border bg-background px-3 font-normal" /></label>
        <div className="flex items-end gap-2 md:col-span-5">
          <button className="btn-primary h-10 px-4" type="submit">Apply filters</button>
          <a className="btn-secondary h-10 px-4" href="/reports/audit-trail">Clear</a>
          <span className="ml-auto self-center text-xs text-muted">Showing {rows.length} events · newest first</span>
        </div>
      </form>}>
      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="border-b border-border bg-muted/10 text-xs uppercase tracking-wide text-muted">
            <tr><th className="px-4 py-3">Date & time</th><th className="px-4 py-3">Employee</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">Module</th><th className="px-4 py-3">Reference</th><th className="px-4 py-3">Details</th></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id} className="align-top hover:bg-muted/10">
                <td className="whitespace-nowrap px-4 py-3 text-muted">{when(row.createdAt)}</td>
                <td className="px-4 py-3"><span className="font-medium">{row.employee}</span>{row.employeeEmail ? <span className="block text-xs text-muted">{row.employeeEmail}</span> : null}</td>
                <td className="px-4 py-3 font-medium">{displayAction(row.action)}</td>
                <td className="px-4 py-3 capitalize">{row.resource.replace(/[_-]+/g, " ")}</td>
                <td className="max-w-[220px] break-all px-4 py-3 font-mono text-xs text-muted">{row.resourceId ?? "—"}</td>
                <td className="max-w-[360px] px-4 py-3 text-xs text-muted">{row.reason || displayPayload(row.payload)}</td>
              </tr>
            ))}
            {!rows.length ? <tr><td colSpan={6} className="px-4 py-12 text-center text-muted">No audit events found for these filters.</td></tr> : null}
          </tbody>
        </table>
      </div>
      </FilterLayout>
    </div>
  );
}
