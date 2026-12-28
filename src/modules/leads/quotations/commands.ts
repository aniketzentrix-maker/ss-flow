import {
  assertReviewed, confirmApprovalReset, lockLeadPricing, lockQuotationPricing,
  recordApprovalReset, resetApproval,
} from "./pricing-guard";
import { formatRateLabel } from "@/lib/domain/uom";
import { leadScope } from "@/modules/leads/access";
import type { LeadItem, Prisma, QuotationItem } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import type { SessionUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { audit, nextNumber, notifyUsers, runCommand } from "@/lib/inventory/post";
import { allow, allowAny } from "@/modules/shared/allow";
import { addLeadActivity, recordLeadStatus } from "@/modules/leads/record";
import { canTransitionLead } from "@/modules/leads/status";
import { prisma } from "@/db";
import { isSmtpConfigured, sendEmail } from "@/lib/mail/send-email";
import { leadEmailSubject } from "@/modules/leads/lead-email";
import { queueCustomerNotification } from "@/modules/leads/customer-notify";
import { deliverCustomerNotificationById } from "@/modules/leads/deliver-customer-email";
import { defaultValidUntil } from "@/modules/leads/quotations/config";
import {
  computeLineAmountForUom,
  computeQuotationTotals,
  lineDiscountPct,
  quotationNeedsPricingApproval,
} from "@/modules/leads/quotations/pricing";
import { quotationDeskHref } from "@/modules/leads/quotations/desk-href";
import {
  explainMissingQuotationApprover,
  resolveQuotationPricingApprover,
  sessionCanApproveQuotationPricing,
  sessionSkipsQuotationPricingApproval,
} from "@/modules/leads/quotations/pricing-approval";
import {
  quotationCanRevise,
  quotationCanSend,
  quotationIsEditable,
  type QuotationSentVia,
} from "@/modules/leads/quotations/status";
import { quotationDetail, quotationDetailInclude, serializeQuotation } from "@/modules/leads/quotations/queries";
import { buildQuotationDocumentHtml } from "@/modules/leads/quotations/pdf-html";
import { saveSentDocumentHtml } from "@/modules/leads/quotations/sent-document-html";
import {
  buildLeadItemGradeColumn,
  buildLeadItemLineTitle,
  buildLeadItemSizeColumn,
} from "@/modules/leads/quotations/line-description";
import {
  assertLeadItemsPricedForFinalQuotation,
  leadItemHasSavedQuotationRate,
} from "@/modules/leads/quotations/pending-rates";
import { normalizeProductGst } from "@/lib/domain/gst";
import { resolveProductFieldConfig } from "@/lib/domain/product-spec-fields";
import { calculateLeadItemWeightKg } from "@/modules/leads/estimate-item-weight";

type Tx = Prisma.TransactionClient;

export type QuotationLineWrite = {
  leadItemId?: string;
  productId?: string;
  description?: string;
  grade?: string;
  size?: string;
  /** Manual total weight (kg) for customer PDF; blank until filled before send. */
  weightKg?: string;
  qty: string;
  uom: string;
  listRate?: string;
  rate: string;
  pricingBasis?: string;
  gstPercent?: string;
  expectedDeliveryDate?: string;
};

function parseOptionalWeightKg(value?: string | null): Decimal | null {
  const raw = value?.trim() ?? "";
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new AppError(400, "VALIDATION", "Each line weight must be a valid number in kg.");
  }
  return new Decimal(raw);
}

