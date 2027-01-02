import { notifyUsers } from "@/lib/inventory/post";
import { itemPricingVersion, lockLeadPricing } from "./quotations/pricing-guard";
import { leadScope, transferEvent } from "@/modules/leads/access";
import { isOpenLeadStatus } from "./follow-up";
import { parseSpecifications } from "@/modules/leads/parse-specifications";
import type { Prisma } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import type { SessionUser } from "@/lib/auth/session";
import { plantIdsForSession, primaryPlant } from "@/lib/access";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { audit, nextNumber, runCommand } from "@/lib/inventory/post";
import { createCustomerInTx } from "@/lib/masters";
import { allow } from "@/modules/shared/allow";
import { leadEmailSubject, notifyLeadByEmail, notifyLeadStatusEmail } from "@/modules/leads/lead-email";
import { addLeadActivity, recordLeadStatus } from "@/modules/leads/record";
import {
  assertNextFollowUpForStatus,
  firstContactMetrics,
  parseFollowUpAt,
} from "@/modules/leads/follow-up";
import {
  assertLeadTransition,
  leadCanConvert,
  leadCanVerify,
  leadRequiresLostReason,
  type LeadSource,
  type LeadStatus,
} from "@/modules/leads/status";
import {
  markQuotationAccepted,
  notifyLeadCreatorOfSeniorPriceChange,
  refreshLeadPricing,
  removeDraftProduct,
} from "@/modules/leads/quotations/commands";
import { quotationCanAcceptOnConvert } from "@/modules/leads/quotations/status";
import { formatLostReasonLegacyColumn } from "@/modules/leads/lost-reason";
import {
  addCalendarDays,
  resolveRepeatOrderFollowUpDays,
} from "@/modules/leads/repeat-order-follow-up";
import {
  extractDesignFileIds,
  flattenVariantSpecs,
  isProductComingSoon,
  RATE_AMBIGUOUS_MESSAGE,
  RATE_PENDING_MESSAGE,
  resolveExactPricedVariant,
  resolveProductFieldConfig,
} from "@/lib/domain/product-spec-fields";
import {
  extractLaserCostingFromSpecs,
  LASER_COSTING_SPEC_KEY,
  type LaserCostingPersistedState,
} from "@/lib/domain/laser-cut-costing";
import { isValidGstin, leadIdentityPatch } from "@/modules/leads/duplicates";
import {
  isCashCustomer,
  normalizeCustomerType,
} from "@/modules/customers/customer-type";
import { normalizeLeadOrderType } from "@/modules/leads/order-type";
import { resolveOrCreateCustomerForLead } from "@/modules/leads/resolve-customer";
import { normalizeLeadPriority } from "@/modules/leads/status";
import { normalizeProductGst } from "@/lib/domain/gst";
import { normalizeUom } from "@/lib/domain/uom";
import { hashPassword } from "@/lib/auth/password";
import { getAllowedUomsForProduct, validateProductUom } from "@/modules/uom/service";
import { draftPublishClearFields } from "@/modules/leads/draft-commands";
import { ensureLeadItemMaterialLink } from "@/modules/leads/apply-catalog-rate";
import { prisma } from "@/db";
import {
  calculateLeadItemWeightKg,
  requiresDimensionsForPieceWeight,
} from "@/modules/leads/estimate-item-weight";

type Tx = Prisma.TransactionClient;

function randomPortalPassword() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
  let password = "";
  for (let i = 0; i < 16; i++) {
    password += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return password;
}

async function leadForSession(tx: Tx, leadId: string, session: SessionUser) {
  const plantIds = await plantIdsForSession(session);
  if (!plantIds.length) throw new AppError(404, "NOT_FOUND", "Lead not found.");
  const lead = await tx.lead.findFirst({ where: { id: leadId, ...leadScope(session, "manage") } });
  if (!lead) throw new AppError(404, "NOT_FOUND", "Lead not found.");
  return lead;
}

export async function softDeleteLead(session: SessionUser, leadId: string, key: string | null) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "lead.delete",
    key,
    run: async (tx) => {
      const lead = await leadForSession(tx, leadId, session);
      const deletedAt = new Date();
      const changed = await tx.lead.updateMany({
        where: { id: leadId, plantId: lead.plantId, deletedAt: null },
        data: { deletedAt },
      });
      if (changed.count !== 1) throw new AppError(404, "NOT_FOUND", "Lead not found.");
      await audit(tx, { userId: session.userId, action: "lead.soft_delete", resource: "lead", resourceId: leadId });
      return { id: leadId, mode: "soft_deleted" as const };
    },
  });
}

export type LeadItemInput = {
  categoryId?: string;
  productId?: string;
  parentProductId?: string;
  productVariantId?: string;
  itemDescription?: string;
  quantity: string;
  unitId?: string;
  uom?: string;
  targetPrice?: string;
  marketPrice?: string;
  thickness?: string;
  grade?: string;
  size?: string;
  estimatedWeight?: string;
  priceOffered?: string;
  priceFinalised?: string;
  specifications?: Record<string, unknown>;
  notes?: string;
  mfgGrade?: string;
  gaugeThicknessMm?: string;
  weightPerPieceGrams?: string;
  finish?: string;
  sizeOrCapacity?: string;
  packing?: string;
  logoRequired?: boolean;
  artworkUrl?: string;
  pricingBasis?: string;
  inStock?: boolean;
  estimatedLeadTimeDays?: number;
  expectedDeliveryDate?: string;
  requiredDeliveryDate?: string;
  promisedDeliveryDate?: string;
};

function leadItemMfgData(line: LeadItemInput) {
  return {
    ...(line.mfgGrade?.trim() ? { mfgGrade: line.mfgGrade.trim() } : {}),
    ...(line.gaugeThicknessMm?.trim()
      ? { gaugeThicknessMm: new Decimal(line.gaugeThicknessMm) }
      : {}),
    ...(line.weightPerPieceGrams?.trim()
      ? { weightPerPieceGrams: new Decimal(line.weightPerPieceGrams) }
      : {}),
    ...(line.finish?.trim() ? { finish: line.finish.trim() } : {}),
    ...(line.sizeOrCapacity?.trim() ? { sizeOrCapacity: line.sizeOrCapacity.trim() } : {}),
    ...(line.packing?.trim() ? { packing: line.packing.trim() } : {}),
    logoRequired: Boolean(line.logoRequired),
    ...(line.artworkUrl?.trim() ? { artworkUrl: line.artworkUrl.trim() } : {}),
    ...(line.pricingBasis?.trim() ? { pricingBasis: line.pricingBasis.trim().toUpperCase() } : {}),
    ...(line.inStock != null ? { inStock: line.inStock } : {}),
    ...(line.estimatedLeadTimeDays != null ? { estimatedLeadTimeDays: line.estimatedLeadTimeDays } : {}),
  };
}

const variantSelectForLead = {
  id: true,
  productId: true,
  materialMasterId: true,
  displayName: true,
  attributes: true,
  grade: true,
  finish: true,
  thicknessMm: true,
  widthMm: true,
  lengthMm: true,
  diameterMm: true,
  product: {
    select: {
      categoryId: true,
      sku: true,
      name: true,
      category: { select: { code: true } },
    },
  },
} as const;

