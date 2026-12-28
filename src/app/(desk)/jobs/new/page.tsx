import { RecordPage } from "@/components/erp/module-pages";
import { JobCreateForm } from "@/components/forms";
import { requirePage } from "@/lib/access";
import { availableBatches, listMaterials } from "@/lib/queries";

export default async function NewJobPage() {
  const session = await requirePage("job.assign");
  const [materials, batches] = await Promise.all([
    listMaterials(session.plantIds, { purchaseOnly: false }),
    availableBatches(session.plantIds),
  ]);
  return (
    <RecordPage title="Create job" backHref="/jobs" backLabel="Back to job board">
      <JobCreateForm
        products={materials.map((item) => ({ id: item.id, name: item.name }))}
        batches={batches}
      />
    </RecordPage>
  );
}
