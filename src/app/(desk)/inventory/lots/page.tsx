import { ModuleHeader } from "@/components/erp/module-pages";
import { LotReports } from "@/components/inventory/lot-reports";
import { primaryPlant, requirePage } from "@/lib/access";
export default async function Reports({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; q?: string; page?: string }>;
}) {
  const user = await requirePage("inventory.view");
  return (
    <div className="space-y-4">
      <ModuleHeader
        title="Batch and production reports"
        detail="Open a batch to review its source and movements."
      />
      <LotReports
        plantId={primaryPlant(user)}
        params={await searchParams}
        pricing={user.permissions.has("purchase.manage")}
        costing={user.permissions.has("production.manage")}
      />
    </div>
  );
}
