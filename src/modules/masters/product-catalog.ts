import { prisma } from "@/db";
import { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { plantIdsForSession, primaryPlant } from "@/lib/access";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { audit, nextNumber, runCommand } from "@/lib/inventory/post";
import { BUSINESS_ROOTS, inferBusinessKindForProduct } from "@/lib/domain/business-categories";
import { legacyCategoryFromProductType } from "@/lib/domain/master-entities";
import { allow } from "@/modules/shared/allow";
import { normalizeProductGst } from "@/lib/domain/gst";
import { syncAllowedUomsBySku } from "@/modules/uom/product-uoms";
import { resolveCatalogProductTypeValue } from "@/lib/domain/material-specifications";

export type CreateDeskProductInput = {
  sku?: string;
  name: string;
  businessKind: "trading" | "manufactured";
  baseUnitSymbol?: string;
  /** Symbols shown in lead/order UOM dropdowns. Defaults to [baseUnitSymbol]. */
  allowedUomSymbols?: string[];
  /** GST slab: "5" or "18". */
  gstPercent?: string;
  description?: string;
};

function productShape(kind: CreateDeskProductInput["businessKind"], name: string, sku: string) {
  return resolveCatalogProductTypeValue(kind, name.replace(/^SS\s+/i, ""), sku) || "product";
}

export async function createDeskProduct(session: SessionUser, input: CreateDeskProductInput, key: string | null) {
  allow(session, "plant.manage");
  const plantId = primaryPlant(session);
  if (input.businessKind !== "trading" && input.businessKind !== "manufactured") {
    throw new AppError(400, "VALIDATION", "Invalid business category.");
  }

  return runCommand({
    userId: session.userId,
    route: "product.create",
    key,
    run: async (tx) => {
      const sku = input.sku?.trim().toUpperCase() || (await nextNumber(tx, plantId, "PRD"));
      const name = input.name.trim();
      const productType = input.businessKind === "trading" ? "raw_material" : "finished";
      const supplyMode = input.businessKind === "trading" ? "purchased" : "manufactured";

      const duplicateProduct = await tx.product.findFirst({
        where: { plantId, sku: { equals: sku, mode: "insensitive" } },
      });
      if (duplicateProduct) throw new AppError(409, "DUPLICATE", "Product SKU already exists.");

      const duplicateMaterial = await tx.materialMaster.findFirst({
        where: { plantId, code: { equals: sku, mode: "insensitive" } },
      });
      if (duplicateMaterial) throw new AppError(409, "DUPLICATE", "Product SKU already exists on a stock record.");

      const root = await tx.productCategory.findFirst({
        where: { plantId, code: BUSINESS_ROOTS[input.businessKind].code, parentId: null },
      });
      if (!root) throw new AppError(409, "CATEGORY_NOT_FOUND", "Business categories are not configured for this factory.");
      const categoryId = root.id;


      const symbol = input.baseUnitSymbol?.trim().toUpperCase() || "KG";
      const unitRow = await tx.unitOfMeasure.findFirst({
        where: { plantId, symbol, isActive: true },
      });
      if (!unitRow) {
        throw new AppError(404, "NOT_FOUND", "Unit was not found for this factory.");
      }
      const unitId = unitRow.id;
      const legacyCategory = legacyCategoryFromProductType(productType);
      const productId = uuidv7();
      const materialId = uuidv7();
      const gstPercent = normalizeProductGst(input.gstPercent);

      await tx.product.create({
        data: {
          id: productId,
          plantId,
          sku,
          name,
          categoryId,
          productType,
          supplyMode,
          baseUnitId: unitId,
          gstPercent: new Prisma.Decimal(gstPercent),
          description: input.description?.trim() || null,
          trackInventory: true,
          isActive: true,
        },
      });

      await tx.materialMaster.create({
        data: {
          id: materialId,
          plantId,
          code: sku,
          name,
          category: legacyCategory,
          categoryId,
          productType,
          shape: productShape(input.businessKind, name, sku),
          description: input.description?.trim() || null,
          uom: unitRow.symbol,
          taxRate: new Prisma.Decimal(gstPercent),
          batchTracking: true,
          purchaseAllowed: supplyMode !== "manufactured",
          salesAllowed: true,
          manufacturingAllowed: supplyMode !== "purchased",
          active: true,
          specs: {},
        },
      });

      const allowedSymbols = [
        ...new Set(
          (input.allowedUomSymbols?.length ? input.allowedUomSymbols : [unitRow.symbol]).map((s) =>
            s.trim().toUpperCase(),
          ),
        ),
      ];
      if (!allowedSymbols.includes(unitRow.symbol.toUpperCase())) {
        allowedSymbols.unshift(unitRow.symbol.toUpperCase());
      }
      await syncAllowedUomsBySku(tx, sku, allowedSymbols, unitRow.symbol);

      await audit(tx, {
        userId: session.userId,
        action: "product.create",
        resource: "product",
        resourceId: productId,
      });
      return { id: productId, materialId, sku };
    },
  });
}

export async function updateDeskProduct(
  session: SessionUser,
  productId: string,
  input: CreateDeskProductInput,
  key: string | null,
) {
  allow(session, "plant.manage");
  const plantIds = await plantIdsForSession(session);
  if (input.businessKind !== "trading" && input.businessKind !== "manufactured") {
    throw new AppError(400, "VALIDATION", "Invalid business category.");
  }

  return runCommand({
    userId: session.userId,
    route: "product.update",
    key,
    run: async (tx) => {
      // Resolve the editable row: exact id, or same-SKU twin in an accessible plant.
      let existing = await tx.product.findFirst({
        where: { id: productId },
        include: { baseUnit: true },
      });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Product was not found.");
      if (!plantIds.includes(existing.plantId)) {
        const twin = await tx.product.findFirst({
          where: {
            plantId: { in: plantIds },
            sku: { equals: existing.sku, mode: "insensitive" },
            isActive: true,
          },
          include: { baseUnit: true },
          orderBy: { createdAt: "asc" },
        });
        if (!twin) throw new AppError(403, "FORBIDDEN", "Product is outside your assigned plants.");
        existing = twin;
      }
      const plantId = existing.plantId;
      const editableId = existing.id;

      const sku = existing.sku;
      const symbol = input.baseUnitSymbol?.trim().toUpperCase() || existing.baseUnit?.symbol || "KG";
      const unit = await tx.unitOfMeasure.findFirst({
        where: { plantId, symbol, isActive: true },
      });
      if (!unit) throw new AppError(404, "NOT_FOUND", "Unit was not found for this factory.");
      const root = await tx.productCategory.findFirst({
        where: { plantId, code: BUSINESS_ROOTS[input.businessKind].code, parentId: null },
      });
      if (!root) throw new AppError(409, "CATEGORY_NOT_FOUND", "Business categories are not configured for this factory.");

      const productType = input.businessKind === "trading" ? "raw_material" : "finished";
      const supplyMode = input.businessKind === "trading" ? "purchased" : "manufactured";
      const legacyCategory = legacyCategoryFromProductType(productType);
      const gstPercent = normalizeProductGst(input.gstPercent ?? existing.gstPercent.toString());
      const gstDecimal = new Prisma.Decimal(gstPercent);
      // The SKU is stable. Legacy specification records and their prices stay untouched.
      const siblings = await tx.product.findMany({
        where: { OR: [{ id: editableId }, { sku, isActive: true }] },
        include: { category: { include: { parent: true } } },
      });
      for (const row of siblings) {
        const localUnit = row.plantId === plantId ? unit : await tx.unitOfMeasure.findFirst({
          where: { plantId: row.plantId, symbol, isActive: true },
        });
        if (!localUnit) throw new AppError(409, "UNIT_MISSING", "This unit is missing in a linked plant.");
        const categoryChanged = inferBusinessKindForProduct(row) !== input.businessKind;
        const localRoot = row.plantId === plantId ? root : await tx.productCategory.findFirst({
          where: { plantId: row.plantId, code: root.code, parentId: null },
        });
        const categoryId = categoryChanged || !row.categoryId ? localRoot?.id : row.categoryId;
        const description = input.description === undefined ? row.description : input.description.trim() || null;
        const name = input.name.trim();
        await tx.product.update({
          where: { id: row.id },
          data: { name, description, categoryId, ...(categoryChanged ? { productType, supplyMode } : {}), baseUnitId: localUnit.id, gstPercent: gstDecimal },
        });
        const material = await tx.materialMaster.findUnique({
          where: { plantId_code: { plantId: row.plantId, code: row.sku } },
        });
        if (material) {
          if (material.uom.toUpperCase() !== symbol && await tx.materialBatch.count({ where: { materialId: material.id } })) {
            throw new AppError(409, "UNIT_LOCKED", "This product already has batches. Keep the stock unit and add another allowed unit instead.");
          }
          await tx.materialMaster.update({
            where: { id: material.id },
            data: {
              name, description, categoryId,
              ...(categoryChanged ? { category: legacyCategory, productType } : {}),
              shape: material.shape === "product" || row.name !== name ? productShape(input.businessKind, name, sku) : undefined,
              uom: symbol, taxRate: gstDecimal,
              ...(categoryChanged ? { purchaseAllowed: supplyMode === "purchased", manufacturingAllowed: supplyMode === "manufactured" } : {}),
            },
          });
        }
      }
      const allowedSymbols = [
        ...new Set(
          (input.allowedUomSymbols?.length ? input.allowedUomSymbols : [unit.symbol]).map((s) =>
            s.trim().toUpperCase(),
          ),
        ),
      ];
      if (!allowedSymbols.includes(unit.symbol.toUpperCase())) {
        allowedSymbols.unshift(unit.symbol.toUpperCase());
      }
      if (input.allowedUomSymbols || existing.baseUnit?.symbol !== symbol) {
        await syncAllowedUomsBySku(tx, sku, allowedSymbols, unit.symbol);
      }

      await audit(tx, { userId: session.userId, action: "product.update", resource: "product", resourceId: editableId });
      return { id: editableId, sku };
    },
  });
}

export async function softDeleteDeskProduct(session: SessionUser, productId: string, key: string | null) {
  allow(session, "plant.manage");
  const plantIds = await plantIdsForSession(session);
  if (!plantIds.length) throw new AppError(403, "FORBIDDEN", "No plant is assigned to this user.");
  return runCommand({
    userId: session.userId,
    route: "product.soft_delete",
    key,
    run: async (tx) => {
      const product = await tx.product.findFirst({ where: { id: productId, plantId: { in: plantIds } }, include: { variants: true } });
      if (!product) throw new AppError(404, "NOT_FOUND", "Product was not found.");
      await tx.product.update({ where: { id: productId }, data: { isActive: false } });
      await tx.productVariant.updateMany({ where: { productId, plantId: { in: plantIds } }, data: { isActive: false } });
      const materialIds = product.variants.flatMap((variant) => variant.materialMasterId ? [variant.materialMasterId] : []);
      await tx.materialMaster.updateMany({ where: { plantId: product.plantId, OR: [{ id: { in: materialIds } }, { code: product.sku }] }, data: { active: false } });
      await audit(tx, { userId: session.userId, action: "product.soft_delete", resource: "product", resourceId: productId });
      return { id: productId, deleted: true };
    },
  });
}

/** @deprecated Use createDeskProduct */
export async function createCatalogProduct(
  session: SessionUser,
  input: Parameters<typeof createDeskProduct>[1],
  key: string | null,
) {
  return createDeskProduct(session, input, key);
}

export async function listUnits(plantIds: string[]) {
  const rows = await prisma.unitOfMeasure.findMany({
    where: { plantId: { in: plantIds }, isActive: true },
    orderBy: { name: "asc" },
  });
  // Same symbol is stored per plant for FK isolation; UI/dropdowns show one shared list.
  return dedupeUnitsBySymbol(rows);
}

export async function listAllCatalogProducts(options?: { q?: string; plantIds?: string[] }) {
  const q = options?.q?.trim();
  return prisma.product.findMany({
    where: {
      isActive: true,
      ...(options?.plantIds?.length ? { plantId: { in: options.plantIds } } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { sku: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: {
      category: {
        select: {
          id: true,
          name: true,
          code: true,
          parentId: true,
          parent: { select: { id: true, name: true, code: true, parent: { select: { code: true, name: true } } } },
        },
      },
      baseUnit: { select: { symbol: true } },
      plant: { select: { id: true, name: true } },
      _count: { select: { boms: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

/** One catalog row per SKU — avoids plant-level duplicates in the universal product list. */
export function dedupeProductsBySku<T extends { sku: string; createdAt?: Date }>(
  rows: T[],
  preferPlantIds?: string[],
): T[] {
  const preferred = new Set(preferPlantIds ?? []);
  const ranked = preferred.size
    ? [...rows].sort((a, b) => {
        const aPlant = "plant" in a && a.plant && typeof a.plant === "object" && "id" in a.plant
          ? String((a.plant as { id: string }).id)
          : "plantId" in a
            ? String((a as { plantId: string }).plantId)
            : "";
        const bPlant = "plant" in b && b.plant && typeof b.plant === "object" && "id" in b.plant
          ? String((b.plant as { id: string }).id)
          : "plantId" in b
            ? String((b as { plantId: string }).plantId)
            : "";
        const aPref = preferred.has(aPlant) ? 0 : 1;
        const bPref = preferred.has(bPlant) ? 0 : 1;
        return aPref - bPref;
      })
    : rows;

  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of ranked) {
    const key = row.sku.trim().toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

export async function listDistinctCatalogProducts(options?: {
  q?: string;
  preferPlantIds?: string[];
  plantIds?: string[];
}) {
  return dedupeProductsBySku(await listAllCatalogProducts(options), options?.preferPlantIds);
}

/**
 * Slim product list for grade/finish association pickers.
 * Avoids variants/category/_count joins used by the full products table.
 */
export async function listCatalogProductPickerOptions(options?: { preferPlantIds?: string[] }) {
  const rows = await prisma.product.findMany({
    where: {
      isActive: true,
      // Match desk operational scope — associations are plant-checked on write.
      ...(options?.preferPlantIds?.length ? { plantId: { in: options.preferPlantIds } } : {}),
    },
    select: {
      id: true,
      name: true,
      sku: true,
      plantId: true,
      createdAt: true,
      plant: { select: { id: true } },
    },
    orderBy: [{ name: "asc" }, { sku: "asc" }],
  });
  return dedupeProductsBySku(rows, options?.preferPlantIds).map((row) => ({
    id: row.id,
    name: row.name,
    sku: row.sku,
  }));
}

export async function listCatalogPlants(plantIds?: string[]) {
  return prisma.plant.findMany({
    where: {
      catalogProducts: { some: { isActive: true } },
      ...(plantIds?.length ? { id: { in: plantIds } } : {}),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

export async function listAllUnits() {
  return prisma.unitOfMeasure.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
  });
}

/** One row per symbol (KG, PCS, …) for dropdowns — avoids duplicate React keys across plants. */
export function dedupeUnitsBySymbol<T extends { symbol: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    const key = row.symbol.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

export async function listDistinctUnits() {
  return dedupeUnitsBySymbol(await listAllUnits());
}

export async function listCatalogProducts(plantIds: string[], options?: { q?: string }) {
  const q = options?.q?.trim();
  return prisma.product.findMany({
    where: {
      plantId: { in: plantIds },
      isActive: true,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { sku: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: {
      category: {
        select: {
          id: true,
          name: true,
          code: true,
          parentId: true,
          parent: { select: { id: true, name: true, code: true, parent: { select: { code: true, name: true } } } },
        },
      },
      baseUnit: { select: { symbol: true } },
      _count: { select: { boms: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

const catalogProductInclude = {
  category: {
    include: { parent: { select: { id: true, name: true, code: true, parent: { select: { code: true, name: true } } } } },
  },
  baseUnit: true,
} satisfies Prisma.ProductInclude;

async function withAllowedUoms<T extends { id: string; plantId: string }>(product: T) {
  const allowedUoms = await prisma.productUom.findMany({
    where: {
      productId: product.id,
      plantId: product.plantId,
      isActive: true,
      unit: { isActive: true },
    },
    include: { unit: { select: { id: true, symbol: true, name: true, unitType: true } } },
    orderBy: [{ isDefault: "desc" }, { unit: { symbol: "asc" } }],
  });
  return { ...product, allowedUoms };
}

/**
 * Resolve a catalog product for the universal product UI.
 * Prefers the requested id in the caller's plants; if the list linked a
 * cross-plant duplicate, falls back to the same SKU in an accessible plant,
 * then to the exact id (read-only fallback for plant.manage catalog).
 */
export async function getCatalogProduct(id: string, plantIds: string[]) {
  // Prefer the caller's plant row; fall back to exact id (may later twin-resolve by SKU).
  const [scoped, exact] = await Promise.all([
    plantIds.length
      ? prisma.product.findFirst({
          where: { id, plantId: { in: plantIds } },
          include: catalogProductInclude,
        })
      : Promise.resolve(null),
    prisma.product.findFirst({
      where: { id },
      include: catalogProductInclude,
    }),
  ]);
  if (scoped) return withAllowedUoms(scoped);
  if (!exact) return null;

  if (plantIds.length) {
    const twin = await prisma.product.findFirst({
      where: {
        plantId: { in: plantIds },
        sku: { equals: exact.sku, mode: "insensitive" },
        isActive: true,
      },
      include: catalogProductInclude,
      orderBy: { createdAt: "asc" },
    });
    if (twin) return withAllowedUoms(twin);
  }

  // Universal catalog: still open the requested row so edit/detail are not 404.
  return withAllowedUoms(exact);
}
