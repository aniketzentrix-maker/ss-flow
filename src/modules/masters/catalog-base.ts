import { legacyCategoryFromProductType, type ProductType } from "@/lib/domain/master-entities";
import { resolveCatalogProductTypeValue } from "@/lib/domain/material-specifications";
import type { Prisma } from "@prisma/client";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";

export async function catalogBase(tx: Prisma.TransactionClient, plantId: string, productId: string) {
  const product = await tx.product.findFirst({
    where: { id: productId, plantId, isActive: true },
    include: { baseUnit: { select: { symbol: true } } },
  });
  if (!product) throw new AppError(400, "VALIDATION", "Catalog product is unavailable for this plant.");
  const existing = await tx.materialMaster.findFirst({
    where: { plantId, productVariant: null, code: { equals: product.sku, mode: "insensitive" } },
    orderBy: [{ active: "desc" }, { id: "asc" }],
    select: { id: true },
  });
  const base = existing ?? await tx.materialMaster.upsert({
    where: { plantId_code: { plantId, code: product.sku } },
    update: {},
    create: {
      id: uuidv7(), plantId, code: product.sku, name: product.name,
      category: legacyCategoryFromProductType(product.productType as ProductType),
      categoryId: product.categoryId, productType: product.productType,
      shape: resolveCatalogProductTypeValue(
        product.supplyMode === "manufactured" ? "manufactured" : "trading",
        product.name.replace(/^SS\s+/i, ""), product.sku,
      ) || "product",
      uom: product.baseUnit?.symbol || "KG", taxRate: product.gstPercent,
      manufacturingAllowed: product.supplyMode !== "purchased",
    },
    select: { id: true },
  });
  return { id: base.id, name: product.name };
}

export async function resolveStockId(tx: Prisma.TransactionClient, plantId: string, selection: string) {
  const material = await tx.materialMaster.findFirst({ where: { id: selection, plantId, active: true, productVariant: null }, select: { code: true } });
  if (!material) return (await catalogBase(tx, plantId, selection)).id;
  const product = await tx.product.findFirst({ where: { plantId, isActive: true, sku: { equals: material.code, mode: "insensitive" } }, select: { id: true } });
  if (!product) throw new AppError(400, "VALIDATION", "Select an active catalog product.");
  return selection;
}
