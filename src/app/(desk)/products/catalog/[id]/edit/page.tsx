import { RecordPage } from "@/components/erp/module-pages";
import { notFound } from "next/navigation";
import { ProductCreateForm } from "@/components/master-forms";
import { requirePage, plantIdsForSession } from "@/lib/access";
import { inferBusinessKindForProduct } from "@/lib/domain/business-categories";
import { getCatalogProduct, listUnits } from "@/modules/masters/product-catalog";


export default async function EditCatalogProductPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("plant.manage");
  const { id } = await params;
  // plantIdsForSession expands to all plants for admins / plant managers.
  const plantIds = await plantIdsForSession(session);
  const product = await getCatalogProduct(id, plantIds);
  if (!product) notFound();
  const units = await listUnits([product.plantId]);
  const editableId = product.id;
  const kind = inferBusinessKindForProduct({
    sku: product.sku,
    name: product.name,
    productType: product.productType,
    supplyMode: product.supplyMode,
    category: product.category,
  });

  return (
    <RecordPage
      title="Edit product"
      detail={product.sku}
      backHref={`/products/catalog/${editableId}`}
      backLabel="Back to product"
    >
      <ProductCreateForm
        productId={editableId}
        units={units.map((row) => ({ symbol: row.symbol, name: row.name }))}
        initial={{
          businessKind: kind,
          name: product.name,
          sku: product.sku,
          baseUnitSymbol: product.baseUnit?.symbol ?? units[0]?.symbol ?? "",
          allowedUomSymbols: product.allowedUoms?.length
            ? product.allowedUoms.map((row) => row.unit.symbol)
            : product.baseUnit?.symbol
              ? [product.baseUnit.symbol]
              : [],
          gstPercent: Number(product.gstPercent) === 5 ? "5" : "18",
          description: product.description ?? "",
        }}
      />
    </RecordPage>
  );
}
