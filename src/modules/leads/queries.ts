import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { leadScope } from "./access";
import { LEAD_TERMINAL_STATUSES } from "./follow-up";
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

  // Canonical product key for distinct grouping
  function canonicalProductKey(name: string, sku: string): string {
    const n = name.trim().toLowerCase();
    const s = sku.trim().toUpperCase();
    if (/laser cut farma/i.test(n) || s === "SSM-MFG-LASER-FARMA") return "laser_cut_farma";
    if (/laser[\s_-]*cut[\s_-]*circle/i.test(n) || s === "SSM-MFG-LASER-CIRCLE" || s === "LASER-CIRCLE") {
      return "laser_cut_circle";
    }
    if (/semi[\s_-]*finish/i.test(n) || s.startsWith("SSM-MFG-SEMI-FINISH")) return "semi_finish_utensils";
    if (n === "farma" || s === "SSM-MFG-FARMA" || s === "FARMA" || s === "FARMA-1") return "farma";
    if (n === "circle" || s === "SSM-MFG-CIRCLE" || s === "CIRCLE") return "circle";
    if (n === "wire" || s === "SSM-TRD-WIRE" || s === "WIRE") return "wire";
    if (n === "sheet" || s === "SSM-TRD-SHEET" || s === "SHEET") return "sheet";
    if (n === "rod" || s === "SSM-TRD-ROD" || s === "ROD") return "rod";
    if (n === "coil" || s === "SSM-TRD-COIL" || s === "COIL") return "coil";
    return `${s}:${n}`;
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

    const key = `${businessCode}:${canonicalProductKey(prod.name, prod.sku)}`;
    const existing = productMap.get(key);

    if (!existing) {
      productMap.set(key, prod);
    } else {
      const existingIsPrimary = existing.plantId === primaryPlantId;
      const currentIsPrimary = prod.plantId === primaryPlantId;
      if (!existingIsPrimary && currentIsPrimary) {
        productMap.set(key, prod);
      } else if (existingIsPrimary === currentIsPrimary && prod.variants.length > existing.variants.length) {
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
        variants: product.variants.filter((variant) => variant.materialMaster).map((variant) => {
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
  session?: SessionUser;
  plantIds: string[];
  q?: string;
  status?: string;
  source?: string;
  assigneeId?: string;
  unassigned?: boolean;
  createdSince?: Date;
  priority?: string;
  savedById?: string;
  open?: boolean;
  dueToday?: boolean;
  overdueFollowUp?: boolean;
  unconfirmedPromised?: boolean;
  stale?: boolean;
  page?: number;
  pageSize?: number;
  sort?: "customerName" | "createdAt" | "nextFollowUpAt" | "leadNumber" | "requiredDeliveryDate" | "promisedDeliveryDate";
  dir?: "asc" | "desc";
};

const activeStatus = { notIn: ["DRAFT", "DISCARDED", ...LEAD_TERMINAL_STATUSES] };

function todayInIndia() {
  const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date());
  const gte = new Date(day + "T00:00:00+05:30");
  return { gte, lt: new Date(gte.getTime() + 86400000) };
}

export async function leadDashboardStats(plantIds: string[], session: SessionUser) {
  const scope = { ...leadScope(session), plantId: { in: plantIds }, deletedAt: null };
  const active = { ...scope, status: activeStatus };
  const [open, due, overdue, converted] = await Promise.all([
    prisma.lead.count({ where: active }),
    prisma.lead.count({ where: { ...active, nextFollowUpAt: todayInIndia() } }),
    prisma.lead.count({ where: { ...active, nextFollowUpAt: { lt: new Date() } } }),
    prisma.lead.count({ where: { ...scope, status: "CONVERTED" } }),
  ]);
  return { open, due, overdue, converted };
}

export async function listLeads(filters: LeadListFilters) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(50, Math.max(10, filters.pageSize ?? 20));
  const activeOnly = filters.open || filters.dueToday || filters.overdueFollowUp || filters.unconfirmedPromised || filters.stale;
  const where: Prisma.LeadWhereInput = {
    plantId: { in: filters.plantIds },
    deletedAt: null,
    status: filters.status || { notIn: ["DRAFT", "DISCARDED"] },
    AND: [...(filters.session ? [leadScope(filters.session)] : []), ...(activeOnly ? [{ status: activeStatus }] : [])],
    ...(filters.savedById ? { savedBy: { some: { userId: filters.savedById } } } : {}),
    ...(filters.source ? { source: filters.source } : {}),
    ...(filters.assigneeId ? { assigneeId: filters.assigneeId } : {}),
    ...(filters.unassigned ? { assigneeId: null } : {}),
    ...(filters.createdSince ? { createdAt: { gte: filters.createdSince } } : {}),
    ...(filters.priority ? {
      priority: {
        in: filters.priority === "HOT" ? ["HOT", "high", "urgent"]
          : filters.priority === "COLD" ? ["COLD", "low"] : ["WARM", "normal"],
        mode: "insensitive" as const,
      },
    } : {}),
    ...(filters.dueToday || filters.overdueFollowUp ? {
      nextFollowUpAt: {
        ...(filters.dueToday ? todayInIndia() : {}),
        ...(filters.overdueFollowUp ? { lt: new Date() } : {}),
      },
    } : {}),
    ...(filters.unconfirmedPromised ? { promisedDeliveryDate: null, requiredDeliveryDate: { not: null } } : {}),
    ...(filters.stale ? { lastActivityAt: { lt: staleThresholdDate(LEAD_STALE_WARNING_DAYS) } } : {}),
    ...(filters.q
      ? {
          OR: [
            { leadNumber: { contains: filters.q, mode: "insensitive" as const } },
            { customerName: { contains: filters.q, mode: "insensitive" as const } },
            { phone: { contains: filters.q } },
            { companyName: { contains: filters.q, mode: "insensitive" as const } },
            { contactPerson: { contains: filters.q, mode: "insensitive" as const } },
            { email: { contains: filters.q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const sort = filters.sort ?? "createdAt";
  const direction = filters.dir ?? (sort === "createdAt" || sort === "leadNumber" ? "desc" : "asc");

  const [total, rows] = await Promise.all([
    prisma.lead.count({ where }),
    prisma.lead.findMany({
      where,
      include: {
        assignee: { select: { id: true, name: true } },
        customer: { select: { id: true, code: true, name: true } },
        _count: { select: { items: true } },
      },
      orderBy: [{ [sort]: direction }, { id: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return { total, page, pageSize, rows };
}

export async function leadDetail(id: string, plantIds: string[], session: SessionUser, access: "view" | "manage" = "view") {
  return prisma.lead.findFirst({
    where: { id, ...leadScope(session, access), plantId: { in: plantIds }, deletedAt: null },
    include: {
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
        },
      },
      activities: {
        orderBy: { createdAt: "desc" },
        include: { performedBy: { select: { id: true, name: true } } },
        take: 50,
      },
      transfers: { select: { userId: true, user: { select: { name: true } } } },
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
  plantId: string,
  lead: { id: string; phone: string; email: string | null; gstin: string | null },
) {
  return findDuplicateMatches(prisma, plantId, {
    phone: lead.phone,
    email: lead.email,
    gstin: lead.gstin,
    excludeLeadId: lead.id,
  });
}
