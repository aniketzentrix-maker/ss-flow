import { inferBusinessKindForProduct } from "@/lib/domain/business-categories";
import { toMilli } from "@/lib/domain/qty";

export const PO_STATUSES = {
  draft: "draft",
  pendingApproval: "pending_approval",
  approved: "approved",
  sent: "sent",
  partial: "partial",
  received: "received",
  cancelled: "cancelled",
} as const;

export type PoStatus = (typeof PO_STATUSES)[keyof typeof PO_STATUSES];

export const RECEIPT_STATUSES = {
  draft: "draft",
  posted: "posted",
  cancelled: "cancelled",
} as const;

export type ReceiptStatus = (typeof RECEIPT_STATUSES)[keyof typeof RECEIPT_STATUSES];

/** PO statuses that allow creating or editing draft receipts. */
export const RECEIVABLE_PO_STATUSES: PoStatus[] = [
  PO_STATUSES.approved,
  PO_STATUSES.sent,
  PO_STATUSES.partial,
];

export function outstandingMilli(ordered: string, receivedAccepted: string) {
  return toMilli(ordered) - toMilli(receivedAccepted);
}

export function receiptLineTotals(input: {
  delivered: string;
  accepted: string;
  rejected: string;
}) {
  const delivered = toMilli(input.delivered);
  const accepted = toMilli(input.accepted);
  const rejected = toMilli(input.rejected);
  if (delivered <= 0n) return { error: "DELIVERED_REQUIRED" as const };
  if (accepted < 0n || rejected < 0n) return { error: "QTY_NEGATIVE" as const };
  if (accepted + rejected !== delivered) return { error: "DELIVERED_SPLIT" as const };
  return { delivered, accepted, rejected, error: null };
}

export function assertSameUom(orderUom: string, lineUom: string) {
  const a = orderUom.trim().toUpperCase();
  const b = lineUom.trim().toUpperCase();
  if (a !== b) return { error: "UOM_MISMATCH" as const };
  return { error: null };
}

export type OverReceiptPolicy = {
  allowOverReceipt?: boolean;
  tolerancePct?: number;
};

export function assertWithinOutstanding(
  accepted: bigint,
  outstanding: bigint,
  options?: OverReceiptPolicy,
) {
  const excess = accepted > outstanding ? accepted - outstanding : 0n;
  if (options?.allowOverReceipt) return { error: null, excess };
  const tolerance =
    options?.tolerancePct && outstanding > 0n
      ? (outstanding * BigInt(options.tolerancePct)) / 100n
      : 0n;
  if (accepted > outstanding + tolerance) {
    return { error: "OVER_RECEIPT" as const, excess };
  }
  return { error: null, excess };
}

export function derivePoReceiptStatus(
  items: { qty: string; receivedQty: string }[],
): PoStatus {
  if (items.length === 0) return PO_STATUSES.approved;
  const allDone = items.every(
    (item) => toMilli(item.receivedQty) >= toMilli(item.qty),
  );
  if (allDone) return PO_STATUSES.received;
  const anyReceived = items.some((item) => toMilli(item.receivedQty) > 0n);
  if (anyReceived) return PO_STATUSES.partial;
  return PO_STATUSES.sent;
}

export function canEditPo(status: string) {
  return Object.values(PO_STATUSES).some(value => value === status && value !== PO_STATUSES.cancelled);
}

export function validRevisedQuantity(qty: string, previous: string, received: string) {
  const next = toMilli(qty);
  return next > 0n && (next === toMilli(previous) || next >= toMilli(received));
}

export function canSubmitPo(status: string) {
  return status === PO_STATUSES.draft;
}

export function canApprovePo(status: string) {
  return status === PO_STATUSES.pendingApproval;
}

export function canSendPo(status: string) {
  return status === PO_STATUSES.approved;
}

const CANCELLABLE: PoStatus[] = [
  PO_STATUSES.draft,
  PO_STATUSES.pendingApproval,
  PO_STATUSES.approved,
  PO_STATUSES.sent,
];

export function canCancelPo(status: string) {
  return CANCELLABLE.includes(status as PoStatus);
}

// Match old variant stock records to their catalog parent without listing variants.
export function purchaseMaterialIds(
  products: (Parameters<typeof inferBusinessKindForProduct>[0] & { id: string; plantId: string })[],
  materials: { id: string; plantId: string; code: string; productVariant: { productId: string } | null }[],
  productId?: string,
  category?: string,
) {
  if (!productId && !category) return undefined;
  const selected = products.filter(p =>
    (!productId || p.id === productId) && (!category || inferBusinessKindForProduct(p) === category),
  );
  const parents = new Set(selected.map(p => p.plantId + ":" + p.id));
  const codes = new Set(selected.map(p => p.plantId + ":" + p.sku.trim().toUpperCase()));
  return materials.filter(m =>
    codes.has(m.plantId + ":" + m.code.trim().toUpperCase()) ||
    (m.productVariant && parents.has(m.plantId + ":" + m.productVariant.productId)),
  ).map(m => m.id);
}

export function purchaseProductOptions(
  products: { id: string; plantId: string; sku: string; name: string; baseUnit: { symbol: string } | null }[],
  materials: { plantId: string; code: string; purchaseUom: string | null; uom: string }[],
) {
  const stock = new Map(materials.map(m => [m.plantId + ":" + m.code.trim().toUpperCase(), m]));
  const seen = new Set<string>();
  return products.flatMap(product => {
    const key = product.plantId + ":" + product.sku.trim().toUpperCase();
    if (seen.has(key)) return [];
    seen.add(key);
    const material = stock.get(key);
    return [{
      id: product.id, name: product.name, plantId: product.plantId,
      uom: (material?.purchaseUom || material?.uom || product.baseUnit?.symbol || "KG").toUpperCase(),
    }];
  });
}