async function createLeadItems(tx: Tx, userId: string, leadId: string, plantId: string, items: LeadItemInput[]) {
  const variantIds = [...new Set(items.map((line) => line.productVariantId).filter((id): id is string => Boolean(id)))];
  const parentIds = [...new Set(items.map((line) => line.parentProductId).filter((id): id is string => Boolean(id)))];

  const [variants, parents] = await Promise.all([
    variantIds.length
      ? tx.productVariant.findMany({
          where: {
            id: { in: variantIds },
            plantId,
            isActive: true,
            product: { isActive: true },
          },
          select: variantSelectForLead,
        })
      : Promise.resolve([]),
    parentIds.length
      ? tx.product.findMany({
          where: { id: { in: parentIds }, plantId, isActive: true },
          select: { id: true, sku: true, name: true },
        })
      : Promise.resolve([]),
  ]);

  const directMaterials = await tx.materialMaster.findMany({
    where: { plantId, active: true, salesAllowed: true, code: { in: parents.map(parent => parent.sku) } },
    select: { id: true, code: true },
  });
  const materialByCode = new Map(directMaterials.map(row => [row.code, row.id]));
  const variantById = new Map(variants.map((row) => [row.id, row]));
  const parentById = new Map(parents.map((row) => [row.id, row]));
  const uomCache = new Map<string, { unitId: string; uom: string }>();
  const allowedUomsByParent = new Map<
    string,
    Awaited<ReturnType<typeof getAllowedUomsForProduct>>
  >();

  for (const line of items) {
    if (
      !line.productId &&
      !line.parentProductId &&
      !line.itemDescription?.trim() &&
      !line.thickness &&
      !line.grade &&
      !line.size
    ) {
      throw new AppError(400, "VALIDATION", "Each line needs a product, description, or specification.");
    }
    // Preserve nested objects before string-only spec rebuild strips arrays/objects.
    const incomingLaserCosting: LaserCostingPersistedState | null = extractLaserCostingFromSpecs(
      line.specifications as Record<string, unknown> | undefined,
    );
    const incomingDesignFileIds = extractDesignFileIds(
      line.specifications as Record<string, unknown> | undefined,
    );
    let parentProductId = line.parentProductId;
    if (parentProductId) {
      const parentProduct = parentById.get(parentProductId);
      if (!parentProduct) {
        throw new AppError(400, "VALIDATION", "This product is no longer available. Select an active product from the catalog.");
      }
      if (isProductComingSoon(parentById.get(parentProductId) ?? null)) {
        throw new AppError(400, "VALIDATION", "Semi Finish Utensils is coming soon and cannot be requested yet.");
      }
    }
    if (line.productVariantId) {
      const variant = variantById.get(line.productVariantId);
      if (!variant) {
        throw new AppError(400, "VALIDATION", "Choose an active variant that belongs to the selected parent product.");
      }
      if (
        !line.productId ||
        line.productId !== variant.materialMasterId ||
        (parentProductId && parentProductId !== variant.productId)
      ) {
        throw new AppError(400, "VALIDATION", "Choose an active variant that belongs to the selected parent product.");
      }
      if (isProductComingSoon(variant.product)) {
        throw new AppError(400, "VALIDATION", "Semi Finish Utensils is coming soon and cannot be requested yet.");
      }
      parentProductId = variant.productId;
      const variantSpecs = variant.attributes && typeof variant.attributes === "object" && !Array.isArray(variant.attributes) ? variant.attributes as Record<string, unknown> : {};
      const isManufacturedCircle =
        variant.product.category?.code === "MFG" &&
        (variant.product.sku.trim().toUpperCase() === "CIRCLE" ||
          variant.product.name.trim().toLowerCase() === "circle");
      const savedVariantSpecs = isManufacturedCircle
        ? Object.fromEntries(
            Object.entries(variantSpecs).filter(
              ([key]) => !/^edge(?:[_\s-]?type)?$/i.test(key),
            ),
          )
        : variantSpecs;
      const formSpecs: Record<string, string> = {};
      for (const [key, value] of Object.entries(line.specifications ?? {})) {
        if (value == null || typeof value === "object") continue;
        const text = String(value).trim();
        if (text) formSpecs[key] = text;
      }
      if (line.grade?.trim()) formSpecs.grade = line.grade.trim();
      if (line.thickness?.trim()) formSpecs.thickness = line.thickness.trim();

      const config = resolveProductFieldConfig(variant.product);
      const flatVariant = flattenVariantSpecs({
        grade: variant.grade,
        finish: variant.finish,
        thicknessMm: variant.thicknessMm?.toString() ?? null,
        widthMm: variant.widthMm?.toString() ?? null,
        lengthMm: variant.lengthMm?.toString() ?? null,
        diameterMm: variant.diameterMm?.toString() ?? null,
        attributes: savedVariantSpecs,
      });
      const match = resolveExactPricedVariant(
        [{ id: variant.id, materialMasterId: variant.materialMasterId, specs: flatVariant }],
        formSpecs,
        config,
      );
      if (match.status === "ambiguous") {
        throw new AppError(409, "DUPLICATE", RATE_AMBIGUOUS_MESSAGE);
      }
      if (match.status !== "exact" || match.variant?.id !== variant.id) {
        throw new AppError(400, "VALIDATION", RATE_PENDING_MESSAGE);
      }
      line.specifications = {
        ...savedVariantSpecs,
        grade: formSpecs.grade ?? variant.grade ?? savedVariantSpecs.grade,
        finish: formSpecs.finish ?? variant.finish ?? savedVariantSpecs.finish,
        thickness:
          formSpecs.thickness ??
          variant.thicknessMm?.toString() ??
          savedVariantSpecs.thickness,
        width: formSpecs.width ?? variant.widthMm?.toString() ?? savedVariantSpecs.width,
        length: formSpecs.length ?? variant.lengthMm?.toString() ?? savedVariantSpecs.length,
        diameter:
          formSpecs.diameter ?? variant.diameterMm?.toString() ?? savedVariantSpecs.diameter,
        ...formSpecs,
        variantDisplayName: variant.displayName ?? undefined,
        ...(incomingLaserCosting ? { [LASER_COSTING_SPEC_KEY]: incomingLaserCosting } : {}),
      };
    } else if (parentProductId) {
      // Price-pending lead items are allowed: store parent + specs without a catalog rate.
      const parent = parentById.get(parentProductId);
      const formSpecs: Record<string, string> = {};
      for (const [key, value] of Object.entries(line.specifications ?? {})) {
        if (value == null || typeof value === "object") continue;
        const text = String(value).trim();
        if (text) formSpecs[key] = text;
      }
      if (line.grade?.trim()) formSpecs.grade = line.grade.trim();
      if (line.thickness?.trim()) formSpecs.thickness = line.thickness.trim();
      if (line.finish?.trim()) formSpecs.finish = line.finish.trim();
      line.specifications = {
        ...formSpecs,
        ratePending: !line.priceOffered,
        ...(incomingLaserCosting ? { [LASER_COSTING_SPEC_KEY]: incomingLaserCosting } : {}),
      };
      if (!line.itemDescription?.trim() && parent?.name) {
        line.itemDescription = parent.name;
      }
      line.productId = parent ? materialByCode.get(parent.sku) : undefined;
      line.productVariantId = undefined;
      // Keep lead-entered rates so quotation can use them even without a catalog variant yet.
    }
    const specs = {
      ...(line.specifications ?? {}),
      ...(line.categoryId ? { categoryId: line.categoryId } : {}),
      ...(line.thickness ? { thickness: line.thickness } : {}),
      ...(line.grade ? { grade: line.grade } : {}),
      ...(line.size ? { size: line.size } : {}),
      // Re-attach after formSpecs rebuild skips arrays (designFileIds / designFiles).
      ...(incomingDesignFileIds.length > 0
        ? { designFileIds: incomingDesignFileIds }
        : {}),
    };
    let unitId = line.unitId ?? null;
    let uom = line.uom?.trim() || "PCS";
    if (parentProductId) {
      const cacheKey = `${parentProductId}:${unitId ?? ""}:${uom.toUpperCase()}`;
      const cached = uomCache.get(cacheKey);
      if (cached) {
        unitId = cached.unitId;
        uom = cached.uom;
      } else {
        let allowed = allowedUomsByParent.get(parentProductId);
        if (!allowed) {
          // Prefer plant-scoped product; fall back to validateProductUom for twin plants.
          try {
            allowed = await getAllowedUomsForProduct(parentProductId, plantId, tx);
            allowedUomsByParent.set(parentProductId, allowed);
          } catch {
            allowed = [];
          }
        }
        const symbol = uom.toUpperCase();
        const match =
          (unitId ? allowed.find((row) => row.id === unitId) : undefined) ||
          (symbol ? allowed.find((row) => row.symbol.toUpperCase() === symbol) : undefined);
        if (match) {
          unitId = match.id;
          uom = match.symbol;
          uomCache.set(cacheKey, { unitId, uom });
        } else {
          const validated = await validateProductUom(
            parentProductId,
            plantId,
            { unitId, uomSymbol: uom },
            tx,
          );
          unitId = validated.unit.id;
          uom = validated.unit.symbol;
          uomCache.set(cacheKey, { unitId, uom });
          if (validated.allowed?.length) {
            allowedUomsByParent.set(parentProductId, validated.allowed);
          }
        }
      }
    }
    const resolvedProduct = line.productVariantId
      ? variantById.get(line.productVariantId)?.product
      : parentProductId
        ? parentById.get(parentProductId)
        : null;
    const weightCalculation = calculateLeadItemWeightKg({
      configId: resolveProductFieldConfig(resolvedProduct)?.id ?? null,
      uom,
      quantity: line.quantity,
      specs: Object.fromEntries(
        Object.entries(specs)
          .filter(([, value]) => value == null || typeof value !== "object")
          .map(([key, value]) => [key, String(value ?? "")]),
      ),
    });
    if (
      weightCalculation.status === "incomplete" &&
      normalizeUom(uom) === "PCS" &&
      requiresDimensionsForPieceWeight(resolveProductFieldConfig(resolvedProduct)?.id ?? null)
    ) {
      throw new AppError(400, "VALIDATION", weightCalculation.message);
    }
    const createdItem = await tx.leadItem.create({
      data: {
        id: uuidv7(),
        leadId,
        productId: line.productId ?? null,
        parentProductId: parentProductId ?? null,
        productVariantId: line.productVariantId ?? null,
        itemDescription: line.itemDescription?.trim() || (line.productId ? null : "Requested material"),
        quantity: line.quantity,
        unitId,
        uom,
        targetPrice: line.targetPrice ?? null,
        marketPrice: line.marketPrice
          ? new Decimal(line.marketPrice)
          : line.targetPrice
            ? new Decimal(line.targetPrice)
            : null,
        priceOffered: line.priceOffered ? new Decimal(line.priceOffered) : null,
        priceFinalised: line.priceFinalised ? new Decimal(line.priceFinalised) : null,
        estimatedWeight:
          weightCalculation.status === "calculated"
            ? new Decimal(weightCalculation.totalWeightKg)
            : null,
        ...leadItemMfgData(line),
        requiredDeliveryDate: line.requiredDeliveryDate?.trim()
          ? new Date(line.requiredDeliveryDate.trim())
          : null,
        promisedDeliveryDate: line.promisedDeliveryDate?.trim()
          ? new Date(line.promisedDeliveryDate.trim())
          : null,
        // Keep expectedDeliveryDate in sync with required for quotations / legacy UI.
        expectedDeliveryDate: (line.requiredDeliveryDate?.trim() || line.expectedDeliveryDate?.trim())
          ? new Date((line.requiredDeliveryDate?.trim() || line.expectedDeliveryDate!.trim()))
          : null,
        specifications: specs as object,
        notes: line.notes ?? null,
      },
    });

    if (incomingDesignFileIds.length > 0) {
      await tx.leadDesignFile.updateMany({
        where: { id: { in: incomingDesignFileIds }, plantId, uploadedById: userId, leadItemId: null },
        data: { leadItemId: createdItem.id },
      });
    }
  }
}

