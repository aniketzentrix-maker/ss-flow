import { RecordPage } from "@/components/erp/module-pages";
import { ProductCreateForm } from "@/components/master-forms";
import { requirePage, primaryPlant } from "@/lib/access";
import { listUnits } from "@/modules/masters/product-catalog";

export default async function NewProductPage() {
  const session = await requirePage("plant.manage");
  const units = await listUnits([primaryPlant(session)]);
  return (
    <RecordPage
      title="Create product"
      detail="Choose the business category and enter the product name."
      backHref="/products?tab=products"
      backLabel="Back to product catalog"
    >
      <ProductCreateForm
        units={units.map((row) => ({ symbol: row.symbol, name: row.name }))}
      />
    </RecordPage>
  );
}
