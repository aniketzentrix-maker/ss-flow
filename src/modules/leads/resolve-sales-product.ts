import type { Prisma } from "@prisma/client";
import { prisma } from "@/db";
import {
  flattenVariantSpecs,
  resolveExactPricedVariant,
  resolveProductFieldConfig,
} from "@/lib/domain/product-spec-fields";

type Tx = Prisma.TransactionClient | typeof prisma;

export type SalesProductCandidate = {
  id: string;
  name?: string;
  parentName?: string;
  parentProductId?: string | null;
  specs?: Record<string, unknown>;
};

function asSpecStrings(specs: Record<string, unknown> | null | undefined): Record<string, string> {
  if (!specs || typeof specs !== "object") return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(specs)) {
    if (value == null || typeof value === "object") continue;
    const text = String(value).trim();
    if (text) out[key] = text;
  }
  return out;
}

function specOverlapScore(candidate: Record<string, unknown> | undefined, wanted: Record<string, string>) {
  if (!candidate) return 0;
  let score = 0;
  for (const [key, value] of Object.entries(wanted)) {
    if (["ratePending", "categoryId", "variantDisplayName"].includes(key)) continue;
    const raw = candidate[key];
    if (raw == null || typeof raw === "object") continue;
    if (String(raw).trim().toLowerCase() === value.trim().toLowerCase()) score += 1;
  }
  return score;
}

/**
 * Pick a sales MaterialMaster id from an in-memory catalog list (convert UI).
 * Prefers explicit productId, then exact parent+specs match, then best overlap under parent.
 */
export function pickSalesProductIdFromCatalog(
  item: {
    productId?: string | null;
    parentProductId?: string | null;
    productName?: string | null;
    specifications?: Record<string, unknown> | null;
  },
  products: SalesProductCandidate[],
): string | null {
  if (item.productId && products.some((row) => row.id === item.productId)) {
    return item.productId;
  }
  const parentId = item.parentProductId?.trim();
  let underParent = parentId
    ? products.filter((row) => row.parentProductId === parentId)
    : [];

  // Fallback: match catalog rows whose parent/family name equals the lead line label
  // (covers materials missing a productVariant → parentProductId link).
  if (!underParent.length) {
    const label = String(item.productName ?? item.specifications?.productName ?? "")
      .trim()
      .toLowerCase();
    if (label) {
      underParent = products.filter((row) => {
        const parentName = (row.parentName ?? "").trim().toLowerCase();
        const name = (row.name ?? "").trim().toLowerCase();
        return parentName === label || name === label || name.startsWith(`${label} ·`);
      });
    }
  }

  if (!underParent.length) return null;
  if (underParent.length === 1) return underParent[0].id;

  const wanted = asSpecStrings(item.specifications);
  const asVariants = underParent.map((row) => ({
    id: row.id,
    materialMasterId: row.id,
    specs: row.specs ?? {},
  }));
  const exact = resolveExactPricedVariant(asVariants, wanted, null);
  if (exact.status === "exact" && exact.variant) {
    return exact.variant.materialMasterId ?? exact.variant.id;
  }

  let best = underParent[0];
  let bestScore = -1;
  for (const row of underParent) {
    const score = specOverlapScore(row.specs, wanted);
    if (score > bestScore) {
      best = row;
      bestScore = score;
    }
  }
  return best.id;
}

/**
 * Resolve an active sales-allowed MaterialMaster for a lead line.
 * Uses linked productId when valid; otherwise parent Product + specs.
 */
export async function resolveSalesMaterialId(
  tx: Tx,
  input: {
    plantId: string;
    productId?: string | null;
    parentProductId?: string | null;
    specifications?: Record<string, unknown> | null;
  },
): Promise<string | null> {
  if (input.productId) {
    const direct = await tx.materialMaster.findFirst({
      where: {
        id: input.productId,
        plantId: input.plantId,
        active: true,
        salesAllowed: true,
      },
      select: { id: true },
    });
    if (direct) return direct.id;
  }

  const parentId = input.parentProductId?.trim();
  if (!parentId) return null;

  const parent = await tx.product.findFirst({
    where: { id: parentId },
    select: { id: true, sku: true, name: true, category: { select: { code: true } } },
  });
  if (!parent) return null;

  const materials = await tx.materialMaster.findMany({
    where: {
      plantId: input.plantId,
      active: true,
      salesAllowed: true,
      OR: [
        { productVariant: { productId: parentId } },
        { code: parent.sku },
        { name: { equals: parent.name, mode: "insensitive" } },
      ],
    },
    select: {
      id: true,
      name: true,
      code: true,
      grade: true,
      thickness: true,
      width: true,
      length: true,
      diameter: true,
      productVariant: {
        select: {
          id: true,
          grade: true,
          finish: true,
          thicknessMm: true,
          widthMm: true,
          lengthMm: true,
          diameterMm: true,
          attributes: true,
          product: {
            select: {
              id: true,
              sku: true,
              name: true,
              category: { select: { code: true } },
            },
          },
        },
      },
    },
    take: 200,
  });
  if (!materials.length) return null;
  if (materials.length === 1) return materials[0].id;

  const wanted = asSpecStrings(input.specifications);
  const config = resolveProductFieldConfig(parent);
  const asVariants = materials.map((row) => {
    const variant = row.productVariant;
    const attrs =
      variant?.attributes && typeof variant.attributes === "object" && !Array.isArray(variant.attributes)
        ? (variant.attributes as Record<string, unknown>)
        : {};
    return {
      id: row.id,
      materialMasterId: row.id,
      specs: flattenVariantSpecs({
        grade: variant?.grade ?? row.grade,
        finish: variant?.finish ?? (attrs.finish as string | undefined),
        thicknessMm: variant?.thicknessMm?.toString() ?? row.thickness?.toString() ?? null,
        widthMm: variant?.widthMm?.toString() ?? row.width?.toString() ?? null,
        lengthMm: variant?.lengthMm?.toString() ?? row.length?.toString() ?? null,
        diameterMm: variant?.diameterMm?.toString() ?? row.diameter?.toString() ?? null,
        attributes: attrs,
      }),
    };
  });

  const exact = resolveExactPricedVariant(asVariants, wanted, config);
  if (exact.status === "exact" && exact.variant) {
    return exact.variant.materialMasterId ?? exact.variant.id;
  }

  let best = asVariants[0];
  let bestScore = -1;
  for (const row of asVariants) {
    const score = specOverlapScore(row.specs, wanted);
    if (score > bestScore) {
      best = row;
      bestScore = score;
    }
  }
  return best.materialMasterId ?? best.id;
}