export async function createLeadManual(
  session: SessionUser,
  input: {
    directOrder?: boolean;
    queryDate?: string;
    queryTime?: string;
    contactPerson?: string;
    contactDesignation?: string;
    address?: string;
    customerName: string;
    email?: string;
    phone?: string;
    alternatePhone?: string;
    companyName?: string;
    customerId?: string;
    source: LeadSource;
    priority?: string;
    assigneeId?: string;
    nextFollowUpAt?: string;
    notes?: string;
    requiredDeliveryDate?: string;
    promisedDeliveryDate?: string;
    attendedById?: string;
    result?: string;
    resultReason?: string;
    officeRemarks?: string;
    customerType?: string;
    advancePayment?: string;
    gstin?: string;
    orderType?: string;
    items: LeadItemInput[];
    /** Promote an autosaved DRAFT lead instead of creating a second record. */
    draftId?: string;
  },
  key: string | null,
) {
  allow(session, "lead.manage");
  const plantId = primaryPlant(session);
  if (input.directOrder) {
    allow(session, "lead.direct_order");
    allow(session, "lead.convert");
    if (input.result !== "SUCCESS" || !input.email?.trim()) {
      throw new AppError(400, "VALIDATION", "Select Success and enter a valid customer email.");
    }
  }
  // Hash outside the command transaction — bcrypt must not hold a DB connection open.
  const needsPortalUser = !input.customerId && Boolean(input.email?.trim());
  const portalPasswordHash = needsPortalUser
    ? await hashPassword(randomPortalPassword())
    : undefined;
  return runCommand({
    userId: session.userId,
    route: "lead.create",
    key,
    run: async (tx) => {
      if (input.attendedById) {
        const emp = await tx.employee.findFirst({ where: { id: input.attendedById, plantId } });
        if (!emp) throw new AppError(400, "VALIDATION", "Attended by employee not found.");
      }
      if (input.result === "FAILURE" && !input.resultReason?.trim()) {
        throw new AppError(400, "VALIDATION", "Provide a reason for unsuccessful query.");
      }
      if (!isValidGstin(input.gstin)) {
        throw new AppError(400, "VALIDATION", "Enter a valid 15-character GSTIN.");
      }

      let draft:
        | {
            id: string;
            leadNumber: string;
            createdById: string | null;
          }
        | null = null;
      if (input.draftId) {
        draft = await tx.lead.findFirst({
          where: {
            id: input.draftId,
            plantId,
            deletedAt: null,
            status: "DRAFT",
          },
          select: { id: true, leadNumber: true, createdById: true },
        });
        if (!draft) throw new AppError(404, "NOT_FOUND", "Draft lead not found.");
        if (draft.createdById !== session.userId) {
          throw new AppError(403, "FORBIDDEN", "You can only submit your own draft leads.");
        }
      }

      // Same customer may have many leads / sales orders — no duplicate soft-block on create.
      const customerName = input.contactPerson?.trim() || input.customerName.trim();
      const phone = input.phone?.trim() || "";
      const customerType = normalizeCustomerType(input.customerType);
      const advancePayment = isCashCustomer(customerType)
        ? input.advancePayment?.trim() || "0"
        : "0";
      const customerId = await resolveOrCreateCustomerForLead(
        tx,
        plantId,
        {
          customerId: input.customerId,
          name: input.companyName?.trim() || customerName,
          phone,
          email: input.email,
          customerType,
          defaultAdvanceAmount: advancePayment,
          portalPasswordHash,
        },
        session.userId,
      );
      const itemRequiredDates = input.items
        .map((line) => line.requiredDeliveryDate?.trim())
        .filter((value): value is string => Boolean(value))
        .sort();
      const itemPromisedDates = input.items
        .map((line) => line.promisedDeliveryDate?.trim())
        .filter((value): value is string => Boolean(value))
        .sort();
      // Lead-level dates = earliest per-product dates (used on convert / summary).
      const requiredDeliveryDate =
        input.requiredDeliveryDate?.trim() || itemRequiredDates[0] || undefined;
      const promisedDeliveryDate =
        input.promisedDeliveryDate?.trim() || itemPromisedDates[0] || undefined;
      const priority = normalizeLeadPriority(input.priority);
      const now = new Date();
      const headerData = {
        customerName,
        email: input.email?.trim() || null,
        ...leadIdentityPatch({
          phone,
          email: input.email,
          gstin: input.gstin,
        }),
        companyName: input.companyName?.trim() || null,
        customerId,
        source: input.source,
        orderType: normalizeLeadOrderType(input.orderType),
        status: "NEW" as const,
        priority,
        assigneeId: session.employeeId,
        nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt) : null,
        notes: input.notes ?? null,
        queryDate: input.queryDate ? new Date(input.queryDate) : null,
        queryTime: (() => {
          if (!input.queryTime) return null;
          const parsed = new Date(
            input.queryTime.includes("T") ? input.queryTime : `${input.queryDate ?? ""}T${input.queryTime}`,
          );
          return Number.isNaN(parsed.getTime()) ? null : parsed;
        })(),
        contactPerson: input.contactPerson?.trim() || null,
        contactDesignation: input.contactDesignation?.trim() || null,
        alternatePhone: input.alternatePhone?.trim() || null,
        address: input.address?.trim() || null,
        attendedById: input.attendedById ?? null,
        officeRemarks: input.officeRemarks ?? null,
        customerType,
        advancePayment,
        requiredDeliveryDate: requiredDeliveryDate ? new Date(requiredDeliveryDate) : null,
        promisedDeliveryDate: promisedDeliveryDate ? new Date(promisedDeliveryDate) : null,
        result: input.result ?? "PENDING",
        resultReason: input.resultReason?.trim() || null,
        lastActivityAt: now,
        ...draftPublishClearFields(),
      };

      let id: string;
      let leadNumber: string;
      if (draft) {
        id = draft.id;
        leadNumber = draft.leadNumber;
        const published = await tx.lead.updateMany({
          where: { id, plantId, createdById: session.userId, deletedAt: null, status: "DRAFT" },
          data: headerData,
        });
        if (!published.count) throw new AppError(409, "CONFLICT", "Draft is no longer active.");
        await tx.leadItem.deleteMany({ where: { leadId: id } });
        await createLeadItems(tx, session.userId, id, plantId, input.items);
        await recordLeadStatus(tx, id, session.userId, "DRAFT", "NEW", "Draft submitted as new lead", {
          skipLeadUpdate: true,
        });
        await addLeadActivity(tx, {
          leadId: id,
          userId: session.userId,
          activityType: "created",
          description: `Draft promoted to new lead (${input.source}).`,
          nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt) : null,
          skipLeadUpdate: true,
        });
      } else {
        leadNumber = await nextNumber(tx, plantId, "LD");
        id = uuidv7();
        await tx.lead.create({
          data: {
            id,
            plantId,
            leadNumber,
            createdById: session.userId,
            ...headerData,
          },
        });
        await createLeadItems(tx, session.userId, id, plantId, input.items);
        // Lead row already has status/lastActivityAt/nextFollowUpAt from create.
        await recordLeadStatus(tx, id, session.userId, null, "NEW", "Lead created", {
          skipLeadUpdate: true,
        });
        await addLeadActivity(tx, {
          leadId: id,
          userId: session.userId,
          activityType: "created",
          description: `Lead created (${input.source}).`,
          nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt) : null,
          skipLeadUpdate: true,
        });
      }
      await audit(tx, { userId: session.userId, action: "lead.create", resource: "lead", resourceId: id });
      return { id, leadNumber, ...(input.directOrder ? { directEmail: input.email!.trim() } : {}) };
    },
  });
}

export async function changeLeadStatus(
  session: SessionUser,
  leadId: string,
  input: {
    status: LeadStatus;
    reason?: string;
    lostReasonCode?: string;
    lostReasonNote?: string;
    competitorName?: string;
    competitorRate?: string;
    customerTargetRate?: string;
    nextFollowUpAt?: string;
  },
  key: string | null,
  notifyCustomer = true,
) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "lead.status",
    key,
    run: async (tx) => {
      const lead = await leadForSession(tx, leadId, session);
      if (lead.status === "CONVERTED") throw new AppError(409, "INVALID_STATE", "Converted leads cannot change status.");
      if (input.status === "VERIFIED" || input.status === "CONVERTED") {
        throw new AppError(409, "INVALID_STATE", "Use the dedicated verification or conversion action for this status.");
      }
      const lostNote = (input.lostReasonNote ?? input.reason ?? "").trim();
      if (leadRequiresLostReason(input.status) && !input.lostReasonCode?.trim()) {
        throw new AppError(400, "VALIDATION", "Select a structured reason for lost/rejected leads.");
      }
      if (
        leadRequiresLostReason(input.status) &&
        input.lostReasonCode?.trim().toUpperCase() === "OTHER" &&
        !lostNote
      ) {
        throw new AppError(400, "VALIDATION", "Provide details when reason is Other.");
      }
      const followUpAt = parseFollowUpAt(input.nextFollowUpAt);
      try {
        assertNextFollowUpForStatus(input.status, followUpAt);
      } catch {
        throw new AppError(
          400,
          "VALIDATION",
          "Set next follow-up date/time when moving to Contacted, Follow-up, Quotation sent, or Negotiation.",
        );
      }
      const sameStatus = lead.status === input.status;
      if (!sameStatus) {
        const transitionCtx = { orderType: lead.orderType };
        try {
          assertLeadTransition(lead.status, input.status, transitionCtx);
        } catch (error) {
          const message =
            error instanceof Error && error.message.includes("CUSTOM_REQUIRED")
              ? "Sample approval is only available for custom-order leads."
              : `Cannot move from ${lead.status} to ${input.status}.`;
          throw new AppError(409, "INVALID_TRANSITION", message);
        }
      } else if (!followUpAt && !input.lostReasonNote?.trim() && !input.reason?.trim()) {
        return { id: leadId, status: input.status };
      }
      const now = new Date();
      const lostCode = input.lostReasonCode?.trim().toUpperCase();
      const negotiationRates =
        input.status === "NEGOTIATION" || lead.status === "NEGOTIATION"
          ? {
              ...(input.competitorName !== undefined
                ? { competitorName: input.competitorName.trim() || null }
                : {}),
              ...(input.competitorRate !== undefined
                ? {
                    competitorRate: input.competitorRate.trim()
                      ? new Decimal(input.competitorRate.trim())
                      : null,
                  }
                : {}),
              ...(input.customerTargetRate !== undefined
                ? {
                    customerTargetRate: input.customerTargetRate.trim()
                      ? new Decimal(input.customerTargetRate.trim())
                      : null,
                  }
                : {}),
            }
          : {};
      const changed = await tx.lead.updateMany({
        where: { id: leadId, status: lead.status, salesOrderId: null },
        data: {
          status: input.status,
          lastActivityAt: now,
          ...(followUpAt ? { nextFollowUpAt: followUpAt } : {}),
          ...(!sameStatus ? firstContactMetrics(lead, input.status, now) : {}),
          ...negotiationRates,
          ...(leadRequiresLostReason(input.status) && lostCode
            ? {
                lostReasonCode: lostCode,
                lostReasonNote: lostNote || null,
                lostReason: formatLostReasonLegacyColumn(lostCode, lostNote),
                ...(input.status === "LOST"
                  ? {
                      ...(input.competitorName !== undefined
                        ? { competitorName: input.competitorName.trim() || null }
                        : {}),
                      ...(input.competitorRate !== undefined
                        ? {
                            competitorRate: input.competitorRate.trim()
                              ? new Decimal(input.competitorRate.trim())
                              : null,
                          }
                        : {}),
                    }
                  : {}),
              }
            : {}),
        },
      });
      if (changed.count !== 1) {
        throw new AppError(409, "INVALID_STATE", "The lead changed while you were updating it. Refresh and try again.");
      }
      const historyReason = lostCode
        ? formatLostReasonLegacyColumn(lostCode, lostNote)
        : input.reason?.trim() || lostNote || undefined;
      if (!sameStatus) {
        await recordLeadStatus(tx, leadId, session.userId, lead.status, input.status, historyReason, {
          skipLeadUpdate: true,
        });
      }
      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: sameStatus ? "follow_up" : "status",
        description: sameStatus
          ? `Follow-up updated${followUpAt ? ` · next ${followUpAt.toISOString()}` : ""}${historyReason ? `: ${historyReason}` : ""}`
          : `Status → ${input.status}${historyReason ? `: ${historyReason}` : ""}`,
        nextFollowUpAt: followUpAt,
        skipLeadUpdate: true,
      });
      return {
        id: leadId,
        status: input.status,
        emailLead: sameStatus
          ? null
          : {
              id: lead.id,
              plantId: lead.plantId,
              leadNumber: lead.leadNumber,
              customerName: lead.customerName,
              email: lead.email,
            },
      };
    },
  }).then(async (result) => {
    if (notifyCustomer && result.emailLead?.email) {
      await notifyLeadStatusEmail(result.emailLead, result.status as LeadStatus);
    }
    return { id: result.id, status: result.status };
  });
}

