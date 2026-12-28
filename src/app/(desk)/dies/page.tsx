import { RecordRows, ModuleHeader } from "@/components/erp/module-pages";
import { CreateDialog } from "@/components/create-dialog";
import { DieForm } from "@/components/master-forms";
import { requirePage } from "@/lib/access";
import { listDies } from "@/lib/queries";

export default async function DiesPage() {
  const session = await requirePage("machine.manage");
  const dies = await listDies(session.plantIds);
  return (
    <div className="space-y-3">
      <ModuleHeader title="Dies and formas" action={<CreateDialog label="Create die" title="Create die"><DieForm /></CreateDialog>} />
      <RecordRows pageSearch groups={[1, 3]} statusIndex={3} boardIndex={3} rowKeys={dies.map(row => row.id)} columns={["Code", "Type", "Life", "Status"]} rows={dies.map((row) => [row.code, row.dieType, `${row.lifeUsed} / ${row.lifeLimit}`, row.status])} />
    </div>
  );
}