function parseOptionalDateOnly(value?: string | null): Date | null {
  if (!value?.trim()) return null;
  const parsed = new Date(value.trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function dateOnlyIso(value: Date | null | undefined): string | undefined {
  if (!value) return undefined;
  return value.toISOString().slice(0, 10);
}

export type QuotationHeaderWrite = {
  updatedAt?: string;
  confirmReset?: string;
  syncFromLead?: boolean;
  validUntil?: string;
  paymentTerms?: string;
  deliveryTerms?: string;
  deliveryTimeDays?: number;
  freightAmount?: string;
  loadingCharges?: string;
  gstPercent?: string;
  notes?: string;
  includesMtc?: boolean;
  thirdPartyInspection?: boolean;
  /** Updates lead.advancePayment (quotation PDF reads from lead). */
  advancePayment?: string;
  items?: QuotationLineWrite[];
};

function parseSpecs(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}

async function loadLeadForQuote(tx: Tx, leadId: string, session: SessionUser) {
  const lead = await tx.lead.findFirst({
    where: { id: leadId, ...leadScope(session, "manage") },
    include: {
      items: {
        orderBy: { id: "asc" },
        include: {
          product: { select: { name: true, code: true, grade: true, sellingPrice: true, taxRate: true } },
          parentProduct: { select: { name: true, sku: true, gstPercent: true } },
          productVariant: { select: { displayName: true, sku: true } },
        },
      },
    },
  });
  if (!lead) throw new AppError(404, "NOT_FOUND", "Lead not found.");
  if (!lead.items.length) throw new AppError(400, "VALIDATION", "Add requested items before creating a quotation.");
  return lead;
}

async function syncLeadItemPricesFromLines(tx: Tx, lines: QuotationLineWrite[] | undefined) {
  if (!lines?.length) return;
  const updates = lines.flatMap((line) => {
    if (!line.leadItemId) return [];
    const market = line.listRate?.trim();
    const offer = line.rate?.trim();
    const uom = line.uom?.trim();
    const qty = line.qty?.trim();
    if (!market && !offer && !uom && !qty) return [];
    return [
      tx.leadItem.update({
        where: { id: line.leadItemId },
        data: {
          ...(market ? { marketPrice: new Decimal(market) } : {}),
          ...(offer ? { priceOffered: new Decimal(offer) } : {}),
          ...(uom ? { uom } : {}),
          ...(qty ? { quantity: new Decimal(qty) } : {}),
          pricingBasis: line.pricingBasis || null,
        },
      }),
    ];
  });
  if (updates.length) await Promise.all(updates);
}

async function syncLeadItemPricesFromQuotationItems(
  tx: Tx,
  items: { leadItemId: string | null; listRate: Decimal | null; rate: Decimal }[],
) {
  const updates = items.flatMap((item) => {
    if (!item.leadItemId) return [];
    return [
      tx.leadItem.update({
        where: { id: item.leadItemId },
        data: {
          marketPrice: item.listRate ?? undefined,
          priceOffered: item.rate,
        },
      }),
    ];
  });
  if (updates.length) await Promise.all(updates);
}

function linesFromLeadItems(
  items: Awaited<ReturnType<typeof loadLeadForQuote>>["items"],
): QuotationLineWrite[] {
  // Use the lead's saved applied rate only. Never re-read live MaterialMaster.sellingPrice
  // so a later Product Master price change cannot rewrite an older lead quotation.
  // Callers that build a final quotation from lead items must assert pending rates first.
  return items.flatMap((item) => {
    if (!leadItemHasSavedQuotationRate(item)) return [];
    const list =
      item.marketPrice?.toString()?.trim() ||
      item.targetPrice?.toString()?.trim() ||
      "";
    const rate =
      item.priceOffered?.toString()?.trim() ||
      item.targetPrice?.toString()?.trim() ||
      item.marketPrice?.toString()?.trim() ||
      "";
    const lineSource = {
      itemDescription: item.itemDescription,
      specifications: item.specifications,
      sizeOrCapacity: item.sizeOrCapacity,
      mfgGrade: item.mfgGrade,
      gaugeThicknessMm: item.gaugeThicknessMm,
      product: item.product,
      parentProduct: item.parentProduct,
      productVariant: item.productVariant,
    };
    const gradeCol = buildLeadItemGradeColumn(lineSource);
    const sizeCol = buildLeadItemSizeColumn(lineSource);
    const gstFromProduct =
      item.parentProduct?.gstPercent != null
        ? normalizeProductGst(item.parentProduct.gstPercent.toString())
        : item.product?.taxRate != null
          ? normalizeProductGst(item.product.taxRate.toString())
          : "18";
    return [
      {
        leadItemId: item.id,
        productId: item.productId ?? undefined,
        description: buildLeadItemLineTitle(lineSource),
        grade: gradeCol === "—" ? undefined : gradeCol,
        size: sizeCol === "—" ? undefined : sizeCol,
        qty: item.quantity.toString(),
        uom: item.uom,
        listRate: list,
        rate,
        pricingBasis: item.pricingBasis ?? undefined,
        gstPercent: gstFromProduct,
        expectedDeliveryDate: dateOnlyIso(item.expectedDeliveryDate),
      },
    ];
  });
}

async function buildItemRows(tx: Tx, plantId: string, leadId: string, lines: QuotationLineWrite[]) {
  const rows: {
    id: string;
    sortOrder: number;
    leadItemId: string | null;
    productId: string | null;
    description: string | null;
    grade: string | null;
    size: string | null;
    weightKg: Decimal | null;
    qty: Decimal;
    uom: string;
    listRate: Decimal | null;
    rate: Decimal;
    pricingBasis: string | null;
    discountPct: Decimal | null;
    amount: Decimal;
    gstPercent: Decimal;
    expectedDeliveryDate: Date | null;
  }[] = [];

  const leadItemIds = [...new Set(lines.map((line) => line.leadItemId).filter((id): id is string => Boolean(id)))];
  const leadItems = leadItemIds.length
    ? await tx.leadItem.findMany({
        where: { leadId, id: { in: leadItemIds } },
        include: {
          product: { select: { name: true, code: true, grade: true, taxRate: true } },
          parentProduct: { select: { name: true, sku: true, gstPercent: true } },
          productVariant: { select: { displayName: true, sku: true } },
        },
      })
    : [];
  if (leadItems.length !== leadItemIds.length) {
    throw new AppError(400, "VALIDATION", "All quotation items must belong to this lead.");
  }
  const leadItemById = new Map(leadItems.map((row) => [row.id, row]));

  const provisionalProductIds = [
    ...new Set(
      lines
        .map((line) => line.productId ?? (line.leadItemId ? leadItemById.get(line.leadItemId)?.productId : null) ?? null)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const materials = provisionalProductIds.length
    ? await tx.materialMaster.findMany({
        where: { id: { in: provisionalProductIds }, plantId, active: true, salesAllowed: true },
        select: { id: true, taxRate: true },
      })
    : [];
  const materialById = new Map(materials.map((row) => [row.id, row]));

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let productId = line.productId ?? null;
    let description = line.description?.trim() || null;
    let grade = line.grade?.trim() || null;
    let size = line.size?.trim() || null;
    let expectedDeliveryDate = parseOptionalDateOnly(line.expectedDeliveryDate);
    let gstPercent = line.gstPercent ? normalizeProductGst(line.gstPercent) : null;

    if (line.leadItemId) {
      const leadItem = leadItemById.get(line.leadItemId);
      if (!productId) productId = leadItem?.productId ?? null;
      if (leadItem) {
        const lineSource = {
          itemDescription: leadItem.itemDescription,
          specifications: leadItem.specifications,
          sizeOrCapacity: leadItem.sizeOrCapacity,
          mfgGrade: leadItem.mfgGrade,
          gaugeThicknessMm: leadItem.gaugeThicknessMm,
          product: leadItem.product,
          parentProduct: leadItem.parentProduct,
          productVariant: leadItem.productVariant,
        };
        const gradeCol = buildLeadItemGradeColumn(lineSource);
        const sizeCol = buildLeadItemSizeColumn(lineSource);
        description = buildLeadItemLineTitle(lineSource);
        grade = gradeCol === "—" ? grade : gradeCol;
        size = sizeCol === "—" ? size : sizeCol;
        if (!expectedDeliveryDate && leadItem.expectedDeliveryDate) {
          expectedDeliveryDate = leadItem.expectedDeliveryDate;
        }
        if (!gstPercent) {
          gstPercent =
            leadItem.parentProduct?.gstPercent != null
              ? normalizeProductGst(leadItem.parentProduct.gstPercent.toString())
              : leadItem.product?.taxRate != null
                ? normalizeProductGst(leadItem.product.taxRate.toString())
                : null;
        }
      }
    }

    if (productId) {
      const product = materialById.get(productId);
      if (!product) throw new AppError(400, "VALIDATION", "Each line must reference an active sales product.");
      if (!gstPercent && product.taxRate != null) {
        gstPercent = normalizeProductGst(product.taxRate.toString());
      }
    }
    const listNum = line.listRate ? Number(line.listRate) : 0;
    const rateNum = Number(line.rate);
    if (!Number.isFinite(rateNum) || rateNum < 0) {
      throw new AppError(400, "VALIDATION", "Each line needs a valid rate.");
    }
    const quantityUom = line.uom?.trim() || leadItemById.get(line.leadItemId ?? "")?.uom || "PCS";
    const relatedLeadItem = line.leadItemId ? leadItemById.get(line.leadItemId) : null;
    const weightConfig = resolveProductFieldConfig(
      relatedLeadItem?.parentProduct ?? (relatedLeadItem?.product
        ? { name: relatedLeadItem.product.name, sku: relatedLeadItem.product.code }
        : null),
    );
    const weightCalculation = relatedLeadItem
      ? calculateLeadItemWeightKg({
          configId: weightConfig?.id ?? null,
          uom: quantityUom,
          quantity: line.qty,
          specs: Object.fromEntries(
            Object.entries(parseSpecs(relatedLeadItem.specifications)).map(([key, value]) => [
              key,
              String(value ?? ""),
            ]),
          ),
        })
      : null;
    const storedWeight = relatedLeadItem?.estimatedWeight?.toString() ?? null;
    const totalWeightKg =
      weightCalculation?.status === "calculated"
        ? weightCalculation.totalWeightKg
        : storedWeight && Number(storedWeight) > 0
          ? storedWeight
          : null;
    const amount = computeLineAmountForUom({
      qty: line.qty,
      rate: line.rate,
      quantityUom,
      pricingBasis: line.pricingBasis,
      totalWeightKg,
    });
    if (amount == null) {
      throw new AppError(400, "VALIDATION", "Cannot calculate this line amount from the selected quantity and price units.");
    }
    const resolvedGst = normalizeProductGst(gstPercent);
    // Prefer explicit PDF weight; otherwise auto-fill from estimated / calculated weight.
    const weightKg =
      parseOptionalWeightKg(line.weightKg) ??
      (totalWeightKg && Number(totalWeightKg) > 0 ? new Decimal(totalWeightKg) : null);
    rows.push({
      id: uuidv7(),
      sortOrder: i,
      leadItemId: line.leadItemId ?? null,
      productId,
      description,
      grade,
      size,
      weightKg,
      qty: new Decimal(line.qty),
      uom: quantityUom,
      listRate: line.listRate ? new Decimal(line.listRate) : null,
      rate: new Decimal(line.rate),
      pricingBasis: line.pricingBasis?.trim().toUpperCase() || null,
      discountPct: listNum > 0 ? new Decimal(lineDiscountPct(listNum, rateNum)) : null,
      amount: new Decimal(amount),
      gstPercent: new Decimal(resolvedGst),
      expectedDeliveryDate,
    });
  }
  return rows;
}

function dominantGstPercent(itemRows: { gstPercent: Decimal }[], fallback?: string) {
  const counts = new Map<string, number>();
  for (const row of itemRows) {
    const key = normalizeProductGst(row.gstPercent.toString());
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best = normalizeProductGst(fallback);
  let bestCount = -1;
  for (const [key, count] of counts) {
    if (count > bestCount) {
      best = key as "5" | "18";
      bestCount = count;
    }
  }
  return best;
}

function headerTotals(input: QuotationHeaderWrite, itemRows: { amount: Decimal; gstPercent: Decimal }[]) {
  const headerGst = input.gstPercent
    ? normalizeProductGst(input.gstPercent)
    : dominantGstPercent(itemRows, "18");
  const totals = computeQuotationTotals({
    lines: itemRows.map((row) => ({
      amount: row.amount.toString(),
      gstPercent: normalizeProductGst(row.gstPercent.toString()),
    })),
    freightAmount: input.freightAmount ?? "0",
    loadingCharges: input.loadingCharges ?? "0",
    gstPercent: headerGst,
  });
  return { ...totals, headerGst };
}

async function syncLeadAfterQuoteSend(
  tx: Tx,
  lead: { id: string; status: string; orderType: string | null },
  userId: string,
  quotationNumber: string,
  version: number,
  fromRevision: boolean,
) {
  const target: "QUOTATION_SENT" | "NEGOTIATION" | null = fromRevision || lead.status === "NEGOTIATION"
    ? "NEGOTIATION"
    : "QUOTATION_SENT";

  if (target && lead.status !== target && canTransitionLead(lead.status, target, { orderType: lead.orderType })) {
    // recordLeadStatus updates lead status + lastActivityAt once; activity skips a second lead write.
    await recordLeadStatus(tx, lead.id, userId, lead.status, target, `Quotation ${quotationNumber} v${version} sent`);
    await addLeadActivity(tx, {
      leadId: lead.id,
      userId,
      activityType: "quotation",
      description: `Quotation ${quotationNumber} (v${version}) marked sent; a copy was saved on this lead.`,
      skipLeadUpdate: true,
    });
    return;
  }

  await addLeadActivity(tx, {
    leadId: lead.id,
    userId,
    activityType: "quotation",
    description: `Quotation ${quotationNumber} (v${version}) marked sent; a copy was saved on this lead.`,
  });
}

// A removed lead item's archived quotation line has a null FK, just like a
// manual line. Use the exact recorded line IDs when reopening a sent copy.
async function revisionItems(tx: Tx, leadId: string, items: QuotationItem[]) {
  if (!items.some(line => !line.leadItemId)) return items;
  const events = await tx.auditEvent.findMany({
    where: { resource: "lead", resourceId: leadId, action: "lead.item_deleted" },
    select: { payload: true },
  });
  const removed = new Set<string>();
  for (const { payload } of events) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
    const ids = payload.quotationLineIds;
    if (Array.isArray(ids)) for (const id of ids) if (typeof id === "string") removed.add(id);
  }
  return items.filter(line => !removed.has(line.id));
}

function mapQuotationItemsToLines(
  items: {
    leadItemId: string | null;
    productId: string | null;
    description: string | null;
    grade: string | null;
    size: string | null;
    weightKg: Decimal | null;
    qty: Decimal;
    uom: string;
    listRate: Decimal | null;
    rate: Decimal;
    pricingBasis: string | null;
    gstPercent: Decimal | null;
    expectedDeliveryDate: Date | null;
  }[],
): QuotationLineWrite[] {
  return items.map((item) => ({
    leadItemId: item.leadItemId ?? undefined,
    productId: item.productId ?? undefined,
    description: item.description ?? undefined,
    grade: item.grade ?? undefined,
    size: item.size ?? undefined,
    weightKg: item.weightKg?.toString(),
    qty: item.qty.toString(),
    uom: item.uom,
    listRate: item.listRate?.toString(),
    rate: item.rate.toString(),
    pricingBasis: item.pricingBasis ?? undefined,
    gstPercent: normalizeProductGst(item.gstPercent?.toString()),
    expectedDeliveryDate: dateOnlyIso(item.expectedDeliveryDate),
  }));
}

/**
 * One quotation per lead: prefer an open draft, else the latest revisable quote.
 * Older duplicates (from before this rule) are ignored in favour of the newest.
 */
// Remove the linked draft lines before the LeadItem FK is cleared. Keep all
// remaining negotiated prices, manual lines, weights and discounts intact.
export async function removeDraftProduct(tx: Tx, session: SessionUser, leadId: string, itemId: string, confirmation?: string) {
  const drafts = await tx.quotation.findMany({
    where: { leadId, status: "DRAFT", items: { some: { leadItemId: itemId } } },
    include: { items: true }, orderBy: { id: "asc" },
  });
  confirmApprovalReset(drafts, confirmation, sessionSkipsQuotationPricingApproval(session));
  for (const quote of drafts) {
    const remaining = quote.items.filter(line => line.leadItemId !== itemId);
    if (!remaining.length) throw new AppError(409, "INVALID_STATE",
      "This is the only product on draft " + quote.quotationNumber + ". Add another product to the draft first.");
    const totals = headerTotals({
      freightAmount: quote.freightAmount.toString(), loadingCharges: quote.loadingCharges.toString(),
      gstPercent: quote.gstPercent.toString(),
    }, remaining);
    await tx.quotation.update({
      where: { id: quote.id },
      data: { ...resetApproval, subtotal: totals.subtotal, total: totals.total,
        taxBreakup: totals.taxBreakup as Prisma.InputJsonObject,
        items: { deleteMany: { leadItemId: itemId } } },
    });
    await recordApprovalReset(tx, quote, session.userId);
  }
  return drafts.map(quote => quote.quotationNumber);
}

// Lead edits and the draft update commit together. Sent quotations stay archived.
export async function refreshLeadPricing(
  tx: Tx, session: SessionUser, leadId: string, changed: Set<string>, confirmation?: string,
) {
  const drafts = await tx.quotation.findMany({
    where: { leadId, status: "DRAFT" }, orderBy: { id: "asc" },
    include: { items: { orderBy: { sortOrder: "asc" } } },
  });
  confirmApprovalReset(drafts, confirmation, sessionSkipsQuotationPricingApproval(session));
  if (!drafts.length) return;
  const lead = await loadLeadForQuote(tx, leadId, session);
  const fresh = linesFromLeadItems(lead.items);
  for (const quote of drafts) {
    const remaining = new Map(fresh.map(line => [line.leadItemId, line]));
    const lines = mapQuotationItemsToLines(quote.items).flatMap(line => {
      if (!line.leadItemId) return [line];
      const current = remaining.get(line.leadItemId);
      remaining.delete(line.leadItemId);
      if (!changed.has(line.leadItemId)) return [line];
      // A cleared rate must never fall back to the previous quoted price.
      return current ? [{ ...current, gstPercent: line.gstPercent }] : [];
    });
    lines.push(...remaining.values());
    const rows = await buildItemRows(tx, quote.plantId, leadId, lines);
    const totals = headerTotals({
      freightAmount: quote.freightAmount.toString(), loadingCharges: quote.loadingCharges.toString(),
      gstPercent: quote.gstPercent.toString(),
    }, rows);
    await tx.quotation.update({
      where: { id: quote.id },
      data: {
        ...resetApproval, subtotal: totals.subtotal, total: totals.total,
        taxBreakup: totals.taxBreakup as Prisma.InputJsonObject,
        items: { deleteMany: {}, create: rows },
      },
    });
    await recordApprovalReset(tx, quote, session.userId);
  }
}

// Protect requests that were already out of sync before approval resets were introduced.
async function checkLeadPricing(tx: Tx, leadId: string, quotationId: string) {
  const items = await tx.leadItem.findMany({ where: { leadId } });
  const lines = await tx.quotationItem.findMany({ where: { quotationId } });
  const issue = pricingIssue(items, lines);
  if (issue) throw new AppError(409, "CONFLICT", issue);
  return new Map(items.map(i => [i.id, i]));
}

function pricingIssue(items: LeadItem[], lines: QuotationItem[]) {
  if (!lines.length) return "The draft has no priced items. Check the prices on the lead.";
  const byId = new Map(items.map(i => [i.id, i]));
  for (const line of lines) {
    if (!line.leadItemId) continue;
    const item = byId.get(line.leadItemId);
    const offer = item?.priceOffered ?? item?.targetPrice ?? item?.marketPrice;
    const market = item?.marketPrice ?? item?.targetPrice;
    if (!item || !offer?.equals(line.rate) || (line.listRate && !market?.equals(line.listRate)) ||
        !item.quantity.equals(line.qty) || item.uom !== line.uom || item.pricingBasis !== line.pricingBasis) {
      return "The prices or items on the lead and draft are different. Update the draft before requesting approval.";
    }
    byId.delete(item.id);
  }
  return byId.size ? "Some lead items are missing from the draft. Check the prices on the lead." : null;
}

async function findReusableQuotationForLead(tx: Tx, leadId: string, plantId: string) {
  const rows = await tx.quotation.findMany({
    where: { leadId, plantId, status: { not: "SUPERSEDED" } },
    include: { items: { orderBy: { sortOrder: "asc" } } },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
  });
  if (!rows.length) return null;
  const draft = rows.find((row) => row.status === "DRAFT");
  if (draft) return draft;
  const revisable = rows.find((row) => quotationCanRevise(row.status));
  return revisable ?? rows[0] ?? null;
}

export async function createQuotationDraft(
  session: SessionUser,
  leadId: string,
  input: QuotationHeaderWrite & { fromQuotationId?: string },
  key: string | null,
) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "quotation.create",
    key,
    run: async (tx) => {
      await lockLeadPricing(tx, leadId);
      const lead = await loadLeadForQuote(tx, leadId, session);
      const plantId = lead.plantId;

      const sourcingFromLeadItems = !input.items?.length && !input.fromQuotationId;
      // Final quotation from lead: block entirely when any line is rate-pending.
      // Do this before writing quotation header/lines. Draft-lead saves stay untouched.
      if (sourcingFromLeadItems) {
        assertLeadItemsPricedForFinalQuotation(lead.items);
      }

      const existing = await findReusableQuotationForLead(tx, leadId, plantId);
      if (existing) {
        if (existing.status === "DRAFT" && (existing.pendingApproverUserId || existing.approvedAt)) {
          if (input.items?.length || input.fromQuotationId) {
            throw new AppError(409, "CONFLICT", "Open the existing draft to change prices.");
          }
          return { id: existing.id, quotationNumber: existing.quotationNumber, version: existing.version, reused: true as const };
        }
        const wasReopened = existing.status !== "DRAFT";
        if (wasReopened && !quotationCanRevise(existing.status) && existing.status !== "DRAFT") {
          throw new AppError(
            409,
            "INVALID_STATE",
            `This lead already has quotation ${existing.quotationNumber}. Reopen it to edit and re-send.`,
          );
        }

        let lines: QuotationLineWrite[];
        if (input.items?.length) {
          lines = input.items;
        } else if (input.fromQuotationId) {
          const source =
            input.fromQuotationId === existing.id
              ? existing
              : await tx.quotation.findFirst({
                  where: { id: input.fromQuotationId, leadId, plantId },
                  include: { items: { orderBy: { sortOrder: "asc" } } },
                });
          if (!source) throw new AppError(404, "NOT_FOUND", "Source quotation not found.");
          lines = mapQuotationItemsToLines(await revisionItems(tx, leadId, source.items));
        } else {
          const fresh = linesFromLeadItems(lead.items);
          const saved = new Map(existing.items.map(item => [item.leadItemId, item]));
          lines = fresh.map(line => ({
            ...line, weightKg: saved.get(line.leadItemId ?? null)?.weightKg?.toString(),
          }));
          const manual = await revisionItems(tx, leadId, existing.items.filter(item => !item.leadItemId));
          lines.push(...mapQuotationItemsToLines(manual));
        }

        const itemRows = await buildItemRows(tx, plantId, leadId, lines);
        const totals = headerTotals(
          {
            freightAmount: input.freightAmount ?? existing.freightAmount.toString(),
            loadingCharges: input.loadingCharges ?? existing.loadingCharges.toString(),
            gstPercent: input.gstPercent ?? existing.gstPercent?.toString(),
          },
          itemRows,
        );
        const hasOfferRates = quotationNeedsPricingApproval(
          itemRows.map((row) => ({
            listRate: row.listRate?.toString(),
            rate: row.rate.toString(),
          })),
        );
        const adminSkipsApproval = sessionSkipsQuotationPricingApproval(session);
        const approvalRequired = hasOfferRates && !adminSkipsApproval;
        const approvedAt = adminSkipsApproval && hasOfferRates ? new Date() : null;
        const approvedById = approvedAt ? session.userId : null;
        const validUntil = input.validUntil
          ? new Date(input.validUntil)
          : existing.validUntil.getTime() < Date.now()
            ? defaultValidUntil()
            : existing.validUntil;

        await tx.quotationItem.deleteMany({ where: { quotationId: existing.id } });
        await tx.quotation.update({
          where: { id: existing.id },
          data: {
            status: "DRAFT",
            validUntil,
            paymentTerms:
              input.paymentTerms !== undefined
                ? input.paymentTerms.trim() || null
                : existing.paymentTerms,
            deliveryTerms:
              input.deliveryTerms !== undefined
                ? input.deliveryTerms.trim() || null
                : existing.deliveryTerms,
            deliveryTimeDays:
              input.deliveryTimeDays !== undefined
                ? input.deliveryTimeDays
                : existing.deliveryTimeDays,
            freightAmount: new Decimal(
              input.freightAmount ?? existing.freightAmount.toString(),
            ),
            loadingCharges: new Decimal(
              input.loadingCharges ?? existing.loadingCharges.toString(),
            ),
            gstPercent: new Decimal(totals.headerGst),
            taxBreakup: totals.taxBreakup as Prisma.InputJsonObject,
            subtotal: new Decimal(totals.subtotal),
            total: new Decimal(totals.total),
            notes: input.notes !== undefined ? input.notes.trim() || null : existing.notes,
            includesMtc: input.includesMtc ?? existing.includesMtc,
            thirdPartyInspection:
              input.thirdPartyInspection ?? existing.thirdPartyInspection,
            approvalRequestedById: null,
            pendingApproverUserId: null,
            approvalRequired,
            approvedById,
            approvedAt,
            sentAt: null,
            sentVia: null,
            sentDocumentHtml: null,
            items: {
              create: itemRows.map(({ id: itemId, ...row }) => ({ id: itemId, ...row })),
            },
          },
        });

        // Collapse legacy duplicates so this lead keeps a single active quotation.
        await tx.quotation.updateMany({
          where: {
            leadId,
            plantId,
            id: { not: existing.id },
            status: { not: "SUPERSEDED" },
          },
          data: { status: "SUPERSEDED" },
        });

        if (
          wasReopened &&
          lead.status !== "NEGOTIATION" &&
          canTransitionLead(lead.status, "NEGOTIATION", { orderType: lead.orderType })
        ) {
          await recordLeadStatus(
            tx,
            leadId,
            session.userId,
            lead.status,
            "NEGOTIATION",
            `Reopened ${existing.quotationNumber} v${existing.version} for edit and re-send`,
          );
        }

        await addLeadActivity(tx, {
          leadId,
          userId: session.userId,
          activityType: "quotation",
          description: wasReopened
            ? `Reopened ${existing.quotationNumber} v${existing.version} for edit and re-send (same quotation).`
            : `Refreshed draft ${existing.quotationNumber} v${existing.version} (same quotation).`,
        });

        await audit(tx, {
          userId: session.userId,
          action: wasReopened ? "quotation.revise" : "quotation.refresh",
          resource: "quotation",
          resourceId: existing.id,
          payload: {
            leadId,
            quotationNumber: existing.quotationNumber,
            version: existing.version,
            reused: true,
          },
        });

        return {
          id: existing.id,
          quotationNumber: existing.quotationNumber,
          version: existing.version,
          reused: true as const,
        };
      }

      const version = 1;
      const groupId = uuidv7();
      const parentQuotationId: string | null = null;
      let lines = input.items && input.items.length > 0 ? input.items : linesFromLeadItems(lead.items);

      if (input.fromQuotationId) {
        const source = await tx.quotation.findFirst({
          where: { id: input.fromQuotationId, leadId, plantId },
          include: { items: { orderBy: { sortOrder: "asc" } } },
        });
        if (!source) throw new AppError(404, "NOT_FOUND", "Source quotation not found.");
        if (!input.items?.length) {
          lines = mapQuotationItemsToLines(await revisionItems(tx, leadId, source.items));
        }
      }

      const itemRows = await buildItemRows(tx, plantId, leadId, lines);
      const totals = headerTotals(input, itemRows);
      const hasOfferRates = quotationNeedsPricingApproval(
        itemRows.map((row) => ({
          listRate: row.listRate?.toString(),
          rate: row.rate.toString(),
        })),
      );
      const adminSkipsApproval = sessionSkipsQuotationPricingApproval(session);
      const approvalRequired = hasOfferRates && !adminSkipsApproval;
      const approvedAt = adminSkipsApproval && hasOfferRates ? new Date() : null;
      const approvedById = approvedAt ? session.userId : null;

      const quotationNumber = await nextNumber(tx, plantId, "QT");
      const validUntil = input.validUntil ? new Date(input.validUntil) : defaultValidUntil();
      const id = uuidv7();

      await tx.quotation.create({
        data: {
          id,
          plantId,
          leadId,
          quotationNumber,
          version,
          groupId,
          parentQuotationId,
          status: "DRAFT",
          validUntil,
          paymentTerms: input.paymentTerms?.trim() || null,
          deliveryTerms: input.deliveryTerms?.trim() || null,
          deliveryTimeDays: input.deliveryTimeDays ?? null,
          freightAmount: new Decimal(input.freightAmount ?? "0"),
          loadingCharges: new Decimal(input.loadingCharges ?? "0"),
          gstPercent: new Decimal(totals.headerGst),
          taxBreakup: totals.taxBreakup as Prisma.InputJsonObject,
          subtotal: new Decimal(totals.subtotal),
          total: new Decimal(totals.total),
          notes: input.notes?.trim() || null,
          includesMtc: input.includesMtc ?? false,
          thirdPartyInspection: input.thirdPartyInspection ?? false,
          approvalRequired,
          approvedById,
          approvedAt,
          createdById: session.userId,
          items: {
            create: itemRows.map(({ id: itemId, ...row }) => ({ id: itemId, ...row })),
          },
        },
      });

      await audit(tx, {
        userId: session.userId,
        action: "quotation.create",
        resource: "quotation",
        resourceId: id,
        payload: { leadId, quotationNumber, version },
      });

      return { id, quotationNumber, version, reused: false as const };
    },
  });
}

