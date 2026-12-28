import { RecordRows, ModuleHeader } from "@/components/erp/module-pages";
import { IdAction } from "@/components/forms";
import { requirePage } from "@/lib/access";
import { kg } from "@/lib/format";
import { listMaterialRequests } from "@/lib/queries";

export default async function MaterialRequestsDeskPage() {
  const session = await requirePage("material.request.review");
  const rows = await listMaterialRequests(session.plantIds);
  return (
    <div className="space-y-3">
      <ModuleHeader title="Material requests" detail="Review shortages raised from the shop floor." />
      <RecordRows pageSearch groups={[1, 2, 4]} statusIndex={4} boardIndex={4} rowKeys={rows.map(row => row.id)}
        emptyTitle="No requests"
        columns={["Number", "Employee", "Material", "Qty", "Status", ""]}
        rows={rows.map((row) => [
          row.number,
          row.employee.name,
          row.material.name,
          kg(row.qtyRequired),
          row.status,
          row.status === "submitted" ? (
            <IdAction
              key={`${row.id}-a`}
              url={`/api/v1/material-requests/${row.id}/decide`}
              label="Approve material request"
              body={{ decision: "approved" }}
            />
          ) : (
            "—"
          ),
        ])}
      />
    </div>
  );
}