export async function updateLeadNegotiation(
  session: SessionUser,
  leadId: string,
  input: { competitorName?: string; competitorRate?: string; customerTargetRate?: string },
  key: string | null,
) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "lead.negotiation",
    key,
    run: async (tx) => {
      const lead = await leadForSession(tx, leadId, session);
      if (!["NEGOTIATION", "QUOTATION_SENT"].includes(lead.status)) {
        throw new AppError(
          409,
          "INVALID_STATE",
          "Competitor intelligence can only be updated during quotation or negotiation.",
        );
      }
      await tx.lead.update({
        where: { id: leadId },
        data: {
          competitorName: input.competitorName?.trim() || null,
          competitorRate: input.competitorRate?.trim()
            ? new Decimal(input.competitorRate.trim())
            : null,
          customerTargetRate: input.customerTargetRate?.trim()
            ? new Decimal(input.customerTargetRate.trim())
            : null,
          lastActivityAt: new Date(),
        },
      });
      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: "negotiation",
        description: "Updated competitor / target rate intelligence.",
      });
      return { id: leadId };
    },
  });
}

export async function verifyLead(
  session: SessionUser,
  leadId: string,
  input: {
    checks: {
      quantityConfirmed: true;
    };
    verificationNotes?: string;
  },
  key: string | null,
) {
  allow(session, "lead.verify");
  return runCommand({
    userId: session.userId,
    route: "lead.verify",
    key,
    run: async (tx) => {
      const lead = await leadForSession(tx, leadId, session);
      if (!leadCanVerify(lead.status)) {
        throw new AppError(409, "INVALID_STATE", "Lead is not ready for verification.");
      }
      if (!input.checks.quantityConfirmed) {
        throw new AppError(400, "VALIDATION", "Confirm quantity and UOM before qualifying the lead.");
      }
      const metadata = await tx.lead.updateMany({
        where: { id: leadId, status: lead.status, salesOrderId: null },
        data: {
          status: "VERIFIED",
          verificationNotes: input.verificationNotes?.trim() || null,
          verifiedById: session.userId,
          verifiedAt: new Date(),
          lastActivityAt: new Date(),
        },
      });
      if (metadata.count !== 1) {
        throw new AppError(409, "INVALID_STATE", "The lead changed while you were verifying it. Refresh and try again.");
      }
      await recordLeadStatus(
        tx,
        leadId,
        session.userId,
        lead.status,
        "VERIFIED",
        "Verification checks completed",
        { skipLeadUpdate: true },
      );
      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: "verification",
        description: input.verificationNotes?.trim() || "Customer, requested items, quantity, and requirement confirmed.",
        skipLeadUpdate: true,
      });
      return {
        id: leadId,
        status: "VERIFIED" as const,
        emailLead: {
          id: lead.id,
          plantId: lead.plantId,
          leadNumber: lead.leadNumber,
          customerName: lead.customerName,
          email: lead.email,
        },
      };
    },
  }).then(async (result) => {
    if (result.emailLead?.email) {
      await notifyLeadStatusEmail(result.emailLead, result.status);
    }
    return { id: result.id, status: result.status };
  });
}