/** When a senior/admin changes pricing, notify the employee who created the lead. */
export async function notifyLeadCreatorOfSeniorPriceChange(
  tx: Tx,
  input: {
    session: SessionUser;
    plantId: string;
    leadId: string;
    leadNumber: string;
    leadCreatedById: string | null | undefined;
    quotationId?: string | null;
    summary: string;
  },
) {
  const creatorId = input.leadCreatedById?.trim();
  if (!creatorId || creatorId === input.session.userId) return;

  const isSeniorOfCreator = await sessionCanApproveQuotationPricing(tx, input.session, {
    plantId: input.plantId,
    createdById: creatorId,
  });
  if (!isSeniorOfCreator) return;

  await notifyUsers(tx, {
    userIds: [creatorId],
    type: "quotation.price_updated_by_senior",
    title: "Senior updated pricing on your lead",
    body: `${input.leadNumber} — ${input.session.name || "Senior"} changed ${input.summary}.`,
    href: quotationDeskHref(input.leadId, input.quotationId),
    payload: {
      leadId: input.leadId,
      quotationId: input.quotationId ?? null,
      updatedById: input.session.userId,
    },
  });
}

function quotationRatesChanged(
  previous: { leadItemId: string | null; rate: Decimal; listRate: Decimal | null }[],
  next: { leadItemId: string | null; rate: Decimal; listRate: Decimal | null }[],
) {
  const prevByLeadItem = new Map(
    previous
      .filter((row) => row.leadItemId)
      .map((row) => [
        row.leadItemId!,
        {
          rate: row.rate.toString(),
          listRate: row.listRate?.toString() ?? "",
        },
      ]),
  );
  if (previous.length !== next.length) return true;
  for (const row of next) {
    const key = row.leadItemId;
    if (!key) continue;
    const prev = prevByLeadItem.get(key);
    if (!prev) return true;
    if (prev.rate !== row.rate.toString()) return true;
    if (prev.listRate !== (row.listRate?.toString() ?? "")) return true;
  }
  return false;
}

