import { cache } from "react";
import { prisma } from "@/db";
import { legacyCategoryFromProductType, type ProductType } from "@/lib/domain/master-entities";
import { dedupeProductsBySku } from "./product-catalog";

const key = (plant: string, sku: string) => plant + ":" + sku.trim().toUpperCase();

// Keep physical stock IDs for inventory movements. Only a matching base SKU may
// be used when starting a new order, never an arbitrary specification variant.
const load = cache(async (scope: string) => {
  const plantIds = scope.split(",").filter(Boolean);
  const [products, materials] = await Promise.all([
    prisma.product.findMany({
      where: { plantId: { in: plantIds }, isActive: true },
      select: { id: true, name: true, sku: true, plantId: true, createdAt: true,
        categoryId: true, productType: true, supplyMode: true, baseUnit: { select: { symbol: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.materialMaster.findMany({
      where: { plantId: { in: plantIds } },
      select: { id: true, active: true, code: true, plantId: true, shape: true, category: true, uom: true,
        purchaseAllowed: true, salesAllowed: true, manufacturingAllowed: true,
        productVariant: { select: { productId: true } } },
      orderBy: { id: "asc" },
    }),
  ]);
  // Historical POs may reference inactive SKUs. Only active base records can be chosen for new work.
  const stockByCode = new Map(materials.filter(m => m.active && !m.productVariant).map(m => [key(m.plantId, m.code), m]));
  const all = products.map(product => {
    const base = stockByCode.get(key(product.plantId, product.sku));
    return {
      id: base?.id ?? product.id, productId: product.id, plantId: product.plantId,
      name: product.name, code: product.sku, categoryId: product.categoryId,
      category: base?.category ?? legacyCategoryFromProductType(product.productType as ProductType),
      uom: base?.uom ?? product.baseUnit?.symbol ?? "KG",
      shape: base?.shape ?? product.name,
      manufacturingAllowed: base?.manufacturingAllowed ?? (product.supplyMode !== "purchased"),
      purchaseAllowed: base?.purchaseAllowed ?? (product.supplyMode !== "manufactured"),
      salesAllowed: base?.salesAllowed ?? true,
    };
  }).sort((a,b) => a.name.localeCompare(b.name));
  const options = dedupeProductsBySku(all.map(p => ({ ...p, sku: p.code })), plantIds);
  const byCode = new Map(all.map(p => [key(p.plantId, p.code), p]));
  const byProduct = new Map(all.map(p => [p.productId, p]));
  const byMaterial = new Map<string, typeof all[number]>();
  for (const m of materials) {
    const product = byCode.get(key(m.plantId, m.code)) ?? (m.productVariant && byProduct.get(m.productVariant.productId));
    if (product && product.plantId === m.plantId) byMaterial.set(m.id, product);
  }
  function ids(selected?: string) {
    const product = selected && (byProduct.get(selected) ?? byMaterial.get(selected));
    if (selected && !product) return [];
    return Array.from(byMaterial, ([id, p]) => !product || p.code.trim().toUpperCase() === product.code.trim().toUpperCase() ? id : "").filter(Boolean);
  }
  return { options, byMaterial, ids, units: new Map(materials.map(m => [m.id, m.uom])) };
});

export function catalogStock(plantIds: string[]) {
  return load([...new Set(plantIds)].join(","));
}

export async function catalogOptions(plantIds: string[]) {
  return (await catalogStock(plantIds)).options;
}
