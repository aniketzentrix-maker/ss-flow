import { leadScope } from "@/modules/leads/access";
import type { SessionUser } from "@/lib/auth/session";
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
 * - sales_order: generate, email PDF and convert after confirmed email delivery.
 *
 * Free-spec lines (parent product + specs + unit price, no catalog variant yet) are allowed.
 * Before SO convert, missing MaterialMaster links are created/reused silently.
 */
export async function finalizeSuccessfulLeadDeal(
  session: SessionUser,
  leadId: string,
  mode: FinalizeSuccessMode,
  key: string | null,
  options?: { validUntil?: string; stage?: "generate" | "send" | "order"; updatedAt?: string },
) {
  allow(session, "lead.manage");
  if (mode === "sales_order") allow(session, "lead.convert");
  const direct = mode === "sales_order";
  let email = "";
  if (direct) {
    allow(session, "lead.direct_order");
    if (!key || !options?.stage) throw new AppError(400, "VALIDATION", "Start the order from the new lead form.");
    const created = await prisma.idempotencyKey.findUnique({
      where: { userId_route_key: { userId: session.userId, route: "lead.create", key } },
    });
    const original = created?.response as { id?: string; directEmail?: string } | undefined;
    if (original?.id !== leadId || !original.directEmail) {
      throw new AppError(403, "FORBIDDEN", "This lead was not created for a direct sales order.");
    }
    email = original.directEmail;
  }
  // Only plant admins can send a new draft before requesting pricing approval.
  const canApprove = session.roles.has("admin");
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, ...leadScope(session, "manage") },
    select: {
      id: true,
      status: true,
      result: true,
      salesOrderId: true,
      email: true, createdById: true, salesOrder: { select: { number: true } },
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
  if (direct && (lead.email !== email || lead.createdById !== session.userId)) {
    throw new AppError(409, "CONFLICT", "The lead or customer email has changed.");
  }
  if (lead.salesOrderId) {
    if (direct && lead.salesOrder && options?.stage === "order") {
      return { leadId, salesOrderId: lead.salesOrderId, salesOrderNumber: lead.salesOrder.number };
    }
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
      !direct,
    );
  }

  const draft = await createQuotationDraft(
    session,
    leadId,
    options?.validUntil ? { validUntil: options.validUntil } : {},
    key ? `${key}:quote` : null,
  );

  if (direct) {
    const quote = await prisma.quotation.findFirstOrThrow({ where: { id: draft.id, leadId } });
    if (options?.stage === "generate") {
      return { quotationId: quote.id, updatedAt: quote.updatedAt.toISOString(), total: quote.total.toFixed(2), email };
    }
    if (!options?.updatedAt) throw new AppError(400, "VALIDATION", "Review the generated quotation first.");
    if (options.stage === "send") {
      await sendQuotation(session, draft.id, { sentVia: "EMAIL", toEmail: email, directVersion: options.updatedAt }, key + ":direct");
      return { quotationId: draft.id, emailed: true };
    }
    const delivery = await prisma.idempotencyKey.findUnique({
      where: { userId_route_key: { userId: session.userId, route: "quotation.direct_send", key: key + ":direct" } },
    });
    const sent = delivery?.response as { id?: string; emailNotificationId?: string } | undefined;
    if (sent?.id !== quote.id || !sent.emailNotificationId || !["SENT", "ACCEPTED"].includes(quote.status) ||
        !await prisma.customerNotification.findFirst({ where: { id: sent.emailNotificationId, leadId, status: "sent", sentAt: quote.sentAt } })) {
      throw new AppError(409, "EMAIL_PENDING", "Email delivery must be confirmed before creating the order.");
    }
  } else if (!canApprove) {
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

  if (mode === "quotation") {
    try {
      await approveQuotation(session, draft.id, key ? `${key}:approve` : null);
    } catch (error) {
      if (!(error instanceof AppError && error.code === "INVALID_STATE")) throw error;
    }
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

  // The direct quotation was already emailed.
  const leadBeforeConvert = await prisma.lead.findFirst({
    where: { id: leadId, ...leadScope(session, "manage") },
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
        "Direct sales order after quotation email",
      );
      await addLeadActivity(tx, {
        leadId,
        userId: session.userId,
        activityType: "status",
        description:
          "Quotation emailed. Lead verified for the direct sales order.",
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
    where: { id: leadId, ...leadScope(session, "manage") },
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
