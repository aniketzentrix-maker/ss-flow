import { leadScope } from "./access";
import type { SessionUser } from "@/lib/auth/session";
import { leadProductFilter } from "./product-filter";
import { prisma } from "@/db";
import { findDuplicateMatches } from "@/modules/leads/duplicates";
import { LEAD_STALE_WARNING_DAYS, staleThresholdDate } from "@/modules/leads/follow-up";
import { BUSINESS_ROOTS } from "@/lib/domain/business-categories";
import { normalizeProductGst } from "@/lib/domain/gst";
import { flattenVariantSpecs, MERGED_PRODUCT_SKUS } from "@/lib/domain/product-spec-fields";

export async function leadProductCatalog(plantIds: string[]) {
  const primaryPlantId = plantIds[0];

  // 1. Fetch root categories for both TRADING and MFG across the provided plants
  const roots = await prisma.productCategory.findMany({
    where: {
      plantId: { in: plantIds },
      parentId: null,
      code: { in: [BUSINESS_ROOTS.trading.code, BUSINESS_ROOTS.manufactured.code] },
      status: "active",
    },
    select: { id: true, name: true, code: true, plantId: true },
    orderBy: { name: "asc" },
  });

  // 2. Fetch all active categories to support subcategories under TRADING / MFG
  const allCategories = await prisma.productCategory.findMany({
    where: { plantId: { in: plantIds }, status: "active" },
    select: { id: true, name: true, code: true, parentId: true, plantId: true },
  });

  // Build map of categoryId -> business root code ("TRADING" | "MFG")
  const categoryRootCodeMap = new Map<string, string>();
  for (const cat of allCategories) {
    let current: typeof cat | undefined = cat;
    while (current) {
      if (current.code === BUSINESS_ROOTS.trading.code) {
        categoryRootCodeMap.set(cat.id, BUSINESS_ROOTS.trading.code);
        break;
      }
      if (current.code === BUSINESS_ROOTS.manufactured.code) {
        categoryRootCodeMap.set(cat.id, BUSINESS_ROOTS.manufactured.code);
        break;
      }
      current = allCategories.find((c) => c.id === current?.parentId);
    }
  }

  // Deduplicate roots so the UI has exactly one option for "Trading Products" and one for "Manufactured Products"
  const categoryByCode = new Map<string, { id: string; name: string; code: string }>();
  for (const root of roots) {
    if (!categoryByCode.has(root.code) || root.plantId === primaryPlantId) {
      categoryByCode.set(root.code, { id: root.id, name: root.name, code: root.code });
    }
  }
  const uiCategories = Array.from(categoryByCode.values()).sort((a, b) => a.name.localeCompare(b.name));

  // 3. Query all active products in the plant(s)
  const products = await prisma.product.findMany({
    where: {
      plantId: { in: plantIds },
      isActive: true,
    },
    select: {
      id: true,
      name: true,
      sku: true,
      categoryId: true,
      plantId: true,
      gstPercent: true,
      category: { select: { id: true, name: true, code: true, parentId: true } },
      variants: {
        where: { isActive: true },
        orderBy: [{ grade: "asc" }, { thicknessMm: "asc" }, { widthMm: "asc" }, { lengthMm: "asc" }, { sku: "asc" }],
        select: {
          id: true,
          sku: true,
          displayName: true,
          grade: true,
          finish: true,
          thicknessMm: true,
          widthMm: true,
          lengthMm: true,
          diameterMm: true,
          attributes: true,
          unit: { select: { symbol: true, isActive: true } },
          materialMaster: {
            select: {
              id: true,
              specs: true,
              uom: true,
              salesUom: true,
              grade: true,
              thickness: true,
              width: true,
              length: true,
              diameter: true,
              weightPerPiece: true,
              sellingPrice: true,
            },
          },
        },
      },
    },
    orderBy: [{ name: "asc" }, { sku: "asc" }],
  });

  // Helper to determine business kind if category link is missing or indirect
  function inferBusinessCode(sku: string, name: string): string | null {
    const s = sku.trim().toUpperCase();
    const n = name.trim().toLowerCase();
    if (s.startsWith("SSM-TRD-") || ["WIRE", "SHEET", "ROD", "COIL"].includes(s) || /^(wire|sheet|rod|coil)/.test(n)) {
      return BUSINESS_ROOTS.trading.code;
    }
    if (
      s.startsWith("SSM-MFG-") ||
      ["CIRCLE", "FARMA", "FARMA-1"].includes(s) ||
      /^(circle|farma|laser cut|semi finish)/.test(n)
    ) {
      return BUSINESS_ROOTS.manufactured.code;
    }
    return null;
  }

  const retiredSkus = new Set(Object.keys(MERGED_PRODUCT_SKUS));

  // Map and deduplicate products
  const productMap = new Map<string, typeof products[number]>();

  for (const prod of products) {
    if (retiredSkus.has(prod.sku)) continue;
    const businessCode =
      (prod.categoryId ? categoryRootCodeMap.get(prod.categoryId) : null) ??
      (prod.category?.code === BUSINESS_ROOTS.trading.code || prod.category?.code === BUSINESS_ROOTS.manufactured.code
        ? prod.category.code
        : null) ??
      inferBusinessCode(prod.sku, prod.name);

    if (!businessCode) continue;

    // Keep distinct catalog codes, including new products with the same name as a legacy item.
    const key = prod.sku.trim().toUpperCase();
    const existing = productMap.get(key);

    if (!existing) {
      productMap.set(key, prod);
    } else {
      const existingIsPrimary = existing.plantId === primaryPlantId;
      const currentIsPrimary = prod.plantId === primaryPlantId;
      if (!existingIsPrimary && currentIsPrimary) {
        productMap.set(key, prod);
      }
    }
  }

  const distinctProducts = Array.from(productMap.values());

  return {
    categories: uiCategories,
    products: distinctProducts.map((product) => {
      const businessCode =
        (product.categoryId ? categoryRootCodeMap.get(product.categoryId) : null) ??
        (product.category?.code === BUSINESS_ROOTS.trading.code ||
        product.category?.code === BUSINESS_ROOTS.manufactured.code
          ? product.category.code
          : null) ??
        inferBusinessCode(product.sku, product.name);

      const uiCat = (businessCode ? categoryByCode.get(businessCode) : undefined) ?? uiCategories[0];

      return {
        id: product.id,
        name: product.name,
        sku: product.sku,
        categoryId: uiCat ? uiCat.id : (product.categoryId ?? ""),
        categoryName: uiCat ? uiCat.name : "",
        gstPercent: normalizeProductGst(product.gstPercent?.toString()),
        variants: product.variants.filter(row => row.materialMaster).map((variant) => {
          const materialMaster = variant.materialMaster;
          const attributes =
            variant.attributes && typeof variant.attributes === "object" && !Array.isArray(variant.attributes)
              ? (variant.attributes as Record<string, unknown>)
              : {};
          const saved =
            materialMaster?.specs && typeof materialMaster.specs === "object" && !Array.isArray(materialMaster.specs)
              ? (materialMaster.specs as Record<string, unknown>)
              : {};
          const specs = flattenVariantSpecs({
            grade: variant.grade ?? materialMaster?.grade,
            finish: variant.finish,
            thicknessMm: variant.thicknessMm?.toString() ?? materialMaster?.thickness?.toString() ?? null,
            widthMm: variant.widthMm?.toString() ?? materialMaster?.width?.toString() ?? null,
            lengthMm: variant.lengthMm?.toString() ?? materialMaster?.length?.toString() ?? null,
            diameterMm: variant.diameterMm?.toString() ?? materialMaster?.diameter?.toString() ?? null,
            attributes,
            materialSpecs: saved,
          });
          if (materialMaster?.weightPerPiece != null) {
            specs.weightPerPiece = materialMaster.weightPerPiece.toString();
          }
          return {
            id: variant.id,
            materialMasterId: materialMaster!.id,
            sku: variant.sku,
            displayName:
              variant.displayName ??
              [
                product.name,
                variant.grade,
                variant.finish,
                variant.thicknessMm && `${variant.thicknessMm} mm`,
                variant.widthMm && `${variant.widthMm} mm`,
                variant.lengthMm && `${variant.lengthMm} mm`,
              ]
                .filter(Boolean)
                .join(" · "),
            uom: variant.unit?.isActive ? variant.unit.symbol : materialMaster?.salesUom ?? materialMaster?.uom ?? "PCS",
            sellingPrice: materialMaster?.sellingPrice?.toString() ?? "",
            specs,
          };
        }),
      };
    }),
  };
}

