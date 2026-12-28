import { RecordPage } from "@/components/erp/module-pages";
import { MachineForm } from "@/components/master-forms";
import { requirePage } from "@/lib/access";
import { listDepartments } from "@/lib/queries";

export default async function NewMachinePage() {
  const session = await requirePage("machine.manage");
  const departments = await listDepartments(session.plantIds);
  return (
    <RecordPage title="Create machine" backHref="/machines" backLabel="Back to machines">
      <MachineForm departments={departments.map((row) => ({ id: row.id, name: row.name }))} />
    </RecordPage>
  );
}
