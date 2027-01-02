import { prisma } from "@/db";
import { PageHeader, EmptyState } from "@/components/ui";
import { RunRecurringInvoiceButton, ToggleRecurringInvoiceButton } from "@/modules/inventory-commercial/forms";
import { requirePage } from "@/lib/access";

export default async function RecurringInvoicesPage() {
  const session = await requirePage("sales.view");
  const schedules = await prisma.recurringInvoiceTemplate.findMany({ where: { plantId: { in: session.plantIds } }, include: { customer: true, _count: { select: { invoices: true } } }, orderBy: [{ active: "desc" }, { nextRunAt: "asc" }] });
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const canManage = session.permissions.has("sales.manage");
  return <div className="space-y-5"><PageHeader title="Recurring invoices" detail="Schedules are based on invoice snapshots. Generate a due invoice without changing the source invoice." />
    {schedules.length ? <div className="overflow-hidden rounded-xl border border-border bg-card"><table className="w-full text-left text-sm"><thead className="bg-muted/20"><tr><th className="p-3">Schedule</th><th className="p-3">Customer</th><th className="p-3">Frequency</th><th className="p-3">Next run</th><th className="p-3">Generated</th><th className="p-3">Status / action</th></tr></thead><tbody>{schedules.map((schedule) => {
      const due = schedule.active && schedule.nextRunAt <= today && (!schedule.endAt || schedule.nextRunAt <= schedule.endAt);
      return <tr className="border-t border-border" key={schedule.id}><td className="p-3 font-medium">{schedule.name}</td><td className="p-3">{schedule.customer.name}</td><td className="p-3 capitalize">Every {schedule.intervalCount} {schedule.frequency}</td><td className="p-3">{schedule.nextRunAt.toLocaleDateString()}</td><td className="p-3">{schedule._count.invoices}</td><td className="p-3">{schedule.active ? due && canManage ? <div className="flex gap-2"><RunRecurringInvoiceButton templateId={schedule.id} /><ToggleRecurringInvoiceButton templateId={schedule.id} active /></div> : canManage ? <ToggleRecurringInvoiceButton templateId={schedule.id} active /> : "Active" : canManage ? <ToggleRecurringInvoiceButton templateId={schedule.id} active={false} /> : "Paused / ended"}</td></tr>;
    })}</tbody></table></div> : <EmptyState title="No recurring schedules" detail="Open a sent invoice and choose Make recurring to create a schedule." />}
  </div>;
}
