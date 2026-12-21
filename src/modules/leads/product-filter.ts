import type { Prisma } from "@prisma/client";
import { catalogStock } from "@/modules/masters/catalog-stock";

export async function leadProductFilter(plantIds: string[], productId?: string): Promise<Prisma.LeadWhereInput> {
  if (!productId) return {};
  const catalog = await catalogStock(plantIds);
  const product = catalog.options.find(p => p.productId === productId);
  if (!product) return { id: { in: [] } };

  // Legacy lines can reference a stock SKU or variant without a parent ID.
  const materialIds = catalog.ids(productId);
  const parents = [...new Set([productId, ...materialIds.map(id => catalog.byMaterial.get(id)!.productId)])];
  return {
    AND: [{
      OR: [
        { items: { some: { OR: [
          { parentProductId: { in: parents } },
          { productVariant: { productId: { in: parents } } },
          { productId: { in: materialIds } },
        ] } } },
        ...parents.map(parentProductId => ({
          status: { in: ["DRAFT", "DISCARDED"] },
          draftFormSnapshot: { path: ["items"], array_contains: [{ parentProductId }] },
        })),
      ],
    }],
  };
}