export async function convertLeadToSalesOrder(
  session: SessionUser,
  leadId: string,
  input: {
    promisedDate?: string;
    expectedDispatchDate?: string;
    poNumber?: string;
    poAttachmentUrl?: string;
    advanceAmount?: string;
    quotationId?: string;
    lines: {
      leadItemId: string;
      productId?: string;
      unitPrice?: string;
      inStock?: boolean;
      estimatedLeadTimeDays?: number;
    }[];
  },
  key: string | null,
) {
  allow(session, "lead.convert");

  // Free-spec lead lines (parent + specs + rate, no MaterialMaster yet) must be linked before
  // SalesOrderItem.productId is written — do this outside the convert tx.
  const leadForEnsure = await prisma.lead.findFirst({
    where: { id: leadId, ...leadScope(session, "manage") },
    select: {
      items: {
        select: {
          id: true,
          productId: true,
          parentProductId: true,
          uom: true,
          specifications: true,
          priceOffered: true,
          targetPrice: true,
          marketPrice: true,
          itemDescription: true,
        },
      },
    },
  });
  if (!leadForEnsure) throw new AppError(404, "NOT_FOUND", "Lead not found.");

  const lineById = new Map(input.lines.map((line) => [line.leadItemId, line]));
  const unmet = leadForEnsure.items.filter((item) => {
    const selection = lineById.get(item.id);
    return !(selection?.productId?.trim() || item.productId) && Boolean(item.parentProductId);
  });
  if (unmet.length) {
    await Promise.all(
      unmet.map((item, index) => {
        const rate =
          item.priceOffered?.toString()?.trim() ||
          item.targetPrice?.toString()?.trim() ||
          item.marketPrice?.toString()?.trim() ||
          lineById.get(item.id)?.unitPrice?.trim() ||
          "";
        if (!rate || !(Number(rate) > 0)) {
          throw new AppError(
            400,
            "VALIDATION",
            `Add a positive unit price for "${item.itemDescription || "requested material"}" before creating the sales order.`,
          );
        }
        return ensureLeadItemMaterialLink(
          session,
          {
            leadId,
            leadItemId: item.id,
            parentProductId: item.parentProductId!,
            specifications: item.specifications,
            unitRate: rate,
            uom: item.uom,
          },
          key ? `${key}:ensure:${item.id}` : `convert-ensure:${leadId}:${item.id}:${index}`,
        );
      }),
    );
    const linked = await prisma.leadItem.findMany({
      where: { leadId, id: { in: unmet.map((row) => row.id) } },
      select: { id: true, productId: true },
    });
    const linkedById = new Map(linked.map((row) => [row.id, row.productId]));
    input = {
      ...input,
      lines: input.lines.map((line) => ({
        ...line,
        productId: line.productId || linkedById.get(line.leadItemId) || undefined,
      })),
    };
  }

  return runCommand({
    userId: session.userId,
    route: "lead.convert",
    key,
    run: async (tx) => {
      await lockLeadPricing(tx, leadId);
      const lead = await tx.lead.findFirst({
        where: { id: leadId, ...leadScope(session, "manage") },
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  code: true,
                  taxRate: true,
                  salesUom: true,
                  uom: true,
                },
              },
            },
          },
          customer: { select: { id: true, name: true, phone: true, repeatOrderFollowUpDays: true } },
          salesOrder: { select: { id: true, number: true } },
        },
      });
      if (!lead) throw new AppError(404, "NOT_FOUND", "Lead not found.");
      const plantId = lead.plantId;
      if (lead.salesOrderId && lead.salesOrder) {
        return {
          leadId,
          salesOrderId: lead.salesOrder.id,
          number: lead.salesOrder.number,
          plantId,
          leadNumber: lead.leadNumber,
          customerName: lead.customerName,
          email: null,
        };
      }
      if (!leadCanConvert(lead.status)) {
        throw new AppError(
          409,
          "INVALID_STATE",
          "Lead must be qualified, quotation sent, or in negotiation before conversion.",
        );
      }
      if (!lead.items.length) throw new AppError(400, "VALIDATION", "This lead has no requested items to convert.");
      if (input.lines.length !== lead.items.length || new Set(input.lines.map((line) => line.leadItemId)).size !== lead.items.length) {
        throw new AppError(400, "VALIDATION", "Review every requested lead item before creating the sales order.");
      }

      if (!input.quotationId?.trim()) {
        throw new AppError(
          400,
          "VALIDATION",
          "Select an approved, sent quotation before creating the sales order.",
        );
      }
      const quote = await tx.quotation.findFirst({
        where: { id: input.quotationId.trim(), leadId, plantId },
        include: { items: true },
      });
      if (!quote) throw new AppError(404, "NOT_FOUND", "Selected quotation was not found.");
      if (!quotationCanAcceptOnConvert(quote.status)) {
        throw new AppError(409, "INVALID_STATE", "Quotation must be sent (or already accepted) to convert.");
      }
      if (!quote.approvedAt) {
        throw new AppError(
          409,
          "APPROVAL_REQUIRED",
          "Quotation pricing was not approved before it was sent. Revise and re-approve, or contact admin.",
        );
      }
      const quotedLeadItemIds = new Set(
        quote.items.map((row) => row.leadItemId).filter((id): id is string => Boolean(id)),
      );
      const missingItems = lead.items.filter((item) => !quotedLeadItemIds.has(item.id));
      if (missingItems.length) {
        throw new AppError(
          400,
          "VALIDATION",
          "The quotation must include every requested lead item before conversion.",
        );
      }
      const acceptedQuotationId = quote.id;
      const quotationItemsByLeadItem = new Map(
        quote.items
          .filter((row) => row.leadItemId)
          .map((row) => [
            row.leadItemId!,
            {
              productId: row.productId,
              rate: row.rate.toString(),
              pricingBasis: row.pricingBasis,
              gstPercent: row.gstPercent?.toString() ?? null,
            },
          ]),
      );

      const resolvedProductIds = [
        ...new Set(
          lead.items
            .map((item) => {
              const selection = input.lines.find((line) => line.leadItemId === item.id);
              const quoted = quotationItemsByLeadItem.get(item.id);
              return selection?.productId ?? quoted?.productId ?? item.productId ?? null;
            })
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      const products = resolvedProductIds.length
        ? await tx.materialMaster.findMany({
            where: {
              id: { in: resolvedProductIds },
              plantId,
              active: true,
              salesAllowed: true,
            },
            select: {
              id: true,
              taxRate: true,
              salesUom: true,
              uom: true,
            },
          })
        : [];
      const productById = new Map(products.map((row) => [row.id, row]));

      const orderLines = [];
      for (const item of lead.items) {
        const selection = input.lines.find((line) => line.leadItemId === item.id);
        const quoted = quotationItemsByLeadItem.get(item.id);
        const productId = selection?.productId ?? quoted?.productId ?? item.productId;
        if (!productId) throw new AppError(400, "VALIDATION", `Select a sales product for ${item.itemDescription || "each requested item"}.`);
        const product = productById.get(productId);
        if (!product) throw new AppError(400, "VALIDATION", "Select an active sales product for every requested item.");
        const specifications = item.specifications && typeof item.specifications === "object" && !Array.isArray(item.specifications)
          ? item.specifications as Record<string, unknown>
          : {};
        const inStock = selection?.inStock ?? item.inStock ?? null;
        const leadTimeDays = selection?.estimatedLeadTimeDays ?? item.estimatedLeadTimeDays ?? null;
        if (inStock != null || leadTimeDays != null) {
          await tx.leadItem.update({
            where: { id: item.id },
            data: {
              ...(inStock != null ? { inStock } : {}),
              ...(leadTimeDays != null ? { estimatedLeadTimeDays: leadTimeDays } : {}),
            },
          });
        }
        const quotedRate = quoted?.rate;
        if (!quotedRate) {
          throw new AppError(
            400,
            "VALIDATION",
            `Missing approved offer rate on quotation for ${item.itemDescription || "a requested item"}.`,
          );
        }
        if (selection?.unitPrice?.trim() && selection.unitPrice.trim() !== quotedRate) {
          throw new AppError(
            400,
            "VALIDATION",
            "Unit price must match the approved quotation; change the quote instead.",
          );
        }
        const taxPct = normalizeProductGst(
          quoted?.gstPercent ?? product.taxRate?.toString() ?? "18",
        );
        orderLines.push({
          productId: product.id,
          qtyOrdered: item.quantity.toString(),
          unitPrice: quotedRate,
          taxPct,
          uom: item.uom || product.salesUom || product.uom,
          specs: {
            ...specifications,
            ...(item.itemDescription ? { leadItemDescription: item.itemDescription } : {}),
            ...(item.estimatedWeight ? { estimatedWeight: item.estimatedWeight.toString() } : {}),
            ...(item.notes ? { leadItemNotes: item.notes } : {}),
            ...(item.mfgGrade ? { mfgGrade: item.mfgGrade } : {}),
            ...(quoted?.pricingBasis ? { pricingBasis: quoted.pricingBasis } : {}),
            ...(item.pricingBasis ? { pricingBasis: item.pricingBasis } : {}),
            ...(acceptedQuotationId ? { quotationId: acceptedQuotationId } : {}),
            ...(inStock != null ? { inStock } : {}),
            ...(leadTimeDays != null ? { estimatedLeadTimeDays: leadTimeDays } : {}),
            leadItemId: item.id,
            leadId: lead.id,
            leadNumber: lead.leadNumber,
            parentProductId: item.parentProductId,
            productVariantId: item.productVariantId,
          },
        });
      }

      const orderId = uuidv7();
      const claimed = await tx.lead.updateMany({
        where: { id: leadId, plantId, status: lead.status, salesOrderId: null, deletedAt: null },
        data: { convertedAt: new Date(), convertedById: session.userId, status: "CONVERTED" },
      });
      if (claimed.count !== 1) {
        const existing = await tx.lead.findUnique({ where: { id: leadId }, include: { salesOrder: true } });
        if (existing?.salesOrder) {
          return {
            leadId,
            salesOrderId: existing.salesOrder.id,
            number: existing.salesOrder.number,
            plantId,
            leadNumber: lead.leadNumber,
            customerName: lead.customerName,
            email: null,
          };
        }
        throw new AppError(409, "INVALID_STATE", "The lead changed while the order was being created. Refresh and try again.");
      }

      let customerId = lead.customerId;
      if (!customerId) {
        const customer = await tx.customer.findFirst({
          where: { plantId, OR: [
            { phone: { equals: lead.phone, mode: "insensitive" } },
            { name: { equals: lead.companyName || lead.customerName, mode: "insensitive" } },
          ] },
        });
        const resolved = customer ?? await createCustomerInTx(tx, plantId, { name: lead.companyName || lead.customerName, phone: lead.phone }, session.userId);
        customerId = resolved.id;
        await tx.lead.update({ where: { id: leadId }, data: { customerId } });
      }

      const number = await nextNumber(tx, plantId, "SO");
      await tx.salesOrder.create({
        data: {
          id: orderId,
          plantId,
          customerId,
          number,
          status: "draft",
          priority: lead.priority,
          requiredDeliveryDate: lead.requiredDeliveryDate,
          promisedDate: input.promisedDate
            ? new Date(input.promisedDate)
            : (lead.promisedDeliveryDate ?? null),
          expectedDispatchDate: input.expectedDispatchDate
            ? new Date(input.expectedDispatchDate)
            : null,
          poNumber: input.poNumber?.trim() || null,
          poAttachmentUrl: input.poAttachmentUrl?.trim() || null,
          advanceAmount: input.advanceAmount?.trim()
            ? new Decimal(input.advanceAmount.trim())
            : isCashCustomer(lead.customerType) && Number(lead.advancePayment) > 0
              ? lead.advancePayment
              : null,
          quotationId: acceptedQuotationId,
          deliveryAddress: lead.address?.trim() || null,
          notes: [lead.notes, lead.officeRemarks].filter(Boolean).join("\n\n") || null,
          items: {
            create: orderLines.map((line) => ({
              id: uuidv7(),
              productId: line.productId,
              qtyOrdered: line.qtyOrdered,
              unitPrice: line.unitPrice,
              taxPct: line.taxPct,
              discountPct: "0",
              uom: line.uom,
              specs: line.specs as object,
            })),
          },
        },
      });
      await tx.lead.update({ where: { id: leadId }, data: { salesOrderId: orderId, customerId } });
      await tx.salesOrderStatusEvent.create({
        data: {
          id: uuidv7(),
          orderId,
          fromStatus: null,
          toStatus: "draft",
          remarks: `Created from lead ${lead.leadNumber}`,
          userId: session.userId,
        },
      });

      if (acceptedQuotationId) {
        await markQuotationAccepted(tx, acceptedQuotationId, session.userId);
      }

      await recordLeadStatus(
        tx,
        leadId,
        session.userId,
        lead.status,
        "CONVERTED",
        `Sales order ${number}`,
        { skipLeadUpdate: true },
      );
      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: "conversion",
        description: `Converted to sales order ${number}.`,
        skipLeadUpdate: true,
      });

      const repeatDays = resolveRepeatOrderFollowUpDays({
        leadDays: lead.repeatOrderFollowUpDays,
        customerDays: lead.customer?.repeatOrderFollowUpDays ?? null,
      });
      const repeatAt = addCalendarDays(new Date(), repeatDays);
      await tx.lead.update({
        where: { id: leadId },
        data: {
          repeatOrderFollowUpDays: repeatDays,
          repeatOrderFollowUpAt: repeatAt,
          lastActivityAt: new Date(),
          nextFollowUpAt: repeatAt,
        },
      });
      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: "repeat_order_follow_up",
        description: `Repeat order follow-up scheduled in ${repeatDays} days.`,
        nextFollowUpAt: repeatAt,
        skipLeadUpdate: true,
      });

      await audit(tx, {
        userId: session.userId,
        action: "lead.convert",
        resource: "lead",
        resourceId: leadId,
        payload: { salesOrderId: orderId, number },
      });
      return {
        leadId,
        salesOrderId: orderId,
        number,
        plantId,
        leadNumber: lead.leadNumber,
        customerName: lead.customerName,
        email: lead.email,
      };
    },
  }).then(async (result) => {
    const toEmail = result.email?.trim();
    if (toEmail) {
      await notifyLeadByEmail({
        plantId: result.plantId,
        leadId: result.leadId,
        toEmail,
        subject: leadEmailSubject(result.leadNumber, "converted to order"),
        message: `Dear ${result.customerName},\n\nThank you — your enquiry ${result.leadNumber} is now sales order ${result.number}. We will confirm shortly.\n\nRegards,\nSS Metals`,
      });
    }
    return { leadId: result.leadId, salesOrderId: result.salesOrderId, number: result.number };
  });
}

export async function addLeadActivityManual(
  session: SessionUser,
  leadId: string,
  input: { activityType: string; description: string; nextFollowUpAt?: string },
  key: string | null,
) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "lead.activity",
    key,
    run: async (tx) => {
      const lead = await leadForSession(tx, leadId, session);
      if (["DRAFT", "DISCARDED"].includes(lead.status)) {
        throw new AppError(409, "INVALID_STATE", "Submit this draft first.");
      }
      if (input.nextFollowUpAt && (!isOpenLeadStatus(lead.status) || !Number.isFinite(Date.parse(input.nextFollowUpAt)))) {
        throw new AppError(400, "VALIDATION", "Choose a valid follow-up time for an open lead.");
      }
      if (input.description.trim().length < 3) throw new AppError(400, "VALIDATION", "Enter a longer note.");
      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: [transferEvent, "product_deleted"].includes(input.activityType.trim().toLowerCase())
          ? "note" : input.activityType,
        description: input.description.trim(),
        nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt) : null,
      });
      return { id: leadId };
    },
  });
}