export async function updateQuotationDraft(
  session: SessionUser,
  quotationId: string,
  input: QuotationHeaderWrite,
  key: string | null,
) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "quotation.update",
    key,
    run: async (tx) => {
      await lockQuotationPricing(tx, quotationId);
      const existing = await tx.quotation.findFirst({
        where: { id: quotationId, lead: leadScope(session, "manage") },
        include: {
          items: { orderBy: { sortOrder: "asc" } },
          lead: { select: { id: true, leadNumber: true, createdById: true } },
        },
      });
      if (!existing) throw new AppError(404, "NOT_FOUND", "Quotation not found.");
      if (!quotationIsEditable(existing.status)) {
        throw new AppError(409, "INVALID_STATE", "Only draft quotations can be edited.");
      }

      if (input.syncFromLead) {
        assertReviewed(existing, input.updatedAt);
        const lead = await loadLeadForQuote(tx, existing.leadId, session);
        assertLeadItemsPricedForFinalQuotation(lead.items);
        if (pricingIssue(lead.items, existing.items)) {
          await refreshLeadPricing(tx, session, lead.id, new Set(lead.items.map(i => i.id)), input.confirmReset);
        }
        return { id: quotationId };
      }

      // Header-only patch (extend past validity) — keep existing line items as-is.
      if (input.items === undefined) {
        if (!input.validUntil?.trim()) {
          throw new AppError(400, "VALIDATION", "Provide a new valid-until date or quotation lines.");
        }
        const nextValid = new Date(input.validUntil);
        if (Number.isNaN(nextValid.getTime()) || nextValid.getTime() <= Date.now()) {
          throw new AppError(400, "VALIDATION", "Choose a validity time in the future.");
        }
        await tx.quotation.update({
          where: { id: quotationId },
          data: { validUntil: nextValid },
        });
        await addLeadActivity(tx, {
          leadId: existing.leadId,
          userId: session.userId,
          activityType: "quotation",
          description: `Quotation validity extended to ${nextValid.toISOString()}.`,
        });
        return { id: quotationId };
      }

      const lead = await loadLeadForQuote(tx, existing.leadId, session);
      assertReviewed(existing, input.updatedAt);
      await checkLeadPricing(tx, existing.leadId, quotationId);
      const incoming = input.items;
      const coveredLeadItems = new Set(incoming.map((l) => l.leadItemId).filter(Boolean));
      const missingFromLead = lead.items.filter((item) => !coveredLeadItems.has(item.id));
      const mergedLines =
        missingFromLead.length > 0 ? [...incoming, ...linesFromLeadItems(missingFromLead)] : incoming;

      const itemRows = await buildItemRows(tx, existing.plantId, existing.leadId, mergedLines);
      const totals = headerTotals(input, itemRows);
      const hasOfferRates = quotationNeedsPricingApproval(
        itemRows.map((row) => ({
          listRate: row.listRate?.toString(),
          rate: row.rate.toString(),
        })),
      );
      const adminSkipsApproval = sessionSkipsQuotationPricingApproval(session);
      const ratesChanged = quotationRatesChanged(existing.items, itemRows);
      const pricingChanged = ratesChanged || existing.items.some((line, i) => {
        const next = itemRows[i];
        return !next || line.leadItemId !== next.leadItemId || line.productId !== next.productId ||
          !line.rate.equals(next.rate) || !line.qty.equals(next.qty) || line.uom !== next.uom ||
          line.pricingBasis !== next.pricingBasis || !line.gstPercent.equals(next.gstPercent) ||
          !line.amount.equals(next.amount);
      }) || !existing.freightAmount.equals(input.freightAmount ?? "0") ||
        !existing.loadingCharges.equals(input.loadingCharges ?? "0");
      if (pricingChanged) {
        confirmApprovalReset([existing], input.confirmReset, adminSkipsApproval);
        await recordApprovalReset(tx, existing, session.userId);
        await audit(tx, { userId: session.userId, resource: "quotation", resourceId: quotationId,
          action: "quotation.pricing_changed", payload: {
            before: existing.items.map(i => ({ itemId: i.leadItemId, rate: i.rate.toFixed(2) })),
            after: itemRows.map(i => ({ itemId: i.leadItemId, rate: i.rate.toFixed(2) })),
          } });
      }
      const approval = pricingChanged ? {
        ...resetApproval, approvalRequired: hasOfferRates && !adminSkipsApproval,
        ...(adminSkipsApproval && hasOfferRates ? { approvedAt: new Date(), approvedById: session.userId } : {}),
      } : {};

      await tx.quotationItem.deleteMany({ where: { quotationId } });
      await tx.quotation.update({
        where: { id: quotationId },
        data: {
          validUntil: input.validUntil ? new Date(input.validUntil) : existing.validUntil,
          paymentTerms: input.paymentTerms?.trim() || null,
          deliveryTerms: input.deliveryTerms?.trim() || null,
          deliveryTimeDays: input.deliveryTimeDays ?? null,
          freightAmount: new Decimal(input.freightAmount ?? "0"),
          loadingCharges: new Decimal(input.loadingCharges ?? "0"),
          gstPercent: new Decimal(totals.headerGst),
          taxBreakup: totals.taxBreakup as Prisma.InputJsonObject,
          subtotal: new Decimal(totals.subtotal),
          total: new Decimal(totals.total),
          notes: input.notes?.trim() || null,
          includesMtc: input.includesMtc ?? false,
          thirdPartyInspection: input.thirdPartyInspection ?? false,
          ...approval,
          items: {
            create: itemRows,
          },
        },
      });

      if (pricingChanged) await syncLeadItemPricesFromLines(tx, mergedLines);

      if (input.advancePayment !== undefined) {
        const advance = input.advancePayment.trim() || "0";
        await tx.lead.update({
          where: { id: existing.leadId },
          data: { advancePayment: new Decimal(advance) },
        });
      }

      await addLeadActivity(tx, {
        leadId: existing.leadId,
        userId: session.userId,
        activityType: "quotation",
        description: "Quotation draft pricing saved on lead items (market & offer rates).",
      });

      if (ratesChanged) {
        await notifyLeadCreatorOfSeniorPriceChange(tx, {
          session,
          plantId: existing.plantId,
          leadId: existing.lead.id,
          leadNumber: existing.lead.leadNumber,
          leadCreatedById: existing.lead.createdById,
          quotationId,
          summary: `pricing on ${existing.quotationNumber} v${existing.version}`,
        });
      }

      return { id: quotationId };
    },
  });
}

