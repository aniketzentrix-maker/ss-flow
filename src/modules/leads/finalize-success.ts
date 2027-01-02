import { leadScope } from "./access";
import type { SessionUser } from "@/lib/auth/session";
import { plantIdsForSession } from "@/lib/access";
import { AppError } from "@/lib/errors";
import { prisma } from "@/db";
import { allow } from "@/modules/shared/allow";
import { ensureLeadItemMaterialLink } from "@/modules/leads/apply-catalog-rate";
import { changeLeadStatus, convertLeadToSalesOrder } from "@/modules/leads/commands";
import {
  approveQuotation,
  createQuotationDraft,
  markQuotationAccepted,
  sendQuotation,
} from "@/modules/leads/quotations/commands";
import { addLeadActivity, recordLeadStatus } from "@/modules/leads/record";

export type FinalizeSuccessMode = "quotation" | "sales_order";

function followUpIsoDaysFromNow(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setSeconds(0, 0);
  return d.toISOString();
}

function leadItemUnitRate(item: {
  priceOffered?: { toString(): string } | null;
  targetPrice?: { toString(): string } | null;
  marketPrice?: { toString(): string } | null;
}) {
  return (
    item.priceOffered?.toString()?.trim() ||
    item.targetPrice?.toString()?.trim() ||
    item.marketPrice?.toString()?.trim() ||
    ""
  );
}

/**
 * Office Result=SUCCESS shortcut after lead create:
 * - quotation: Contacted → draft → approve → send (MANUAL)
 * - sales_order: Contacted → draft → approve → accept (no customer send) → convert to draft sales order
 *
 * Free-spec lines (parent product + specs + unit price, no catalog variant yet) are allowed.
 * Before SO convert, missing MaterialMaster links are created/reused silently.
 */
