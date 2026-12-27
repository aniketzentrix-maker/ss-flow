import { lockLeadPricing } from "./quotations/pricing-guard";
import { leadScope } from "@/modules/leads/access";
import type { SessionUser } from "@/lib/auth/session";
import { plantIdsForSession } from "@/lib/access";
import { prisma } from "@/db";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { audit, runCommand } from "@/lib/inventory/post";
import { activePricingMatchKeys, buildNormalizedPricingFingerprint, flattenVariantSpecs, resolveProductFieldConfig } from "@/lib/domain/product-spec-fields";
import { allowAny } from "@/modules/shared/allow";
import { legacyCategoryFromProductType } from "@/lib/domain/master-entities";

const NON_PRICING_SPEC_KEYS = new Set([
  "ratePending",
  "variantDisplayName",
  "categoryId",
  "categoryName",
  "productId",
  "productName",
  "productSku",
  "productVariantId",
  "designFiles",
  "designReference",
  "_laserCosting",
]);

function formSpecsFromLeadItem(specifications: unknown): Record<string, string> {
  if (!specifications || typeof specifications !== "object" || Array.isArray(specifications)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(specifications as Record<string, unknown>)
      .filter(([key, value]) => {
        if (NON_PRICING_SPEC_KEYS.has(key)) return false;
        if (value == null || typeof value === "object") return false;
        return String(value).trim().length > 0;
      })
      .map(([key, value]) => [key, String(value).trim()]),
  );
}

export async function ensureLeadItemMaterialLink(
  session: SessionUser,
  input: {
    leadId: string;
    leadItemId: string;
    parentProductId: string;
    specifications?: unknown;
    unitRate: string;
    uom?: string | null;
  },
  key: string,
) {
  allowAny(session, "lead.manage", "lead.convert");
  const formSpecs = formSpecsFromLeadItem(input.specifications);
  const plantIds = await plantIdsForSession(session);

  const product = await prisma.product.findFirst({
    where: {
      id: input.parentProductId,
      isActive: true,
      plantId: { in: plantIds },
    },
    select: {
      id: true,
      name: true,
      sku: true,
      plantId: true,
      categoryId: true, productType: true, supplyMode: true, gstPercent: true,
      baseUnit: { select: { symbol: true } },
      variants: {
        where: { isActive: true },
        select: {
          id: true,
          displayName: true,
          materialMasterId: true,
          grade: true,
          finish: true,
          thicknessMm: true,
          widthMm: true,
          lengthMm: true,
          diameterMm: true,
          attributes: true,
          pricingFingerprint: true,
          unit: { select: { symbol: true } },
          materialMaster: { select: { id: true, active: true, salesAllowed: true } },
        },
      },
    },
  });
  if (!product) {
    throw new AppError(404, "NOT_FOUND", "Active parent product not found for lead item.");
  }

  const config = resolveProductFieldConfig(product);
  const pricingKeys = config
    ? activePricingMatchKeys(config, formSpecs)
    : Object.keys(formSpecs).sort();
  const fingerprint = buildNormalizedPricingFingerprint(formSpecs, pricingKeys, config);

  const existing = product.variants.find((variant) => {
    if (variant.pricingFingerprint && variant.pricingFingerprint === fingerprint) return true;
    const otherAttrs =
      variant.attributes && typeof variant.attributes === "object" && !Array.isArray(variant.attributes)
        ? (variant.attributes as Record<string, unknown>)
        : {};
    const otherSpecs = flattenVariantSpecs({
      grade: variant.grade,
      finish: variant.finish,
      thicknessMm: variant.thicknessMm?.toString() ?? null,
      widthMm: variant.widthMm?.toString() ?? null,
      lengthMm: variant.lengthMm?.toString() ?? null,
      diameterMm: variant.diameterMm?.toString() ?? null,
      attributes: otherAttrs,
    });
    return buildNormalizedPricingFingerprint(otherSpecs, pricingKeys, config) === fingerprint;
  });

  // Old leads can still point to a priced stock record. Never generate new options or catalog prices.
  return runCommand({ userId: session.userId, key, route: "lead.link-material", run: async tx => {
    await lockLeadPricing(tx, input.leadId);
    const item = await tx.leadItem.findFirst({
      where: { id: input.leadItemId, leadId: input.leadId, parentProductId: product.id,
        lead: leadScope(session, "manage") },
    });
    if (!item) throw new AppError(404, "NOT_FOUND", "Lead item not found.");
    if (item.productId) return { id: item.productId };
    const legacy = existing?.materialMaster?.active && existing.materialMaster.salesAllowed ? existing : null;
    const material = legacy?.materialMaster ?? await tx.materialMaster.upsert({
      where: { plantId_code: { plantId: product.plantId, code: product.sku } },
      update: {},
      create: {
        id: uuidv7(), plantId: product.plantId, code: product.sku, name: product.name,
        categoryId: product.categoryId, category: legacyCategoryFromProductType(product.productType === "semi_finished" || product.productType === "consumable" || product.productType === "raw_material" ? product.productType : "finished"),
        productType: product.productType, shape: "product", uom: product.baseUnit?.symbol || input.uom || "KG",
        taxRate: product.gstPercent, salesAllowed: true, purchaseAllowed: product.supplyMode !== "manufactured",
        manufacturingAllowed: product.supplyMode !== "purchased", active: true, batchTracking: true, specs: {},
      },
    });
    if (!material.active || !material.salesAllowed) throw new AppError(409, "INVALID_STATE", "Product is unavailable for sale.");
    await tx.leadItem.update({
      where: { id: item.id },
      data: { productId: material.id, productVariantId: legacy?.id ?? null,
        ...(!item.priceOffered && input.unitRate ? { priceOffered: input.unitRate } : {}) },
    });
    await audit(tx, { userId: session.userId, resourceId: item.id, resource: "lead_item",
      action: "lead.link-material", payload: { materialId: material.id } });
    return { id: material.id };
  } });
}
