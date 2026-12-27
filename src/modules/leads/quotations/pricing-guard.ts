import { createHash } from "node:crypto";
import type { LeadItem, Prisma, Quotation } from "@prisma/client";
import { AppError } from "@/lib/errors";
import { audit } from "@/lib/inventory/post";
import { parseSpecifications } from "../parse-specifications";
import { addLeadActivity } from "../record";

type Tx = Prisma.TransactionClient;

// All pricing writers take the same transaction lock before reading editable state.
export async function lockLeadPricing(tx: Tx, leadId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"lead-pricing:" + leadId.toLowerCase()}, 0))`;
}

export async function lockQuotationPricing(tx: Tx, id: string) {
  const quote = await tx.quotation.findUnique({ where: { id }, select: { leadId: true } });
  if (quote) await lockLeadPricing(tx, quote.leadId);
}

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function itemPricingVersion(item: LeadItem) {
  const specs = Object.entries(parseSpecifications(item.specifications))
    .filter(([key, value]) => !["designFiles", "designFileIds"].includes(key) && value != null && value !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  return digest([item.id, item.productId, item.parentProductId, item.productVariantId,
    item.quantity, item.uom, item.priceOffered, item.marketPrice, item.targetPrice, item.pricingBasis,
    item.mfgGrade, item.gaugeThicknessMm, item.finish, item.sizeOrCapacity, specs]);
}

export function assertReviewed(quote: Pick<Quotation, "updatedAt">, updatedAt?: string) {
  if (quote.updatedAt.toISOString() !== updatedAt) {
    throw new AppError(409, "CONFLICT", "This quotation has changed. Refresh the page and check the latest prices.");
  }
}

export function confirmApprovalReset(quotes: Quotation[], confirmation?: string, admin = false) {
  const active = quotes.filter(q => q.status === "DRAFT" && (q.approvedAt || (q.approvalRequired && q.pendingApproverUserId)));
  if (!active.length && !confirmation) return;
  const token = digest(active.map(q => [q.id, q.updatedAt, q.pendingApproverUserId, q.approvedAt]));
  if (confirmation === token) return;
  if (confirmation) throw new AppError(409, "CONFLICT", "The approval has changed. Refresh the page and try again.");
  const actions = active.map(q => q.approvedAt
    ? "remove price approval for " + q.quotationNumber
    : "cancel the pending price request for " + q.quotationNumber);
  throw new AppError(409, "CONFIRM_APPROVAL_RESET",
    "Saving will " + actions.join(" and ") + (admin ? ". Save changes?" : ". You will need to request approval again. Save changes?"),
    { token });
}

export const resetApproval = {
  approvalRequired: true, approvedAt: null, approvedById: null,
  approvalRequestedById: null, pendingApproverUserId: null,
};

export async function recordApprovalReset(tx: Tx, quote: Quotation, userId: string) {
  if (!quote.approvedAt && !quote.pendingApproverUserId) return;
  await addLeadActivity(tx, {
    leadId: quote.leadId, userId, activityType: "quotation",
    description: (quote.approvedAt ? "Price approval removed for " : "Price request cancelled for ") +
      quote.quotationNumber + " because pricing changed.",
  });
  await audit(tx, {
    userId, action: "quotation.approval_reset", resource: "quotation", resourceId: quote.id,
    payload: { requestedBy: quote.approvalRequestedById, approver: quote.pendingApproverUserId ?? quote.approvedById },
  });
}