export type LeadItemPatchInput = {
  pricingVersion: string;
  id: string;
  sku?: string | null;
  itemDescription?: string | null;
  quantity: string;
  uom?: string;
  grade?: string | null;
  thickness?: string | null;
  finish?: string | null;
  packing?: string | null;
  width?: string | null;
  length?: string | null;
  diameter?: string | null;
  sizeMm?: string | null;
  breadth?: string | null;
  lengthEnteredMm?: string | null;
  breadthEnteredMm?: string | null;
  outerDiameterMm?: string | null;
  wireDiameterMm?: string | null;
  cutLengthMm?: string | null;
  crossSection?: string | null;
  estimatedWeight?: string | null;
  priceOffered?: string | null;
  marketPrice?: string | null;
  pricingBasis?: string | null;
  notes?: string | null;
  requiredDeliveryDate?: string | null;
  promisedDeliveryDate?: string | null;
  cutProfile?: string | null;
  dimensions?: string | null;
  dimensionsInputUnit?: string | null;
  dimensionsInch?: string | null;
  dimensionsCm?: string | null;
  dimensionsConvertedMm?: string | null;
  designFileIds?: string[];
  laserCosting?: Record<string, unknown> | LaserCostingPersistedState | null;
};

function parseOptionalRate(value: string | null | undefined) {
  if (value === undefined) return undefined;
  if (value == null || !String(value).trim()) return null;
  const trimmed = String(value).trim();
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new AppError(400, "VALIDATION", "Enter a rate greater than zero.");
  }
  return new Decimal(trimmed);
}

function parseOptionalDate(value: string | null | undefined) {
  if (value === undefined) return undefined;
  if (value == null || !String(value).trim()) return null;
  return new Date(String(value).trim());
}

function setOrClearSpec(specs: Record<string, unknown>, key: string, value: string | null | undefined) {
  if (value === undefined) return;
  const trimmed = value?.trim() ?? "";
  const convertedKeys: Record<string, string[]> = {
    thickness: ["thicknessConvertedMm", "thicknessInputUnit", "thicknessGauge"],
    width: ["widthConvertedMm", "widthInputUnit", "widthGauge"],
    length: ["lengthConvertedMm", "lengthInputUnit", "lengthInch", "lengthEnteredMm"],
    breadth: ["breadthInputUnit", "breadthInch", "breadthEnteredMm"],
  };
  if (!trimmed || trimmed !== String(specs[key] ?? "").trim()) {
    for (const convertedKey of convertedKeys[key] ?? []) delete specs[convertedKey];
  }
  if (!trimmed) delete specs[key];
  else specs[key] = trimmed;
}

type LeadHeaderUpdateInput = {
  contactPerson?: string;
  contactDesignation?: string;
  customerName?: string;
  email?: string;
  phone?: string;
  address?: string;
  companyName?: string;
  customerId?: string;
  source?: LeadSource;
  priority?: string;
  gstin?: string;
  assigneeId?: string;
  notes?: string;
  queryDate?: string;
  queryTime?: string;
  orderType?: string;
  attendedById?: string;
  officeRemarks?: string;
  customerType?: string;
  advancePayment?: string;
};

/**
 * Update customer / enquiry header fields.
 * Allowed after conversion too — product lines stay locked via updateLeadItems.
 */
export async function updateLeadHeader(
  session: SessionUser,
  leadId: string,
  input: LeadHeaderUpdateInput,
  key: string | null,
) {
  allow(session, "lead.manage");
  const portalPasswordHash = input.email?.trim()
    ? await hashPassword(randomPortalPassword())
    : undefined;
  return runCommand({
    userId: session.userId,
    route: "lead.header",
    key,
    run: async (tx) => {
      const lead = await leadForSession(tx, leadId, session);
      if (lead.status === "DRAFT") {
        throw new AppError(
          409,
          "INVALID_STATE",
          "Resume the draft from New Lead to edit it.",
        );
      }
      if (!isValidGstin(input.gstin)) {
        throw new AppError(400, "VALIDATION", "Enter a valid 15-character GSTIN.");
      }
      if (input.attendedById) {
        const emp = await tx.employee.findFirst({
          where: { id: input.attendedById, plantId: lead.plantId },
        });
        if (!emp) throw new AppError(400, "VALIDATION", "Attended by employee not found.");
      }

      const contactPerson =
        input.contactPerson !== undefined
          ? input.contactPerson.trim()
          : lead.contactPerson?.trim() || "";
      const companyName =
        input.companyName !== undefined
          ? input.companyName.trim()
          : lead.companyName?.trim() || "";
      const customerName =
        input.customerName?.trim() ||
        contactPerson ||
        companyName ||
        lead.customerName;
      if (!customerName || customerName.length < 2) {
        throw new AppError(
          400,
          "VALIDATION",
          "Contact person or company name is required.",
        );
      }
      const phone =
        input.phone !== undefined ? input.phone.trim() : lead.phone?.trim() || "";
      const email =
        input.email !== undefined
          ? input.email.trim() || null
          : lead.email?.trim() || null;
      const address =
        input.address !== undefined
          ? input.address.trim() || null
          : lead.address?.trim() || null;
      const customerType = normalizeCustomerType(
        input.customerType !== undefined ? input.customerType : lead.customerType,
      );
      const advancePayment = isCashCustomer(customerType)
        ? input.advancePayment !== undefined
          ? input.advancePayment.trim() || "0"
          : lead.advancePayment?.toString() || "0"
        : "0";

      const customerId = await resolveOrCreateCustomerForLead(
        tx,
        lead.plantId,
        {
          customerId: input.customerId || lead.customerId || undefined,
          name: companyName || customerName,
          phone,
          email,
          customerType,
          defaultAdvanceAmount: advancePayment,
          portalPasswordHash,
        },
        session.userId,
      );

      const priority =
        input.priority !== undefined
          ? normalizeLeadPriority(input.priority)
          : lead.priority;
      const queryDate =
        input.queryDate !== undefined
          ? input.queryDate.trim()
            ? new Date(input.queryDate.trim())
            : null
          : undefined;
      const queryTime =
        input.queryTime !== undefined
          ? (() => {
              const raw = input.queryTime?.trim();
              if (!raw) return null;
              const parsed = new Date(
                raw.includes("T")
                  ? raw
                  : `${input.queryDate?.trim() || lead.queryDate?.toISOString().slice(0, 10) || ""}T${raw}`,
              );
              return Number.isNaN(parsed.getTime()) ? null : parsed;
            })()
          : undefined;

      await tx.lead.update({
        where: { id: leadId },
        data: {
          customerName,
          email,
          ...leadIdentityPatch({
            phone,
            email,
            gstin: input.gstin !== undefined ? input.gstin : lead.gstin,
          }),
          ...(input.gstin !== undefined
            ? { gstin: input.gstin?.trim().toUpperCase() || null }
            : {}),
          companyName: companyName || null,
          customerId,
          ...(input.source !== undefined ? { source: input.source } : {}),
          ...(input.orderType !== undefined
            ? { orderType: normalizeLeadOrderType(input.orderType) }
            : {}),
          priority,
          notes: input.notes !== undefined ? input.notes.trim() || null : undefined,
          contactPerson: contactPerson || null,
          contactDesignation:
            input.contactDesignation !== undefined
              ? input.contactDesignation.trim() || null
              : undefined,
          address,
          ...(queryDate !== undefined ? { queryDate } : {}),
          ...(queryTime !== undefined ? { queryTime } : {}),
          attendedById:
            input.attendedById !== undefined
              ? input.attendedById || null
              : undefined,
          officeRemarks:
            input.officeRemarks !== undefined
              ? input.officeRemarks.trim() || null
              : undefined,
          customerType,
          advancePayment,
          lastActivityAt: new Date(),
        },
      });

      // Keep linked customer master + sales order in sync with contact edits.
      await tx.customer.update({
        where: { id: customerId },
        data: {
          name: companyName || customerName,
          phone: phone || null,
        },
      });
      if (lead.salesOrderId) {
        await tx.salesOrder.update({
          where: { id: lead.salesOrderId },
          data: {
            customerId,
            ...(input.address !== undefined
              ? { deliveryAddress: address }
              : {}),
            ...(input.customerType !== undefined || input.advancePayment !== undefined
              ? {
                  advanceAmount: isCashCustomer(customerType)
                    ? new Decimal(advancePayment || "0")
                    : null,
                }
              : {}),
          },
        });
      }

      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: "update",
        description: lead.salesOrderId
          ? "Updated customer details on converted lead (sales order customer synced)."
          : "Updated lead customer and enquiry details.",
      });

      await audit(tx, {
        userId: session.userId,
        action: "lead.header",
        resource: "lead",
        resourceId: leadId,
      });

      return { id: leadId };
    },
  });
}