export type LeadListFilters = {
  assignedEmployeeId?: string;
  createdRange?: { gte?: Date; lt?: Date };
  productId?: string;
  plantIds: string[];
  q?: string;
  status?: string;
  source?: string;
  assigneeId?: string;
  overdueFollowUp?: boolean;
  unconfirmedPromised?: boolean;
  stale?: boolean;
  page?: number;
  pageSize?: number;
  sort?: "createdAt" | "nextFollowUpAt" | "leadNumber" | "requiredDeliveryDate" | "promisedDeliveryDate";
  dir?: "asc" | "desc";
};

export async function leadDashboardStats(session: SessionUser, plantIds: string[], productId?: string) {
  const productFilter = { AND: [leadScope(session), await leadProductFilter(plantIds, productId)] };
  const [byStatus, bySource, byAssignee, overdue] = await Promise.all([
    prisma.lead.groupBy({
      by: ["status"],
      where: { ...productFilter, plantId: { in: plantIds }, deletedAt: null },
      _count: true,
    }),
    prisma.lead.groupBy({
      by: ["source"],
      where: { ...productFilter, plantId: { in: plantIds }, deletedAt: null },
      _count: true,
    }),
    prisma.lead.groupBy({
      by: ["assigneeId"],
      where: { ...productFilter, plantId: { in: plantIds }, deletedAt: null, assigneeId: { not: null } },
      _count: true,
    }),
    prisma.lead.count({
      where: {
        ...productFilter, plantId: { in: plantIds },
        deletedAt: null,
        nextFollowUpAt: { lt: new Date() },
        status: { notIn: ["DRAFT", "DISCARDED", "CONVERTED", "LOST", "REJECTED"] },
      },
    }),
  ]);

  const assigneeIds = byAssignee.map((row) => row.assigneeId).filter((id): id is string => Boolean(id));
  const assignees = assigneeIds.length
    ? await prisma.employee.findMany({ where: { id: { in: assigneeIds } }, select: { id: true, name: true } })
    : [];

  return {
    byStatus: Object.fromEntries(byStatus.map((row) => [row.status, row._count])),
    bySource: Object.fromEntries(bySource.map((row) => [row.source, row._count])),
    byAssignee: byAssignee.map((row) => ({
      assigneeId: row.assigneeId,
      count: row._count,
      name: assignees.find((employee) => employee.id === row.assigneeId)?.name ?? "—",
    })),
    overdueFollowUps: overdue,
  };
}