export async function requestQuotationPricingApproval(
  session: SessionUser,
  quotationId: string,
  key: string | null,
  updatedAt: string,
) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "quotation.request_approval",
    key,
    run: async (tx) => {
      await lockQuotationPricing(tx, quotationId);
      const quote = await tx.quotation.findFirst({
        where: { id: quotationId, lead: leadScope(session, "manage") },
        select: {
          id: true,
          plantId: true,
          leadId: true,
          status: true,
          approvedAt: true,
          pendingApproverUserId: true,
          updatedAt: true,
          createdById: true,
          quotationNumber: true,
          version: true,
        },
      });
      if (!quote) throw new AppError(404, "NOT_FOUND", "Quotation not found.");
      if (quote.status !== "DRAFT") {
        throw new AppError(409, "INVALID_STATE", "Only draft quotations can request price approval.");
      }
      if (quote.approvedAt) {
        throw new AppError(409, "INVALID_STATE", "This quotation pricing is already approved.");
      }
      assertReviewed(quote, updatedAt);
      if (quote.pendingApproverUserId) {
        throw new AppError(409, "CONFLICT", "A price request is already pending for this quotation.");
      }
      await checkLeadPricing(tx, quote.leadId, quotationId);

      // Prefer the requester's Reporting to (Neelam → Vishal), not a random plant manager.
      const target = await resolveQuotationPricingApprover(tx, quote, {
        preferUserId: session.userId,
      });
      if (!target?.userId) {
        throw new AppError(
          409,
          "NO_APPROVER",
          await explainMissingQuotationApprover(tx, quote, {
            preferUserId: session.userId,
          }),
        );
      }
      if (target.userId === session.userId) {
        throw new AppError(
          409,
          "INVALID_STATE",
          "You cannot request price approval from yourself. Ask admin to set a reporting manager.",
        );
      }

      await tx.quotation.update({
        where: { id: quotationId },
        data: {
          approvalRequired: true,
          approvalRequestedById: session.userId,
          pendingApproverUserId: target.userId,
        },
      });

      await notifyUsers(tx, {
        userIds: [target.userId],
        type: "quotation.pending_approval",
        title: "Price approval request",
        body: `${quote.quotationNumber} v${quote.version} — ${session.name || "Employee"} requested pricing approval.`,
        href: quotationDeskHref(quote.leadId, quotationId),
        payload: { quotationId, leadId: quote.leadId, requestedById: session.userId },
      });

      await addLeadActivity(tx, {
        leadId: quote.leadId,
        userId: session.userId,
        activityType: "quotation",
        description: `Price approval requested for ${quote.quotationNumber} v${quote.version} (sent to ${target.name}).`,
      });

      await audit(tx, {
        userId: session.userId,
        action: "quotation.request_approval",
        resource: "quotation",
        resourceId: quotationId,
        payload: { approverUserId: target.userId, source: target.source },
      });

      return {
        id: quotationId,
        notified: true as const,
        approver: { userId: target.userId, name: target.name, source: target.source },
      };
    },
  });
}