export async function finalizeSuccessfulLeadDeal(
  session: SessionUser,
  leadId: string,
  mode: FinalizeSuccessMode,
  key: string | null,
  options?: { validUntil?: string },
) {
  allow(session, "lead.manage");
  if (mode === "sales_order") {
    allow(session, "lead.convert");
    allow(session, "quotation.approve");
  }

  const canApprove = session.permissions.has("quotation.approve");
  if (mode === "sales_order" && !canApprove) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "Quotation pricing approval permission is required to create the sales order from a Success lead.",
    );
  }

  const plantIds = await plantIdsForSession(session);
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, ...leadScope(session, "manage"), plantId: { in: plantIds } },
    select: {
      id: true,
      status: true,
      result: true,
      salesOrderId: true,
      items: {
        select: {
          id: true,
          productId: true,
          parentProductId: true,
          productVariantId: true,
          itemDescription: true,
          uom: true,
          specifications: true,
          marketPrice: true,
          targetPrice: true,
          priceOffered: true,
        },
      },
    },
  });
  if (!lead) throw new AppError(404, "NOT_FOUND", "Lead not found.");
  if ((lead.result ?? "").toUpperCase() !== "SUCCESS") {
    throw new AppError(
      400,
      "VALIDATION",
      "Official follow-up Result must be Success before sending quotation or creating the sales order.",
    );
  }
  if (lead.salesOrderId) {
    throw new AppError(409, "INVALID_STATE", "This lead already has a sales order.");
  }

  const unpriced = lead.items.filter((item) => {
    const rate = leadItemUnitRate(item);
    const num = Number(rate);
    const hasProductContext = Boolean(item.productId || item.parentProductId);
    return !hasProductContext || !rate || !Number.isFinite(num) || num <= 0;
  });
  if (unpriced.length) {
    throw new AppError(
      400,
      "VALIDATION",
      "Every item needs a product and a positive unit price before Success can create a quotation / sales order.",
      {
        pendingItemIds: unpriced.map((row) => row.id),
      },
    );
  }

  // NEW cannot jump straight to QUOTATION_SENT — move to Contacted first.
  if (lead.status === "NEW") {
    await changeLeadStatus(
      session,
      leadId,
      {
        status: "CONTACTED",
        nextFollowUpAt: followUpIsoDaysFromNow(7),
        reason: "Office follow-up marked Success on create",
      },
      key ? `${key}:contacted` : null,
    );
  }

  const draft = await createQuotationDraft(
    session,
    leadId,
    options?.validUntil ? { validUntil: options.validUntil } : {},
    key ? `${key}:quote` : null,
  );

  if (!canApprove) {
    // Quotation-only path without approve rights: leave a draft for the detail page.
    return {
      leadId,
      quotationId: draft.id,
      quotationNumber: draft.quotationNumber,
      salesOrderId: null as string | null,
      salesOrderNumber: null as string | null,
      mode,
      pendingApproval: true,
    };
  }

  try {
    await approveQuotation(session, draft.id, key ? `${key}:approve` : null);
  } catch (error) {
    // Already approved is fine.
    if (!(error instanceof AppError && error.code === "INVALID_STATE")) throw error;
  }

  if (mode === "quotation") {
    await sendQuotation(session, draft.id, { sentVia: "MANUAL" }, key ? `${key}:send` : null);
    return {
      leadId,
      quotationId: draft.id,
      quotationNumber: draft.quotationNumber,
      salesOrderId: null as string | null,
      salesOrderNumber: null as string | null,
      mode,
      pendingApproval: false,
    };
  }

  // sales_order: keep quotation internal (approved → accepted). Do not send to customer.
  const leadBeforeConvert = await prisma.lead.findFirst({
    where: { id: leadId },
    select: { status: true },
  });
  await prisma.$transaction(async (tx) => {
    await markQuotationAccepted(tx, draft.id, session.userId);
    if (leadBeforeConvert && leadBeforeConvert.status !== "VERIFIED") {
      await recordLeadStatus(
        tx,
        leadId,
        session.userId,
        leadBeforeConvert.status,
        "VERIFIED",
        "Office Success: create sales order without sending quotation",
      );
      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: "status",
        description:
          "Lead verified for direct sales order — quotation kept internal (not sent to customer).",
        skipLeadUpdate: true,
      });
    }
  });

  // Link free-spec lines to MaterialMaster before convert (SalesOrderItem.productId is required).
  const unmet = lead.items.filter((item) => !item.productId);
  for (const item of unmet) {
    if (!item.parentProductId) {
      throw new AppError(
        400,
        "VALIDATION",
        `Item "${item.itemDescription || "requested material"}" needs a product before sales order conversion.`,
      );
    }
  }
  await Promise.all(
    unmet.map((item, index) =>
      ensureLeadItemMaterialLink(
        session,
        {
          leadId,
          leadItemId: item.id,
          parentProductId: item.parentProductId!,
          specifications: item.specifications,
          unitRate: leadItemUnitRate(item),
          uom: item.uom,
        },
        key ? `${key}:ensure:${item.id}` : `ensure:${leadId}:${item.id}:${index}`,
      ),
    ),
  );

  const refreshed = await prisma.lead.findFirst({
    where: { id: leadId },
    select: {
      items: { select: { id: true, productId: true, itemDescription: true } },
    },
  });
  if (!refreshed?.items.length) {
    throw new AppError(400, "VALIDATION", "Lead items missing after quotation prepare.");
  }
  const stillUnlinked = refreshed.items.filter((item) => !item.productId);
  if (stillUnlinked.length) {
    throw new AppError(
      400,
      "VALIDATION",
      "Could not link every free-spec item to a sales product for conversion.",
      { pendingItemIds: stillUnlinked.map((row) => row.id) },
    );
  }

  const converted = await convertLeadToSalesOrder(
    session,
    leadId,
    {
      quotationId: draft.id,
      lines: refreshed.items.map((item) => ({
        leadItemId: item.id,
        productId: item.productId ?? undefined,
      })),
    },
    key ? `${key}:convert` : null,
  );

  return {
    leadId,
    quotationId: draft.id,
    quotationNumber: draft.quotationNumber,
    salesOrderId: converted.salesOrderId,
    salesOrderNumber: converted.number,
    mode,
  };
}