/** Update requested items while official follow-up result is still PENDING. */
export async function deleteLeadItem(
  session: SessionUser, leadId: string,
  input: { itemId: string; pricingVersion: string; updatedAt: string; reason: string; confirmReset?: string },
  key: string | null,
) {
  allow(session, "lead.manage");
  const reason = input.reason.trim();
  if (!reason || reason.length > 500) throw new AppError(400, "VALIDATION", "Enter a reason of up to 500 characters.");
  return runCommand({
    userId: session.userId, route: "lead.items.delete." + leadId + "." + input.itemId, key, serializeRetries: true,
    run: async tx => {
      await lockLeadPricing(tx, leadId);
      const lead = await leadForSession(tx, leadId, session);
      const item = await tx.leadItem.findFirst({
        where: { id: input.itemId, leadId },
        include: { parentProduct: { select: { name: true } }, product: { select: { name: true } },
          designFiles: { select: { id: true } }, quotationItems: { select: { id: true, quotationId: true } } },
      });
      if (!item) throw new AppError(404, "NOT_FOUND", "Product not found on this lead. Refresh the page.");
      if (lead.updatedAt.toISOString() !== input.updatedAt || itemPricingVersion(item) !== input.pricingVersion)
        throw new AppError(409, "CONFLICT", "This lead has changed. Refresh and review the product before deleting it.");
      const drafts = await removeDraftProduct(tx, session, leadId, item.id, input.confirmReset);
      const specs = parseSpecifications(item.specifications);
      const name = item.parentProduct?.name ?? item.product?.name ??
        (typeof specs.productName === "string" ? specs.productName : null) ?? item.itemDescription ?? item.id;
      const summary = name + " (" + item.quantity.toString() + " " + item.uom + ")";
      await tx.leadItem.delete({ where: { id: item.id, leadId } });
      const dates = await tx.leadItem.aggregate({ where: { leadId },
        _min: { requiredDeliveryDate: true, promisedDeliveryDate: true } });
      await tx.lead.update({ where: { id: leadId }, data: { ...dates._min, lastActivityAt: new Date() } });
      await addLeadActivity(tx, { leadId, userId: session.userId, activityType: "product_deleted",
        description: "Deleted " + summary + ". Reason: " + reason, skipLeadUpdate: true });
      await audit(tx, { userId: session.userId, action: "lead.item_deleted", resource: "lead", resourceId: leadId,
        reason, payload: { actor: session.name, summary, drafts,
          quotationLineIds: item.quotationItems.map(line => line.id), item: JSON.parse(JSON.stringify(item)) } });
      return { id: leadId, deletedItemId: item.id };
    },
  });
}

export async function updateLeadItems(
  session: SessionUser,
  leadId: string,
  input: { items: LeadItemPatchInput[]; confirmReset?: string },
  key: string | null,
) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "lead.items",
    key,
    run: async (tx) => {
      await lockLeadPricing(tx, leadId);
      const lead = await leadForSession(tx, leadId, session);
      if (lead.status === "CONVERTED" || lead.salesOrderId) {
        throw new AppError(409, "INVALID_STATE", "Converted leads cannot change requested items.");
      }
      if ((lead.result ?? "PENDING").toUpperCase() !== "PENDING") {
        throw new AppError(
          409,
          "INVALID_STATE",
          "Requested items can only be edited while official follow-up is Pending.",
        );
      }

      const existingItems = await tx.leadItem.findMany({
        where: { leadId },
        include: {
          parentProduct: { select: { id: true, sku: true, name: true } },
        },
      });
      const byId = new Map(existingItems.map((row) => [row.id, row]));
      if (!input.items.length) {
        throw new AppError(400, "VALIDATION", "Provide at least one lead item to update.");
      }
      for (const line of input.items) {
        if (!byId.has(line.id)) {
          throw new AppError(400, "VALIDATION", "One or more lead items do not belong to this lead.");
        }
      }

      const changed = new Set<string>();
      const details: { itemId: string; before: string | null; after: string | null }[] = [];
      let offerRatesChanged = false;
      for (const line of input.items) {
        const current = byId.get(line.id)!;
        if (line.pricingVersion !== itemPricingVersion(current)) {
          throw new AppError(409, "CONFLICT", "This item has changed. Refresh the page and check the latest price.");
        }
        const specs = { ...parseSpecifications(current.specifications) };

        setOrClearSpec(specs, "requestedSku", line.sku);
        setOrClearSpec(specs, "grade", line.grade);
        setOrClearSpec(specs, "thickness", line.thickness);
        setOrClearSpec(specs, "finish", line.finish);
        setOrClearSpec(specs, "width", line.width);
        setOrClearSpec(specs, "length", line.length);
        setOrClearSpec(specs, "diameter", line.diameter);
        setOrClearSpec(specs, "sizeMm", line.sizeMm);
        setOrClearSpec(specs, "breadth", line.breadth);
        setOrClearSpec(specs, "outerDiameterMm", line.outerDiameterMm);
        setOrClearSpec(specs, "wireDiameterMm", line.wireDiameterMm);
        setOrClearSpec(specs, "cutLengthMm", line.cutLengthMm);
        setOrClearSpec(specs, "crossSection", line.crossSection);
        setOrClearSpec(specs, "cutProfile", line.cutProfile);
        setOrClearSpec(specs, "dimensions", line.dimensions);
        setOrClearSpec(specs, "dimensionsInputUnit", line.dimensionsInputUnit);
        setOrClearSpec(specs, "dimensionsInch", line.dimensionsInch);
        setOrClearSpec(specs, "dimensionsCm", line.dimensionsCm);
        setOrClearSpec(specs, "dimensionsConvertedMm", line.dimensionsConvertedMm);

        if (line.laserCosting !== undefined) {
          if (line.laserCosting == null) {
            delete specs[LASER_COSTING_SPEC_KEY];
          } else {
            const parsed = extractLaserCostingFromSpecs({
              [LASER_COSTING_SPEC_KEY]: line.laserCosting,
            });
            if (parsed) specs[LASER_COSTING_SPEC_KEY] = parsed;
            else delete specs[LASER_COSTING_SPEC_KEY];
          }
        }

        if (line.designFileIds !== undefined) {
          specs.designFileIds = line.designFileIds;
          delete specs.designFiles;
        }

        const requiredDeliveryDate = parseOptionalDate(line.requiredDeliveryDate);
        const promisedDeliveryDate = parseOptionalDate(line.promisedDeliveryDate);
        const uom = line.uom?.trim() || current.uom || "PCS";
        const description =
          line.itemDescription === undefined
            ? current.itemDescription
            : line.itemDescription?.trim() || null;
        const packingTrimmed =
          line.packing === undefined ? current.packing : line.packing?.trim() || null;
        const thicknessTrimmed =
          line.thickness === undefined ? undefined : line.thickness?.trim() || "";
        const gaugeThicknessMm =
          thicknessTrimmed === undefined
            ? undefined
            : thicknessTrimmed && Number.isFinite(Number(thicknessTrimmed))
              ? new Decimal(thicknessTrimmed)
              : null;

        const parentProduct =
          current.parentProduct ??
          (typeof specs.productSku === "string" || typeof specs.productName === "string"
            ? {
                sku: typeof specs.productSku === "string" ? specs.productSku : "",
                name: typeof specs.productName === "string" ? specs.productName : "",
              }
            : null);
        const weightConfig = resolveProductFieldConfig(parentProduct);
        if (weightConfig?.id === "farma") {
          for (const dimension of ["length", "breadth"] as const) {
            const mm = line[`${dimension}EnteredMm`];
            if (mm === undefined) continue;
            const inches = String(specs[dimension] ?? "");
            setOrClearSpec(specs, `${dimension}EnteredMm`, inches ? mm : null);
            setOrClearSpec(specs, `${dimension}InputUnit`, inches ? (mm ? "mm" : "inch") : null);
            setOrClearSpec(specs, `${dimension}Inch`, mm ? null : inches);
          }
        }
        const specsForWeight: Record<string, string> = {};
        for (const [key, value] of Object.entries(specs)) {
          if (value == null || value === "") continue;
          if (typeof value === "string" || typeof value === "number") {
            const trimmed = String(value).trim();
            if (trimmed) specsForWeight[key] = trimmed;
          }
        }
        const weightCalculation = calculateLeadItemWeightKg({
          configId: weightConfig?.id ?? null,
          uom,
          quantity: line.quantity,
          specs: specsForWeight,
        });
        if (
          weightCalculation.status === "incomplete" &&
          normalizeUom(uom) === "PCS" &&
          requiresDimensionsForPieceWeight(weightConfig?.id ?? null)
        ) {
          throw new AppError(400, "VALIDATION", weightCalculation.message);
        }
        const weightToStore =
          weightCalculation.status === "calculated" ? weightCalculation.totalWeightKg : null;

        const priceOffered = parseOptionalRate(line.priceOffered);
        const marketPrice =
          line.marketPrice !== undefined
            ? parseOptionalRate(line.marketPrice)
            : priceOffered === undefined
              ? undefined
              : priceOffered;
        // Keep target/market/offer in sync when rate is set from the edit-item form
        // so final quotation pending-rate checks pass (same as lead create).
        const targetPrice = priceOffered;
        const pricingBasis =
          line.pricingBasis === undefined
            ? undefined
            : line.pricingBasis == null || !String(line.pricingBasis).trim()
              ? null
              : String(line.pricingBasis).trim().toUpperCase() === "PER_PIECE"
                ? "PER_PIECE"
                : String(line.pricingBasis).trim().toUpperCase() === "PER_KG"
                  ? "PER_KG"
                  : null;
        if (priceOffered !== undefined) {
          const prevOffer = current.priceOffered?.toString() ?? "";
          const nextOffer = priceOffered?.toString() ?? "";
          if (prevOffer !== nextOffer) offerRatesChanged = true;
        }
        if (marketPrice !== undefined) {
          const prevMarket = current.marketPrice?.toString() ?? "";
          const nextMarket = marketPrice?.toString() ?? "";
          if (prevMarket !== nextMarket) offerRatesChanged = true;
        }
        if (pricingBasis !== undefined) {
          const prevBasis = current.pricingBasis?.toString() ?? "";
          const nextBasis = pricingBasis ?? "";
          if (prevBasis !== nextBasis) offerRatesChanged = true;
        }

        const saved = await tx.leadItem.update({
          where: { id: line.id },
          data: {
            itemDescription: description,
            quantity: line.quantity,
            uom,
            ...(line.grade !== undefined
              ? { mfgGrade: line.grade?.trim() || null }
              : {}),
            ...(line.finish !== undefined
              ? { finish: line.finish?.trim() || null }
              : {}),
            packing: packingTrimmed,
            ...(gaugeThicknessMm !== undefined ? { gaugeThicknessMm } : {}),
            ...(priceOffered !== undefined ? { priceOffered } : {}),
            ...(marketPrice !== undefined ? { marketPrice } : {}),
            ...(targetPrice !== undefined ? { targetPrice } : {}),
            ...(pricingBasis !== undefined ? { pricingBasis } : {}),
            notes: line.notes === undefined ? current.notes : line.notes?.trim() || null,
            specifications: specs as object,
            estimatedWeight: weightToStore ? new Decimal(weightToStore) : null,
            ...(requiredDeliveryDate !== undefined
              ? {
                  requiredDeliveryDate,
                  expectedDeliveryDate: requiredDeliveryDate,
                }
              : {}),
            ...(promisedDeliveryDate !== undefined ? { promisedDeliveryDate } : {}),
          },
        });

        if (itemPricingVersion(saved) !== itemPricingVersion(current)) {
          changed.add(line.id);
          details.push({
            itemId: line.id, before: current.priceOffered?.toFixed(2) ?? null,
            after: saved.priceOffered?.toFixed(2) ?? null,
          });
        }

        if (line.designFileIds !== undefined) {
          const nextIds = line.designFileIds;
          await tx.leadDesignFile.updateMany({
            where: {
              leadItemId: line.id,
              plantId: lead.plantId,
              ...(nextIds.length > 0 ? { id: { notIn: nextIds } } : {}),
            },
            data: { leadItemId: null },
          });
          if (nextIds.length > 0) {
            await tx.leadDesignFile.updateMany({
              where: {
                id: { in: nextIds },
                plantId: lead.plantId,
                OR: [{ leadItemId: null, uploadedById: session.userId }, { leadItemId: line.id }],
              },
              data: { leadItemId: line.id },
            });
          }
        }
      }

      const refreshed = await tx.leadItem.findMany({
        where: { leadId },
        select: { requiredDeliveryDate: true, promisedDeliveryDate: true },
      });
      const earliestRequired = refreshed
        .map((row) => row.requiredDeliveryDate)
        .filter((value): value is Date => Boolean(value))
        .sort((a, b) => a.getTime() - b.getTime())[0];
      const earliestPromised = refreshed
        .map((row) => row.promisedDeliveryDate)
        .filter((value): value is Date => Boolean(value))
        .sort((a, b) => a.getTime() - b.getTime())[0];

      await tx.lead.update({
        where: { id: leadId },
        data: {
          requiredDeliveryDate: earliestRequired ?? null,
          promisedDeliveryDate: earliestPromised ?? null,
          lastActivityAt: new Date(),
        },
      });

      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: "update",
        description: `Updated ${input.items.length} requested item line(s).`,
      });

      if (changed.size) {
        await refreshLeadPricing(tx, session, leadId, changed, input.confirmReset);
        await audit(tx, { userId: session.userId, action: "lead.pricing_changed",
          resource: "lead", resourceId: leadId, payload: { details } });
      }

      if (offerRatesChanged) {
        await notifyLeadCreatorOfSeniorPriceChange(tx, {
          session,
          plantId: lead.plantId,
          leadId,
          leadNumber: lead.leadNumber,
          leadCreatedById: lead.createdById,
          summary: "offer / market rates on requested items",
        });
      }

      return { id: leadId, itemCount: input.items.length };
    },
  });
}