/** Pending approvers can change offer rates only. Rebuild amounts from stored
 * quantities and terms and keep the same quotation lines and approval request. */
export async function updatePendingOfferRates(
  session: SessionUser,
  quotationId: string,
  input: { updatedAt: string; items: { id: string; rate: string }[] },
  key: string | null,
) {
  allowAny(session, "quotation.approve", "lead.manage");
  return runCommand({
    userId: session.userId, route: "quotation.review-rates", key,
    run: async tx => {
      await lockQuotationPricing(tx, quotationId);
      const pending = {
        id: quotationId, status: "DRAFT", approvalRequired: true, approvedAt: null,
        pendingApproverUserId: session.userId, lead: leadScope(session),
      };
      const quote = await tx.quotation.findFirst({
        where: pending,
        include: {
          items: { orderBy: { sortOrder: "asc" } },
          lead: { select: { leadNumber: true } },
        },
      });
      const requester = quote?.approvalRequestedById;
      if (!quote || !requester || requester === session.userId) {
        throw new AppError(404, "NOT_FOUND", "You have no pending price request for this quotation. Refresh the page.");
      }
      assertReviewed(quote, input.updatedAt);
      const leadItems = await checkLeadPricing(tx, quote.leadId, quotationId);

      const changes = new Map<string, Decimal>();
      for (const { id, rate } of input.items) {
        if (changes.has(id) || !/^\d{1,16}(\.\d{1,2})?$/.test(rate) || Number(rate) <= 0) {
          throw new AppError(400, "VALIDATION", "Enter a positive rate with up to two decimal places per item.");
        }
        changes.set(id, new Decimal(rate));
      }
      const lines = mapQuotationItemsToLines(quote.items);
      const changed: number[] = [];
      for (const [i, item] of quote.items.entries()) {
        const rate = changes.get(item.id);
        if (!rate) continue;
        changes.delete(item.id);
        if (!rate.equals(item.rate)) {
          lines[i].rate = rate.toString();
          changed.push(i);
        }
      }
      if (changes.size) throw new AppError(400, "VALIDATION", "Select items from this quotation only.");
      if (!changed.length) return { id: quotationId, changed: 0 };

      const rows = await buildItemRows(tx, quote.plantId, quote.leadId, changed.map(i => lines[i]));
      const amounts = new Map(changed.map((itemIndex, i) => [itemIndex, rows[i].amount]));
      const totals = headerTotals({
        gstPercent: quote.gstPercent.toString(),
        freightAmount: quote.freightAmount.toString(),
        loadingCharges: quote.loadingCharges.toString(),
      }, quote.items.map((item, index) => ({
        amount: amounts.get(index) ?? item.amount, gstPercent: item.gstPercent,
      })));
      const saved = await tx.quotation.updateMany({
        where: { ...pending, approvalRequestedById: requester, updatedAt: quote.updatedAt },
        data: { subtotal: totals.subtotal, total: totals.total, taxBreakup: totals.taxBreakup as Prisma.InputJsonObject },
      });
      if (!saved.count) throw new AppError(409, "CONFLICT", "Approval request changed. Refresh before saving.");

      const details = [];
      for (const [index, row] of rows.entries()) {
        const item = quote.items[changed[index]];
        await tx.quotationItem.update({
          where: { id: item.id },
          data: { rate: row.rate, amount: row.amount, discountPct: row.discountPct },
        });
        if (item.leadItemId) {
          const current = leadItems.get(item.leadItemId)!;
          const result = await tx.leadItem.updateMany({
            where: {
              id: current.id, leadId: quote.leadId, priceOffered: current.priceOffered,
              marketPrice: current.marketPrice, targetPrice: current.targetPrice,
              quantity: current.quantity, uom: current.uom, pricingBasis: current.pricingBasis,
            },
            data: { priceOffered: row.rate },
          });
          if (!result.count) throw new AppError(409, "CONFLICT", "The lead item changed. Refresh the page and check the latest price.");
        }
        details.push({
          itemId: item.id, product: row.description || item.description || "Item",
          line: item.sortOrder + 1,
          unit: formatRateLabel({ pricingBasis: item.pricingBasis, quantityUom: item.uom }),
          before: (item.leadItemId ? leadItems.get(item.leadItemId)?.priceOffered ?? item.rate : item.rate).toFixed(2),
          after: row.rate.toFixed(2),
        });
      }
      const summary = details.map(d => `#${d.line} ${d.product} (${d.unit}) ₹${d.before} → ₹${d.after}`).join(", ");
      const description = `${session.name} changed offer rates on ${quote.lead.leadNumber} · ${quote.quotationNumber}. ${summary}`;
      await addLeadActivity(tx, {
        leadId: quote.leadId, userId: session.userId, activityType: "quotation", description,
      });
      await audit(tx, {
        userId: session.userId, action: "quotation.review_rates", resource: "quotation",
        resourceId: quotationId, payload: { requester, details },
      });
      await notifyUsers(tx, {
        userIds: [requester], type: "quotation.price_updated_by_senior",
        title: `Price changed on ${quote.lead.leadNumber}`, body: description,
        href: quotationDeskHref(quote.leadId, quotationId),
        payload: { leadId: quote.leadId, quotationId, updatedById: session.userId, details },
      });
      return { id: quotationId, changed: changed.length };
    },
  });
}