export async function listLeads(session: SessionUser, filters: LeadListFilters) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(50, Math.max(10, filters.pageSize ?? 20));
  const where = {
    AND: [leadScope(session), await leadProductFilter(filters.plantIds, filters.productId)],
    plantId: { in: filters.plantIds },
    deletedAt: null,
    // Incomplete autosaved drafts stay out of the main pipeline unless explicitly filtered.
    ...(filters.status ? { status: filters.status } : { status: { notIn: ["DRAFT", "DISCARDED"] } }),
    ...(filters.source ? { source: filters.source } : {}),
    ...(filters.assigneeId ? { createdBy: { employee: { id: filters.assigneeId } } } : {}),
    ...(filters.assignedEmployeeId ? { assigneeId: filters.assignedEmployeeId } : {}),
    ...(filters.createdRange ? { createdAt: filters.createdRange } : {}),
    ...(filters.overdueFollowUp
      ? {
          nextFollowUpAt: { lt: new Date() },
          status: { notIn: ["DRAFT", "DISCARDED", "CONVERTED", "LOST", "REJECTED"] },
        }
      : {}),
    ...(filters.unconfirmedPromised
      ? {
          promisedDeliveryDate: null,
          requiredDeliveryDate: { not: null },
          status: { notIn: ["DRAFT", "DISCARDED", "CONVERTED", "LOST", "REJECTED"] },
        }
      : {}),
    ...(filters.stale
      ? {
          status: { notIn: ["DRAFT", "DISCARDED", "CONVERTED", "LOST", "REJECTED"] },
          lastActivityAt: { lt: staleThresholdDate(LEAD_STALE_WARNING_DAYS) },
        }
      : {}),
    ...(filters.q
      ? {
          OR: [
            { leadNumber: { contains: filters.q, mode: "insensitive" as const } },
            { customerName: { contains: filters.q, mode: "insensitive" as const } },
            { phone: { contains: filters.q } },
            { email: { contains: filters.q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const orderBy =
    filters.sort === "nextFollowUpAt"
      ? { nextFollowUpAt: filters.dir ?? "asc" }
      : filters.sort === "leadNumber"
        ? { leadNumber: filters.dir ?? "desc" }
        : filters.sort === "requiredDeliveryDate"
          ? { requiredDeliveryDate: filters.dir ?? "asc" }
          : filters.sort === "promisedDeliveryDate"
            ? { promisedDeliveryDate: filters.dir ?? "asc" }
            : { createdAt: filters.dir ?? "desc" };

  const [total, rows] = await Promise.all([
    prisma.lead.count({ where }),
    prisma.lead.findMany({
      where,
      include: {
        assignee: { select: { id: true, name: true } },
        customer: { select: { id: true, code: true, name: true } },
        _count: { select: { items: true } },
        transfers: { select: { userId: true, user: { select: { name: true } } } },
        createdBy: { select: { name: true } },
      },
      orderBy: [orderBy, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return { total, page, pageSize, rows };
}

export async function leadDetail(id: string, session: SessionUser, access: "view" | "manage" = "view") {
  return prisma.lead.findFirst({
    where: { id, ...leadScope(session, access) },
    include: {
      transfers: { select: { userId: true, user: { select: { name: true } } } },
      createdBy: { select: { name: true } },
      assignee: { select: { id: true, name: true } },
      attendedBy: { select: { id: true, name: true } },
      customer: {
        select: {
          id: true,
          code: true,
          name: true,
          phone: true,
          repeatOrderFollowUpDays: true,
        },
      },
      salesOrder: { select: { id: true, number: true, status: true } },
      items: {
        include: {
          product: {
            select: {
              id: true,
              name: true,
              code: true,
              sellingPrice: true,
              taxRate: true,
              grade: true,
              thickness: true,
              width: true,
              length: true,
              weightPerPiece: true,
              productCategory: { select: { id: true, code: true, name: true } },
            },
          },
          parentProduct: {
            select: { id: true, sku: true, name: true, gstPercent: true },
          },
          productVariant: { select: { id: true, sku: true } },
          unit: { select: { id: true, symbol: true } },
          designFiles: {
            select: {
              id: true,
              originalName: true,
              mimeType: true,
              sizeBytes: true,
            },
            orderBy: { createdAt: "asc" },
          },
        },
      },
      activities: {
        orderBy: { createdAt: "desc" },
        include: { performedBy: { select: { id: true, name: true } } },
        take: 50,
      },
      statusHistory: {
        orderBy: { createdAt: "desc" },
        include: { changedBy: { select: { id: true, name: true } } },
        take: 100,
      },
      verifiedBy: { select: { id: true, name: true } },
      convertedBy: { select: { id: true, name: true } },
      customerNotifications: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
}

export async function leadDuplicateMatches(
  session: SessionUser,
  plantId: string,
  lead: { id: string; phone: string; email: string | null; gstin: string | null },
) {
  return findDuplicateMatches(prisma, plantId, {
    phone: lead.phone,
    email: lead.email,
    gstin: lead.gstin,
    excludeLeadId: lead.id,
    scope: leadScope(session),
  });
}
