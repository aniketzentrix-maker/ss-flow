import { RecordRows, ModuleHeader } from "@/components/erp/module-pages";
import { RequisitionForm } from "@/components/forms";
import { requirePage } from "@/lib/access";
import { kg } from "@/lib/format";
import { listRequisitions } from "@/lib/queries";

export default async function RequisitionsPage() {
  const session = await requirePage("purchase.manage");
  const rows = await listRequisitions(session.plantIds);
  return (
    <div className="space-y-3">
      <ModuleHeader title="Purchase requisitions" detail="Consolidated net MRP gaps across sales orders." />
      <section className="rounded-2xl border border-border bg-card p-4">
        <RequisitionForm />
      </section>
      <RecordRows pageSearch groups={[1]} boardIndex={1} rowKeys={rows.map(row => row.id)}
        emptyTitle="No requisitions"
        columns={["Number", "Status", "Lines", "Materials"]}
        rows={rows.map((row) => [
          row.number,
          row.status,
          String(row.items.length),
          row.items.map((i) => `${i.material.name} ${kg(i.qty)}`).join(", "),
        ])}
      />
    </div>
  );
}