export async function approveQuotation(session: SessionUser, quotationId: string, key: string | null, reviewedAt?: string) {
  allowAny(session, "quotation.approve", "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "quotation.approve",
    key,
    run: async (tx) => {
      await lockQuotationPricing(tx, quotationId);
      const quote = await tx.quotation.findFirst({
        where: {
          id: quotationId, lead: leadScope(session),
          ...(sessionSkipsQuotationPricingApproval(session) ? {} : { pendingApproverUserId: session.userId }),
        },
        include: { lead: { select: { createdById: true, transfers: { select: { userId: true } } } } },
      });
      if (!quote) throw new AppError(404, "NOT_FOUND", "This quotation is unavailable for approval. Refresh the page.");
      if (quote.status !== "DRAFT") throw new AppError(409, "INVALID_STATE", "Only draft quotations can be approved.");
      if (quote.approvedAt) {
        throw new AppError(409, "INVALID_STATE", "This quotation is already approved.");
      }
      const canApprove = await sessionCanApproveQuotationPricing(tx, session, {
        id: quote.id,
        plantId: quote.plantId,
        createdById: quote.createdById,
        approvalRequestedById: quote.approvalRequestedById,
        pendingApproverUserId: quote.pendingApproverUserId,
      });
      if (!canApprove) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Only the employee's senior (or admin) can approve quotation pricing.",
        );
      }
      if (reviewedAt || !sessionSkipsQuotationPricingApproval(session)) assertReviewed(quote, reviewedAt);
      await checkLeadPricing(tx, quote.leadId, quotationId);
      const approved = await tx.quotation.updateMany({
        where: { id: quotationId, updatedAt: quote.updatedAt, status: "DRAFT", approvedAt: null },
        data: {
          approvedById: session.userId,
          approvedAt: new Date(),
          approvalRequired: false,
          approvalRequestedById: null,
          pendingApproverUserId: null,
        },
      });
      if (!approved.count) throw new AppError(409, "CONFLICT", "Quotation changed. Refresh before approving.");
      await addLeadActivity(tx, {
        leadId: quote.leadId,
        userId: session.userId,
        activityType: "quotation",
        description: `Pricing approved for ${quote.quotationNumber} v${quote.version}. Quotation can be sent.`,
      });
      await audit(tx, {
        userId: session.userId,
        action: "quotation.approve",
        resource: "quotation",
        resourceId: quotationId,
      });

      const recipients = [quote.lead.createdById, ...quote.lead.transfers.map(t => t.userId)]
        .filter((id): id is string => !!id && id !== session.userId);
      if (recipients.length) {
        await notifyUsers(tx, {
          userIds: recipients,
          type: "quotation.approved",
          title: "Quotation pricing approved",
          body: `${quote.quotationNumber} v${quote.version} — pricing approved. You can mark the quotation sent.`,
          href: quotationDeskHref(quote.leadId, quotationId),
          payload: { quotationId, leadId: quote.leadId },
        });
      }

      return { id: quotationId };
    },
  });
}

