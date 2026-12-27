import { leadScope } from "@/modules/leads/access";
import type { SessionUser } from "@/lib/auth/session";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/db";

export const quotationDetailInclude = {
  lead: {
    select: {
      id: true,
      leadNumber: true,
      customerName: true,
      companyName: true,
      contactPerson: true,
      phone: true,
      email: true,
      address: true,
      gstin: true,
      status: true,
      orderType: true,
      customerType: true,
      advancePayment: true,
    },
  },
  plant: { select: { id: true, name: true, code: true } },
  createdBy: {
    select: {
      id: true,
      name: true,
      phone: true,
      employee: { select: { name: true, phone: true } },
    },
  },
  approvedBy: { select: { id: true, name: true } },
  parentQuotation: { select: { id: true, version: true, quotationNumber: true } },
  items: {
    orderBy: { sortOrder: "asc" as const },
    include: {
      product: { select: { id: true, name: true, code: true, sellingPrice: true } },
      leadItem: {
        select: {
          id: true,
          itemDescription: true,
          specifications: true,
          sizeOrCapacity: true,
          mfgGrade: true,
          gaugeThicknessMm: true,
          uom: true,
          estimatedWeight: true,
          pricingBasis: true,
          expectedDeliveryDate: true,
          product: { select: { name: true, code: true, grade: true } },
          parentProduct: { select: { name: true, sku: true } },
          productVariant: { select: { displayName: true, sku: true } },
        },
      },
    },
  },
} satisfies Prisma.QuotationInclude;

const SENT_QUOTATION_STATUSES = ["SENT", "ACCEPTED", "EXPIRED", "SUPERSEDED"] as const;

export async function listSentQuotationsForLead(leadId: string, session: SessionUser) {
  const rows = await prisma.quotation.findMany({
    where: {
      leadId,
      lead: leadScope(session),
      status: { in: [...SENT_QUOTATION_STATUSES] },
      sentAt: { not: null },
    },
    orderBy: [{ sentAt: "desc" }, { version: "desc" }],
    select: {
      id: true,
      quotationNumber: true,
      version: true,
      status: true,
      sentAt: true,
      sentVia: true,
      total: true,
    },
  });
  return rows.map((row) => ({
    ...row,
    sentAt: row.sentAt as Date,
  }));
}

export async function listLeadQuotations(leadId: string, session: SessionUser) {
  return prisma.quotation.findMany({
    where: { leadId, lead: leadScope(session), status: { not: "SUPERSEDED" } },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      plantId: true,
      leadId: true,
      quotationNumber: true,
      version: true,
      groupId: true,
      parentQuotationId: true,
      status: true,
      validUntil: true,
      subtotal: true,
      total: true,
      approvalRequired: true,
      approvalRequestedById: true,
      pendingApproverUserId: true,
      approvedAt: true,
      sentAt: true,
      sentVia: true,
      createdAt: true,
      updatedAt: true,
      createdBy: { select: { id: true, name: true } },
      approvedBy: { select: { id: true, name: true } },
      _count: { select: { items: true } },
    },
  });
}

export async function quotationDetail(id: string, session: SessionUser) {
  return prisma.quotation.findFirst({
    where: { id, lead: leadScope(session) },
    include: quotationDetailInclude,
  });
}

export function serializeQuotationSummary(
  row: Awaited<ReturnType<typeof listLeadQuotations>>[number],
) {
  return {
    id: row.id,
    leadId: row.leadId,
    quotationNumber: row.quotationNumber,
    version: row.version,
    groupId: row.groupId,
    parentQuotationId: row.parentQuotationId,
    status: row.status,
    validUntil: row.validUntil.toISOString(),
    subtotal: row.subtotal.toString(),
    total: row.total.toString(),
    approvalRequired: row.approvalRequired,
    approvalPending: Boolean(row.approvalRequired && row.pendingApproverUserId && !row.approvedAt),
    approvedAt: row.approvedAt?.toISOString() ?? null,
    approvedBy: row.approvedBy,
    createdBy: row.createdBy,
    sentAt: row.sentAt?.toISOString() ?? null,
    sentVia: row.sentVia,
    // Sent quotations always archive HTML on send; avoid loading the HTML blob in list views.
    hasSentCopy: Boolean(row.sentAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    itemCount: row._count.items,
  };
}

export function serializeQuotation(row: Awaited<ReturnType<typeof quotationDetail>>) {
  if (!row) return null;
  return {
    id: row.id,
    leadId: row.leadId,
    quotationNumber: row.quotationNumber,
    version: row.version,
    groupId: row.groupId,
    parentQuotationId: row.parentQuotationId,
    status: row.status,
    validUntil: row.validUntil.toISOString(),
    paymentTerms: row.paymentTerms,
    deliveryTerms: row.deliveryTerms,
    deliveryTimeDays: row.deliveryTimeDays,
    freightAmount: row.freightAmount.toString(),
    loadingCharges: row.loadingCharges.toString(),
    gstPercent: row.gstPercent.toString(),
    taxBreakup: row.taxBreakup,
    subtotal: row.subtotal.toString(),
    total: row.total.toString(),
    notes: row.notes,
    includesMtc: row.includesMtc,
    thirdPartyInspection: row.thirdPartyInspection,
    approvalRequired: row.approvalRequired,
    approvalPending: Boolean(row.approvalRequired && row.pendingApproverUserId && !row.approvedAt),
    approvedAt: row.approvedAt?.toISOString() ?? null,
    approvedBy: row.approvedBy,
    createdBy: row.createdBy
      ? {
          id: row.createdBy.id,
          name: row.createdBy.employee?.name?.trim() || row.createdBy.name,
          phone: row.createdBy.phone?.trim() || row.createdBy.employee?.phone?.trim() || null,
        }
      : row.createdBy,
    sentAt: row.sentAt?.toISOString() ?? null,
    sentVia: row.sentVia,
    hasSentCopy: "sentDocumentHtml" in row && Boolean((row as { sentDocumentHtml?: string | null }).sentDocumentHtml),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lead: row.lead
      ? {
          ...row.lead,
          advancePayment: row.lead.advancePayment?.toString() ?? "0",
        }
      : row.lead,
    plant: row.plant,
    parentQuotation: row.parentQuotation,
    items: row.items.map((item) => ({
      id: item.id,
      sortOrder: item.sortOrder,
      leadItemId: item.leadItemId,
      productId: item.productId,
      description: item.description,
      grade: item.grade,
      size: item.size,
      weightKg: item.weightKg?.toString() ?? null,
      qty: item.qty.toString(),
      uom: item.uom,
      listRate: item.listRate?.toString() ?? null,
      rate: item.rate.toString(),
      pricingBasis: item.pricingBasis,
      discountPct: item.discountPct?.toString() ?? null,
      amount: item.amount.toString(),
      gstPercent: item.gstPercent.toString(),
      expectedDeliveryDate: item.expectedDeliveryDate?.toISOString().slice(0, 10) ?? null,
      product: item.product,
      leadItem: item.leadItem
        ? {
            ...item.leadItem,
            expectedDeliveryDate: item.leadItem.expectedDeliveryDate?.toISOString().slice(0, 10) ?? null,
            gaugeThicknessMm: item.leadItem.gaugeThicknessMm?.toString() ?? null,
            estimatedWeight: item.leadItem.estimatedWeight?.toString() ?? null,
          }
        : null,
    })),
  };
}