/** Append new product lines to an existing pending lead (same customer / lead). */
export async function addLeadItems(
  session: SessionUser,
  leadId: string,
  input: { items: LeadItemInput[]; confirmReset?: string },
  key: string | null,
) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "lead.items.add",
    key,
    run: async (tx) => {
      await lockLeadPricing(tx, leadId);
      const lead = await leadForSession(tx, leadId, session);
      if (lead.status === "CONVERTED" || lead.salesOrderId) {
        throw new AppError(409, "INVALID_STATE", "Converted leads cannot add requested items.");
      }
      if ((lead.result ?? "PENDING").toUpperCase() !== "PENDING") {
        throw new AppError(
          409,
          "INVALID_STATE",
          "Requested items can only be added while official follow-up is Pending.",
        );
      }
      if (!input.items.length) {
        throw new AppError(400, "VALIDATION", "Provide at least one product to add.");
      }

      await createLeadItems(tx, session.userId, leadId, lead.plantId, input.items);
      await refreshLeadPricing(tx, session, leadId, new Set(), input.confirmReset);

      const refreshed = await tx.leadItem.findMany({
        where: { leadId },
        select: { requiredDeliveryDate: true, promisedDeliveryDate: true },
      });
      const earliestRequired = refreshed
        .map((row) => row.requiredDeliveryDate)
        .filter((value): value is Date => Boolean(value))
        .sort((a, b) => a.getTime() - b.getTime())[0];
      const earliestPromised = refreshed
        .map((row) => row.promisedDeliveryDate)
        .filter((value): value is Date => Boolean(value))
        .sort((a, b) => a.getTime() - b.getTime())[0];

      await tx.lead.update({
        where: { id: leadId },
        data: {
          requiredDeliveryDate: earliestRequired ?? null,
          promisedDeliveryDate: earliestPromised ?? null,
          lastActivityAt: new Date(),
        },
      });

      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: "update",
        description: `Added ${input.items.length} requested product line(s).`,
      });

      return { id: leadId, addedCount: input.items.length };
    },
  });
}

export async function updateLeadDeliveryDates(
  session: SessionUser,
  leadId: string,
  input: {
    requiredDeliveryDate?: string | null;
    promisedDeliveryDate?: string | null;
    items?: {
      id: string;
      requiredDeliveryDate?: string | null;
      promisedDeliveryDate?: string | null;
    }[];
  },
  key: string | null,
) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "lead.dates",
    key,
    run: async (tx) => {
      const lead = await leadForSession(tx, leadId, session);
      const changes: string[] = [];

      const existingItems = await tx.leadItem.findMany({
        where: { leadId },
        select: { id: true, requiredDeliveryDate: true, promisedDeliveryDate: true },
      });
      if (input.items?.length) {
        const allowed = new Set(existingItems.map((row) => row.id));
        const byId = new Map(existingItems.map((row) => [row.id, row]));
        await Promise.all(
          input.items.map(async (line) => {
            if (!allowed.has(line.id)) {
              throw new AppError(400, "VALIDATION", "One or more lead items do not belong to this lead.");
            }
            const requiredDeliveryDate =
              line.requiredDeliveryDate === undefined
                ? undefined
                : line.requiredDeliveryDate
                  ? new Date(line.requiredDeliveryDate)
                  : null;
            const promisedDeliveryDate =
              line.promisedDeliveryDate === undefined
                ? undefined
                : line.promisedDeliveryDate
                  ? new Date(line.promisedDeliveryDate)
                  : null;
            await tx.leadItem.update({
              where: { id: line.id },
              data: {
                ...(requiredDeliveryDate !== undefined
                  ? {
                      requiredDeliveryDate,
                      expectedDeliveryDate: requiredDeliveryDate,
                    }
                  : {}),
                ...(promisedDeliveryDate !== undefined ? { promisedDeliveryDate } : {}),
              },
            });
            const cached = byId.get(line.id);
            if (cached) {
              if (requiredDeliveryDate !== undefined) cached.requiredDeliveryDate = requiredDeliveryDate;
              if (promisedDeliveryDate !== undefined) cached.promisedDeliveryDate = promisedDeliveryDate;
            }
          }),
        );
        changes.push(`Updated delivery dates for ${input.items.length} product line(s)`);
      }

      const earliestRequired = existingItems
        .map((row) => row.requiredDeliveryDate)
        .filter((value): value is Date => Boolean(value))
        .sort((a, b) => a.getTime() - b.getTime())[0];
      const earliestPromised = existingItems
        .map((row) => row.promisedDeliveryDate)
        .filter((value): value is Date => Boolean(value))
        .sort((a, b) => a.getTime() - b.getTime())[0];

      const data: { requiredDeliveryDate?: Date | null; promisedDeliveryDate?: Date | null } = {};
      if (input.items?.length) {
        data.requiredDeliveryDate = earliestRequired ?? null;
        data.promisedDeliveryDate = earliestPromised ?? null;
      } else {
        if (input.requiredDeliveryDate !== undefined) {
          data.requiredDeliveryDate = input.requiredDeliveryDate
            ? new Date(input.requiredDeliveryDate)
            : null;
          changes.push(`Required delivery date: ${input.requiredDeliveryDate || "cleared"}`);
        }
        if (input.promisedDeliveryDate !== undefined) {
          data.promisedDeliveryDate = input.promisedDeliveryDate
            ? new Date(input.promisedDeliveryDate)
            : null;
          changes.push(`Promised delivery date: ${input.promisedDeliveryDate || "cleared"}`);
        }
      }

      if (Object.keys(data).length) {
        await tx.lead.update({
          where: { id: leadId },
          data,
        });
      }

      if (changes.length > 0) {
        await addLeadActivity(tx, {
          leadId,
          userId: session.userId,
          activityType: "update",
          description: `Updated delivery dates: ${changes.join(", ")}.`,
        });
      }

      return {
        id: leadId,
        requiredDeliveryDate:
          data.requiredDeliveryDate !== undefined ? data.requiredDeliveryDate : lead.requiredDeliveryDate,
        promisedDeliveryDate:
          data.promisedDeliveryDate !== undefined ? data.promisedDeliveryDate : lead.promisedDeliveryDate,
      };
    },
  });
}

async function notifyAssignee(tx: Tx, plantId: string, assigneeId: string | null, leadId: string, leadNumber: string) {
  if (!assigneeId) return;
  const employee = await tx.employee.findUnique({ where: { id: assigneeId }, select: { userId: true } });
  if (!employee?.userId) return;
  await notifyUsers(tx, {
    userIds: [employee.userId],
    type: "lead.assigned",
    title: "Lead assigned to you",
    body: `${leadNumber} needs follow-up.`,
    href: `/leads/${leadId}`,
  });
}

export async function assignLead(
  session: SessionUser,
  leadId: string,
  input: { assigneeId: string | null },
  key: string | null,
) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "lead.assign",
    key,
    run: async (tx) => {
      const lead = await leadForSession(tx, leadId, session);
      const plantId = lead.plantId;
      if (lead.status === "CONVERTED") throw new AppError(409, "INVALID_STATE", "Lead already converted.");
      if (input.assigneeId) {
        const emp = await tx.employee.findFirst({ where: { id: input.assigneeId, plantId } });
        if (!emp) throw new AppError(400, "VALIDATION", "Employee not found.");
      }
      await tx.lead.update({ where: { id: leadId }, data: { assigneeId: input.assigneeId } });
      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: "assignment",
        description: input.assigneeId ? "Lead reassigned." : "Lead unassigned.",
      });
      await notifyAssignee(tx, plantId, input.assigneeId, leadId, lead.leadNumber);
      return { id: leadId };
    },
  });
}