export async function sendQuotation(
  session: SessionUser,
  quotationId: string,
  input: { sentVia: QuotationSentVia; toEmail?: string; directVersion?: string },
  key: string | null,
) {
  allow(session, "lead.manage");

  const direct = Boolean(input.directVersion);
  if (direct) {
    allow(session, "lead.direct_order");
    allow(session, "lead.convert");
    if (process.env.SMTP_LOG_ONLY === "1") throw new AppError(503, "SMTP_LOG_ONLY", "Email delivery is disabled in log-only mode.");
  }
  if (input.sentVia === "EMAIL" && !isSmtpConfigured()) {
    throw new AppError(
      503,
      "SMTP_NOT_CONFIGURED",
      "Email sending is not configured. Set SMTP_HOST, SMTP_FROM, SMTP_USER, and SMTP_PASSWORD (Gmail App Password), then restart the server.",
    );
  }

  // Resolve document parties before opening the write transaction. Those lookups use
  // separate database connections and can otherwise exhaust the transaction timeout.
  let directDocument: string | undefined;
  if (direct && key) {
    const previous = await prisma.idempotencyKey.findUnique({
      where: { userId_route_key: { userId: session.userId, route: "quotation.direct_send", key } },
    });
    if (!previous) {
      const snapshot = await quotationDetail(quotationId, session);
      if (!snapshot) throw new AppError(404, "NOT_FOUND", "Quotation not found.");
      assertReviewed(snapshot, input.directVersion);
      directDocument = await buildQuotationDocumentHtml(snapshot, {
        archived: true, sentAt: new Date(), sentVia: input.sentVia, crmUserId: session.userId,
      });
    }
  }

  return runCommand({
    userId: session.userId,
    route: direct ? "quotation.direct_send" : "quotation.send",
    serializeRetries: direct,
    txOpts: direct ? { maxWait: 15_000, timeout: 60_000 } : undefined,
    key,
    run: async (tx) => {
      await lockQuotationPricing(tx, quotationId);
      const quote = await tx.quotation.findFirst({
        where: { id: quotationId, lead: leadScope(session, "manage") },
        include: quotationDetailInclude,
      });
      if (!quote) throw new AppError(404, "NOT_FOUND", "Quotation not found.");
      if (!quotationCanSend(quote.status)) {
        throw new AppError(409, "INVALID_STATE", "Only draft quotations can be sent.");
      }
      if (direct) {
        assertReviewed(quote, input.directVersion);
        if (quote.pendingApproverUserId || quote.createdById !== session.userId ||
            quote.lead.email !== input.toEmail || input.sentVia !== "EMAIL") {
          throw new AppError(409, "CONFLICT", "Check the quotation and customer email before sending.");
        }
        await audit(tx, { userId: session.userId, action: "quotation.direct_order", resource: "quotation",
          resourceId: quotationId, payload: { leadId: quote.leadId, total: quote.total.toString() } });
      }
      if (!quote.approvedAt) {
        if (direct || sessionSkipsQuotationPricingApproval(session)) {
          await tx.quotation.update({
            where: { id: quotationId },
            data: {
              approvedById: session.userId,
              approvedAt: new Date(),
              approvalRequired: false,
              approvalRequestedById: null,
              pendingApproverUserId: null,
            },
          });
        } else {
          throw new AppError(
            409,
            "APPROVAL_REQUIRED",
            "Senior must approve pricing before sending to customer. Use Request price approval first.",
          );
        }
      }
      await checkLeadPricing(tx, quote.leadId, quotationId);
      if (quote.validUntil.getTime() < Date.now()) {
        throw new AppError(409, "EXPIRED", "Valid-until date is in the past. Update validity before sending.");
      }

      const fromRevision = Boolean(quote.parentQuotationId);
      const sentAt = new Date();
      const sentDocumentHtml = directDocument ?? await buildQuotationDocumentHtml(quote, {
        archived: true,
        sentAt,
        sentVia: input.sentVia,
        crmUserId: session.userId,
      });
      await tx.quotation.update({
        where: { id: quotationId },
        data: {
          status: direct ? "EMAIL_PENDING" : "SENT",
          sentAt: direct ? null : sentAt,
          sentVia: input.sentVia,
        },
      });
      await saveSentDocumentHtml(tx, quotationId, sentDocumentHtml);

      if (!direct) await syncLeadItemPricesFromQuotationItems(tx, quote.items);
      if (!direct) await syncLeadAfterQuoteSend(
        tx,
        quote.lead,
        session.userId,
        quote.quotationNumber,
        quote.version,
        fromRevision,
      );

      const leadStatusBeforeSend = quote.lead.status;
      let emailNotificationId: string | null = null;
      let emailTo: string | null = null;
      if (input.sentVia === "EMAIL") {
        const override = input.toEmail?.trim() ?? "";
        const leadEmail = quote.lead.email?.trim() ?? "";
        const toEmail = override || leadEmail;
        if (!toEmail) {
          throw new AppError(
            400,
            "VALIDATION",
            "Enter a customer email address to send this quotation by email.",
          );
        }
        if (override && override.toLowerCase() !== leadEmail.toLowerCase()) {
          await tx.lead.update({
            where: { id: quote.leadId },
            data: { email: override },
          });
        }
        emailTo = toEmail;
        const total = quote.total.toString();
        const message =
          `Dear ${quote.lead.customerName},\n\n` +
          `Please find our quotation ${quote.quotationNumber} (version ${quote.version}) for your enquiry ${quote.lead.leadNumber}.\n` +
          `Quoted total (incl. charges as per quote): ₹${total}.\n\n` +
          `The quotation document is attached to this email. Contact us for any clarifications.\n\n` +
          `Regards,\nSS Metals`;
        emailNotificationId = direct ? (await tx.customerNotification.create({
          data: { id: uuidv7(), leadId: quote.leadId, plantId: quote.plantId, channel: "email", status: "ready_direct", message },
        })).id : await queueCustomerNotification(tx, {
          plantId: quote.plantId,
          leadId: quote.leadId,
          channel: "email",
          message,
          toEmail,
          subject: leadEmailSubject(quote.lead.leadNumber, `Quotation ${quote.quotationNumber}`),
          quotationId,
        });
      }

      return {
        id: quotationId,
        status: "SENT" as const,
        emailNotificationId,
        emailTo,
        leadId: quote.leadId,
        leadStatusBeforeSend,
      };
    },
  }).then(async (result) => {
    if (!result.emailNotificationId) {
      return { id: result.id, status: result.status };
    }

    if (direct) {
      const claim = await prisma.customerNotification.updateMany({
        where: { id: result.emailNotificationId, status: { in: ["ready_direct", "failed"] } },
        data: { status: "sending" },
      });
      let receipt: { messageId: string } | undefined;
      if (!claim.count) {
        const sent = await prisma.customerNotification.findUnique({ where: { id: result.emailNotificationId } });
        if (sent?.status === "sent") return { id: result.id, status: result.status };
        if (sent?.status === "delivered_direct") {
          receipt = { messageId: sent.providerRef ?? "" };
        } else {
          throw new AppError(409, "EMAIL_PENDING", "Email delivery is not confirmed yet. Check again before continuing.");
        }
      }
      if (!receipt) try {
        const quote = await quotationDetail(result.id, session);
        if (!quote || quote.status !== "EMAIL_PENDING" || quote.sentVia !== "EMAIL" || !result.emailTo) {
          throw new Error("The quotation has changed. Check the lead.");
        }
        const { buildQuotationPdfBuffer } = await import("./quotation-pdfkit");
        const pdf = await buildQuotationPdfBuffer(quote, { archived: true, sentAt: quote.sentAt ?? undefined,
          sentVia: "EMAIL", crmUserId: session.userId });
        receipt = await sendEmail({
          to: result.emailTo, subject: leadEmailSubject(quote.lead.leadNumber, "Quotation " + quote.quotationNumber),
          text: "Dear " + quote.lead.customerName + ",\n\nPlease find your quotation attached.\n\nRegards,\nSS Metals",
          attachments: [{ filename: quote.quotationNumber.replace(/[^\w-]/g, "-") + ".pdf", content: pdf, contentType: "application/pdf" }],
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Email delivery failed.";
        await prisma.customerNotification.update({ where: { id: result.emailNotificationId },
          data: { status: "failed", errorDetail: detail.slice(0, 500) } });
        throw new AppError(502, "EMAIL_FAILED", detail);
      }
      if (claim.count) {
        await prisma.customerNotification.update({ where: { id: result.emailNotificationId },
          data: { status: "delivered_direct", providerRef: receipt.messageId, errorDetail: null } });
      }
      const notificationId = result.emailNotificationId;
      await prisma.$transaction(async tx => {
        const delivered = await tx.quotation.update({
          where: { id: result.id, status: "EMAIL_PENDING" },
          data: { status: "SENT", sentAt: new Date() },
          include: { lead: { select: { id: true, status: true, orderType: true } } },
        });
        await tx.customerNotification.update({ where: { id: notificationId },
          data: { status: "sent", sentAt: delivered.sentAt, providerRef: receipt.messageId, errorDetail: null } });
        await syncLeadAfterQuoteSend(tx, delivered.lead, session.userId, delivered.quotationNumber, delivered.version, false);
      }, { maxWait: 15_000, timeout: 60_000 });
      return { id: result.id, status: result.status };
    }
    try {
      await deliverCustomerNotificationById(result.emailNotificationId);
      return { id: result.id, status: result.status, emailTo: result.emailTo };
    } catch (error) {
      // Keep draft editable — do not leave a false "sent" when SMTP failed.
      await prisma.quotation.update({
        where: { id: result.id },
        data: {
          status: "DRAFT",
          sentAt: null,
          sentVia: null,
          sentDocumentHtml: null,
        },
      });
      const lead = await prisma.lead.findFirst({
        where: { id: result.leadId },
        select: { status: true },
      });
      if (
        lead &&
        result.leadStatusBeforeSend &&
        lead.status !== result.leadStatusBeforeSend &&
        (lead.status === "QUOTATION_SENT" || lead.status === "NEGOTIATION")
      ) {
        await prisma.lead.update({
          where: { id: result.leadId },
          data: { status: result.leadStatusBeforeSend },
        });
      }
      const detail = error instanceof Error ? error.message : "Email send failed.";
      throw new AppError(
        502,
        "EMAIL_FAILED",
        `Could not email quotation${result.emailTo ? ` to ${result.emailTo}` : ""}: ${detail}`,
      );
    }
  });
}

/**
 * Reopen the same quotation as DRAFT so rates/weight can be edited and re-sent
 * without creating a new version each time.
 */
export async function reviseQuotation(session: SessionUser, quotationId: string, key: string | null) {
  allow(session, "lead.manage");
  return runCommand({
    userId: session.userId,
    route: "quotation.revise",
    key,
    run: async (tx) => {
      await lockQuotationPricing(tx, quotationId);
      const source = await tx.quotation.findFirst({
        where: { id: quotationId, lead: leadScope(session, "manage") },
        include: {
          items: true,
          lead: { select: { id: true, status: true, orderType: true } },
        },
      });
      if (!source) throw new AppError(404, "NOT_FOUND", "Quotation not found.");
      if (!quotationCanRevise(source.status)) {
        throw new AppError(409, "INVALID_STATE", "Only sent or expired quotations can be edited for re-send.");
      }

      const validUntil =
        source.validUntil.getTime() < Date.now() ? defaultValidUntil() : source.validUntil;
      const remaining = await revisionItems(tx, source.leadId, source.items);
      const changed = remaining.length !== source.items.length;
      if (changed && !remaining.length) throw new AppError(409, "INVALID_STATE",
        "All quoted products were removed. Generate a quotation from the current lead items.");
      const totals = changed ? headerTotals({
        freightAmount: source.freightAmount.toString(), loadingCharges: source.loadingCharges.toString(),
        gstPercent: source.gstPercent.toString(),
      }, remaining) : null;

      await tx.quotation.update({
        where: { id: source.id },
        data: {
          ...(totals ? {
            ...resetApproval, subtotal: totals.subtotal, total: totals.total,
            taxBreakup: totals.taxBreakup as Prisma.InputJsonObject,
            items: { deleteMany: { id: { notIn: remaining.map(line => line.id) } } },
          } : {}),
          status: "DRAFT",
          validUntil,
          sentAt: null,
          sentVia: null,
          sentDocumentHtml: null,
        },
      });

      await tx.quotation.updateMany({
        where: {
          leadId: source.leadId,
          plantId: source.plantId,
          id: { not: source.id },
          status: { not: "SUPERSEDED" },
        },
        data: { status: "SUPERSEDED" },
      });

      if (
        source.lead.status !== "NEGOTIATION" &&
        canTransitionLead(source.lead.status, "NEGOTIATION", { orderType: source.lead.orderType })
      ) {
        await recordLeadStatus(
          tx,
          source.lead.id,
          session.userId,
          source.lead.status,
          "NEGOTIATION",
          `Reopened ${source.quotationNumber} v${source.version} for edit and re-send`,
        );
      }

      await addLeadActivity(tx, {
        leadId: source.leadId,
        userId: session.userId,
        activityType: "quotation",
        description: `Reopened ${source.quotationNumber} v${source.version} for edit and re-send (same quotation).`,
      });

      return { id: source.id, version: source.version };
    },
  });
}

export async function markQuotationAccepted(tx: Tx, quotationId: string, userId: string) {
  const quote = await tx.quotation.findUnique({ where: { id: quotationId } });
  if (!quote) return;
  if (quote.status === "ACCEPTED") return;
  if (quote.status !== "SENT" && quote.status !== "DRAFT") return;
  await tx.quotation.update({
    where: { id: quotationId },
    data: { status: "ACCEPTED" },
  });
  await addLeadActivity(tx, {
    leadId: quote.leadId,
    userId,
    activityType: "quotation",
    description: `Quotation ${quote.quotationNumber} v${quote.version} accepted on conversion.`,
  });
}

export async function getQuotationForSession(session: SessionUser, id: string) {
  allow(session, "lead.view");
  const row = await quotationDetail(id, session);
  if (!row) throw new AppError(404, "NOT_FOUND", "Quotation not found.");
  const issue = row.status === "DRAFT"
    ? pricingIssue(await prisma.leadItem.findMany({ where: { leadId: row.leadId } }), row.items)
    : null;
  return { ...serializeQuotation(row), pricingIssue: issue };
}
